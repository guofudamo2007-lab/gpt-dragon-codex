(function () {
  "use strict";

  const METHODS = Object.freeze({
    connect: "dragon_connect",
    models: "dragon_models",
    status: "dragon_status",
    start: "dragon_start",
    interrupt: "dragon_interrupt",
    approve: "dragon_approve"
  });

  function errorMessage(value, fallback) {
    if (typeof value === "string" && value.trim()) return value;
    if (value && typeof value.message === "string") return value.message;
    return fallback || "请求未能完成，请稍后重试。";
  }

  function unwrap(result) {
    if (result == null) return result;
    if (result.isError) {
      const details = (result.content || []).filter(item => item.type === "text").map(item => item.text).join("\n");
      throw new Error(errorMessage(result.error, details || "宿主未能执行这项请求。"));
    }
    if (result.structuredContent != null) return unwrap(result.structuredContent);
    if (result.error && !Object.prototype.hasOwnProperty.call(result, "connection")) {
      throw new Error(errorMessage(result.error));
    }
    if (Object.prototype.hasOwnProperty.call(result, "result") && !Object.prototype.hasOwnProperty.call(result, "connection")) return unwrap(result.result);
    if (Array.isArray(result.content)) {
      const textItems = result.content.filter(item => item.type === "text" && typeof item.text === "string");
      for (const item of textItems) {
        try { return JSON.parse(item.text); } catch (_) { /* A text-only result is still a valid tool response. */ }
      }
      if (textItems.length) return { text: textItems.map(item => item.text).join("\n") };
    }
    return result;
  }

  class DragonBridge {
    constructor(options) {
      const token = document.querySelector('meta[name="dragon-http-token"]')?.content || "";
      const tokenPlaceholder = ["__DRAGON", "HTTP_TOKEN__"].join("_");
      this.token = token && token !== tokenPlaceholder ? token : "";
      this.mode = location.protocol === "file:" ? "preview" : this.token ? "http" : window.parent !== window ? "mcp" : "preview";
      this.onSnapshot = options?.onSnapshot || function () {};
      this.onHostContext = options?.onHostContext || function () {};
      this.pending = new Map();
      this.counter = 0;
      this.ready = this.mode === "http";
      this.closed = false;
      this.hostOrigin = null;
      this.initPromise = null;
      this.handleMessage = this.handleMessage.bind(this);
      if (this.mode === "mcp") window.addEventListener("message", this.handleMessage);
    }

    async initialize() {
      if (this.mode !== "mcp") return { mode: this.mode };
      if (this.initPromise) return this.initPromise;
      this.initPromise = (async () => {
        const response = await this.request("ui/initialize", {
          protocolVersion: "2026-01-26",
          appInfo: { name: "gpt-dragon-codex", version: "0.2.0-preview.2" },
          appCapabilities: {}
        }, 15000);
        if (!response || !response.protocolVersion) throw new Error("宿主没有完成应用握手，当前仅能预览外观。");
        this.ready = true;
        this.notify("ui/notifications/initialized", {});
        if (response.hostContext) this.onHostContext(response.hostContext);
        return { mode: this.mode, hostContext: response.hostContext || {} };
      })();
      try { return await this.initPromise; }
      catch (error) { this.initPromise = null; this.ready = false; throw error; }
    }

    notify(method, params) {
      if (this.mode !== "mcp" || this.closed) return;
      window.parent.postMessage({ jsonrpc: "2.0", method, params }, this.hostOrigin || "*");
    }

    request(method, params, timeout) {
      if (this.closed) return Promise.reject(new Error("面板连接已关闭。"));
      const id = "dragon-" + (++this.counter);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          this.pending.delete(id);
          reject(new Error(method === "ui/initialize" ? "无法连接应用宿主。请从 Codex 中重新打开面板；现在仍可预览外观。" : "宿主响应超时。请先刷新状态，再决定是否重试，避免重复提交任务。"));
        }, timeout || 30000);
        this.pending.set(id, { resolve, reject, timer });
        window.parent.postMessage({ jsonrpc: "2.0", id, method, params }, this.hostOrigin || "*");
      });
    }

    handleMessage(event) {
      if (event.source !== window.parent || this.closed) return;
      if (this.hostOrigin && event.origin !== this.hostOrigin) return;
      const message = event.data;
      if (!message || typeof message !== "object" || message.jsonrpc !== "2.0") return;
      if (Object.prototype.hasOwnProperty.call(message, "id") && this.pending.has(message.id)) {
        const pending = this.pending.get(message.id);
        this.pending.delete(message.id);
        clearTimeout(pending.timer);
        if (!this.hostOrigin && event.origin && event.origin !== "null") this.hostOrigin = event.origin;
        if (message.error) pending.reject(new Error(errorMessage(message.error, "宿主拒绝了这项操作。")));
        else pending.resolve(message.result);
        return;
      }
      if (message.method === "ui/notifications/tool-result") {
        try { this.onSnapshot(unwrap(message.params)); } catch (_) { /* The explicit action displays its own error. */ }
      } else if (message.method === "ui/notifications/host-context-changed") {
        this.onHostContext(message.params || {});
      } else if (message.method === "ping" && Object.prototype.hasOwnProperty.call(message, "id")) {
        window.parent.postMessage({ jsonrpc: "2.0", id: message.id, result: {} }, this.hostOrigin || "*");
      } else if (message.method === "ui/resource-teardown") {
        if (Object.prototype.hasOwnProperty.call(message, "id")) window.parent.postMessage({ jsonrpc: "2.0", id: message.id, result: {} }, this.hostOrigin || "*");
        this.destroy();
      }
    }

    async call(action, args, options) {
      if (!METHODS[action]) throw new Error("不支持的操作。");
      if (this.mode === "preview") throw new Error("当前是外观预览，无法运行 Codex 任务。");
      if (this.mode === "mcp") {
        await this.initialize();
        return unwrap(await this.request("tools/call", { name: METHODS[action], arguments: args || {} }, options?.timeout || 30000));
      }
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), options?.timeout || 30000);
      try {
        const isStatus = action === "status";
        const response = await fetch(isStatus ? "/api/status" : "/api/action", {
          method: isStatus ? "GET" : "POST",
          headers: { "X-Dragon-Token": this.token, ...(isStatus ? {} : { "Content-Type": "application/json" }) },
          body: isStatus ? undefined : JSON.stringify({ action, args: args || {} }),
          cache: "no-store",
          credentials: "same-origin",
          signal: controller.signal
        });
        let payload;
        try { payload = await response.json(); }
        catch (_) { throw new Error("本地服务返回了无法识别的响应。"); }
        if (!response.ok) throw new Error(errorMessage(payload.error || payload.message, "本地服务请求失败（" + response.status + "）。"));
        return unwrap(payload);
      } catch (error) {
        if (error.name === "AbortError") throw new Error("本地服务响应超时。请刷新真实状态后再重试，避免重复提交。");
        if (error instanceof TypeError) throw new Error("无法访问本地服务，请确认插件仍在运行。");
        throw error;
      } finally { clearTimeout(timeout); }
    }

    async getDemo(options) {
      if (this.mode !== "http" || !this.token || this.closed) return null;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), options?.timeout || 6000);
      try {
        const response = await fetch("/api/demo", {
          method: "GET",
          headers: { "X-Dragon-Token": this.token },
          cache: "no-store",
          credentials: "same-origin",
          signal: controller.signal
        });
        if (!response.ok) {
          if (options?.throwOnError) throw new Error("同步演示状态失败（" + response.status + "）。");
          return null;
        }
        return await response.json();
      } catch (error) {
        if (options?.throwOnError) {
          if (error.name === "AbortError") throw new Error("同步演示状态超时。");
          if (error instanceof TypeError) throw new Error("无法连接本地服务。");
          throw error;
        }
        return null;
      } finally { clearTimeout(timer); }
    }

    async setDemo(patch, options) {
      if (this.mode !== "http" || !this.token || this.closed) return null;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), options?.timeout || 6000);
      try {
        const response = await fetch("/api/demo", {
          method: "POST",
          headers: { "X-Dragon-Token": this.token, "Content-Type": "application/json" },
          body: JSON.stringify(patch || {}),
          cache: "no-store",
          credentials: "same-origin",
          signal: controller.signal
        });
        if (!response.ok) return null;
        return await response.json();
      } catch (_) { return null; }
      finally { clearTimeout(timer); }
    }

    resize(height) {
      if (this.mode === "mcp" && this.ready) this.notify("ui/notifications/size-changed", { height: Math.ceil(height) });
    }

    destroy() {
      this.closed = true;
      this.ready = false;
      window.removeEventListener("message", this.handleMessage);
      for (const pending of this.pending.values()) {
        clearTimeout(pending.timer);
        pending.reject(new Error("面板连接已关闭。"));
      }
      this.pending.clear();
    }
  }

  window.DragonBridge = DragonBridge;
})();
