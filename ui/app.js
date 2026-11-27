(function () {
  "use strict";

  const $ = id => document.getElementById(id);
  const elements = {
    notice: $("notice"), noticeText: $("notice-text"), connection: $("connection-state"), connectionLabel: $("connection-label"),
    previewBadge: $("preview-badge"), sessionBadge: $("session-badge"), stage: $("character-stage"), caption: $("stage-caption"),
    effortContext: $("effort-context"), nextTurn: $("next-turn-label"), effortLabel: $("effort-label"), effortCode: $("effort-code"),
    modelCaption: $("model-caption"), slider: $("effort-slider"), sliderFill: $("slider-fill"), ticks: $("effort-ticks"),
    effortDescription: $("effort-description"), companionHint: $("companion-hint"), previewToggle: $("preview-toggle"),
    connectButton: $("connect-button"), connectTitle: $("connect-title"), connectDescription: $("connect-description"), model: $("model-select"),
    cwd: $("cwd-input"), prompt: $("prompt-input"), promptCount: $("prompt-count"), promptNote: $("prompt-note"),
    newThread: $("new-thread"), start: $("start-button"), startLabel: $("start-button-label"), stop: $("stop-button"),
    taskStatus: $("task-status"), approvals: $("approvals"), output: $("output-log"), emptyOutput: $("empty-output"),
    outputState: $("output-state"), refresh: $("refresh-button"), sessionMeta: $("session-meta"), lastUpdated: $("last-updated"),
    transportLabel: $("transport-label"), scopeNote: $("scope-note"), workbench: $("workbench")
  };

  const PREVIEW_LEVELS = [
    { value: "sleepy", label: "轻度", description: "外观演示：还没睡醒的小龙。" },
    { value: "drowsy", label: "较低", description: "外观演示：正在慢慢醒过来。" },
    { value: "awake", label: "中等", description: "外观演示：清醒，准备接住你的想法。" },
    { value: "max", label: "Max", description: "外观演示：双眼亮起，进入 Max 状态。" },
    { value: "ultra", label: "Ultra", description: "外观演示：光芒爆发，赛博大脑完全唤醒。" }
  ];
  const EFFORT_LABELS = { none: "关闭", minimal: "轻度", low: "较低", medium: "中等", high: "较高", xhigh: "极高", max: "Max", ultra: "Ultra" };
  const STATUS_LABELS = { idle: "尚未运行", running: "正在工作", needs_input: "等你处理", completed: "已完成", interrupted: "已停止", failed: "运行失败" };
  const ACTIVE_STATUSES = new Set(["running", "needs_input"]);
  const state = {
    snapshot: null, models: [], draft: { model: "", effort: "" }, previewIndex: 1, preview: false,
    busy: "", ready: false, transportError: "", refreshing: false, panelVisible: true, pollTimer: null, lastMessageSignature: "",
    lastApprovalSignature: "", lastModelSignature: "", lastTickSignature: "", lastServerError: "", pendingApprovals: new Set(), manualTheme: false
  };

  const bridge = new window.DragonBridge({ onSnapshot: applySnapshot, onHostContext: applyHostContext });
  state.preview = bridge.mode === "preview";

  function showNotice(message) {
    elements.noticeText.textContent = message || "请求未能完成。";
    elements.notice.hidden = false;
  }

  function clearNotice() { elements.notice.hidden = true; }

  function connectionValue() {
    const connection = state.snapshot?.connection;
    return typeof connection === "string" ? connection : connection?.status || "disconnected";
  }

  function isConnected() { return connectionValue() === "connected" && !state.transportError; }
  function isActive() { return ACTIVE_STATUSES.has(state.snapshot?.status); }
  function modelKey(model) { return String(model.model || model.id || ""); }
  function currentModel() { return state.models.find(model => modelKey(model) === state.draft.model); }

  function effortsFor(model) {
    return (Array.isArray(model?.supportedReasoningEfforts) ? model.supportedReasoningEfforts : []).map(item => {
      const value = typeof item === "string" ? item : item.reasoningEffort || item.effort;
      return value ? { value: String(value), label: EFFORT_LABELS[value] || String(value), description: typeof item === "object" ? String(item.description || "") : "" } : null;
    }).filter(Boolean);
  }

  function syncModelSelection() {
    if (!state.models.length) { state.draft.model = ""; state.draft.effort = ""; return; }
    if (!currentModel()) {
      const activeModel = state.models.find(model => modelKey(model) === state.snapshot?.model);
      const selected = activeModel || state.models.find(model => model.isDefault) || state.models[0];
      state.draft.model = modelKey(selected);
      state.draft.effort = "";
    }
    const model = currentModel();
    const levels = effortsFor(model);
    if (!levels.some(level => level.value === state.draft.effort)) {
      const serverEffort = state.snapshot?.model === state.draft.model ? state.snapshot?.effort : null;
      const preferred = serverEffort || model?.defaultReasoningEffort;
      state.draft.effort = levels.find(level => level.value === preferred)?.value || levels[0]?.value || "";
    }
  }

  function setModels(value) {
    const models = Array.isArray(value) ? value : Array.isArray(value?.models) ? value.models : Array.isArray(value?.data) ? value.data : null;
    if (!models) return;
    state.models = models.filter(model => model && (typeof model.model === "string" || typeof model.id === "string"));
    syncModelSelection();
  }

  function applySnapshot(value) {
    if (!value || typeof value !== "object") return;
    if (value.snapshot && typeof value.snapshot === "object") value = value.snapshot;
    if (!Object.prototype.hasOwnProperty.call(value, "connection")) return;
    state.snapshot = value;
    state.transportError = "";
    const serverError = typeof value.error === "string" ? value.error : value.error?.message || "";
    if (serverError && serverError !== state.lastServerError) showNotice(serverError);
    state.lastServerError = serverError;
    if (Array.isArray(value.models)) setModels(value.models);
    if (!elements.cwd.value && value.cwd) elements.cwd.value = String(value.cwd);
    if (value.connection === "connected" && !state.models.length && Array.isArray(value.models)) setModels(value.models);
    syncModelSelection();
    render();
  }

  function applyHostContext(context) {
    if (!state.manualTheme && (context.theme === "light" || context.theme === "dark")) document.documentElement.dataset.theme = context.theme;
  }

  function renderConnection() {
    const connected = isConnected();
    const modePreview = bridge.mode === "preview";
    const connecting = state.busy === "connect" || (!state.ready && bridge.mode === "mcp" && !state.transportError);
    elements.connection.dataset.state = connecting ? "connecting" : state.transportError ? "error" : connectionValue();
    elements.connectionLabel.textContent = modePreview ? "本地外观预览" : connecting ? "正在连接" : state.transportError ? "连接不可用" : connected ? "Codex 已连接" : connectionValue() === "error" ? "Codex 连接失败" : "Codex 未连接";
    elements.previewBadge.hidden = !state.preview;
    elements.sessionBadge.hidden = !connected || state.preview;
    elements.connectButton.disabled = modePreview || Boolean(state.busy) || (!state.ready && !state.transportError);
    elements.connectButton.querySelector("span").textContent = state.busy === "connect" ? "连接中" : connected ? "重连" : "连接";
    const needsLogin = state.snapshot?.auth?.status === "required";
    elements.connectTitle.textContent = modePreview ? "现在是外观预览" : needsLogin ? "需要登录 Codex" : connected ? "本机 Codex 已连接" : "连接本机 Codex";
    elements.connectDescription.textContent = modePreview ? "从插件打开面板后，可运行真实任务。" : needsLogin ? "请先在本机完成 Codex 登录，然后重新连接。" : connected ? "使用 Codex 返回的模型和推理档位。" : "读取可用模型后，就能开始任务。";
    elements.previewToggle.hidden = modePreview;
    elements.previewToggle.textContent = state.preview ? "返回任务档位" : "试试外观";
    elements.transportLabel.textContent = bridge.mode === "preview" ? "外观预览 · 不运行模型" : bridge.mode === "mcp" ? "Codex 插件面板" : "本地连接";
    elements.companionHint.textContent = state.preview ? "预览只改变外观，不会改动任务设置。" : "眼睛亮度对应所选档位。";
    const rawStatus = state.snapshot?.status || "idle";
    const status = ACTIVE_STATUSES.has(rawStatus) && !connected ? "unknown" : rawStatus;
    elements.taskStatus.dataset.state = status;
    elements.taskStatus.textContent = status === "unknown" ? "状态待确认" : STATUS_LABELS[status] || String(status);
    elements.stage.dataset.activity = state.preview ? "idle" : status;
    elements.caption.textContent = state.preview ? "拖一下滑块，叫醒这只小龙。" : status === "unknown" ? "连接中断，正在等真实状态。" : status === "running" ? "在做了，给我一点点时间。" : status === "needs_input" ? "这里，需要你看一眼。" : status === "completed" ? "做好了，来看看。" : status === "failed" ? "遇到了问题，我们一起看看。" : status === "interrupted" ? "已经停下，等你的下一句话。" : "准备好，再唤醒我。";
  }

  function renderModels() {
    const signature = JSON.stringify(state.models.map(model => [modelKey(model), model.displayName]));
    if (signature !== state.lastModelSignature) {
      const options = document.createDocumentFragment();
      if (!state.models.length) {
        const option = document.createElement("option"); option.value = ""; option.textContent = isConnected() ? "暂无可用模型" : "连接后读取模型"; options.append(option);
      } else {
        for (const model of state.models) {
          const option = document.createElement("option"); option.value = modelKey(model); option.textContent = model.displayName || model.model || model.id; options.append(option);
        }
      }
      elements.model.replaceChildren(options);
      state.lastModelSignature = signature;
    }
    if (!state.models.length) elements.model.options[0].textContent = isConnected() ? "暂无可用模型" : "连接后读取模型";
    elements.model.value = state.draft.model;
    elements.model.disabled = !isConnected() || !state.models.length || Boolean(state.busy);
  }

  function renderEffort() {
    const model = currentModel();
    const levels = state.preview ? PREVIEW_LEVELS : effortsFor(model);
    const index = state.preview ? state.previewIndex : Math.max(0, levels.findIndex(level => level.value === state.draft.effort));
    const selected = levels[index];
    const enabled = state.preview || (isConnected() && Boolean(model) && levels.length > 0);
    const progress = levels.length > 1 ? index / (levels.length - 1) : 0;
    elements.effortContext.textContent = state.preview ? "外观预览" : "待发送档位";
    elements.nextTurn.hidden = state.preview || !isConnected() || !model;
    elements.effortLabel.textContent = selected?.label || (model ? "模型默认" : "等待连接");
    elements.effortCode.textContent = !state.preview && selected && selected.label !== selected.value ? selected.value : "";
    elements.modelCaption.textContent = state.preview ? "只演示表情 · 与真实推理设置分开" : model ? model.displayName || model.model || model.id : "连接后读取真实模型与可用档位";
    elements.slider.max = String(Math.max(1, levels.length - 1));
    elements.slider.value = String(index);
    elements.slider.disabled = !enabled || levels.length < 2;
    elements.slider.setAttribute("aria-valuetext", selected ? selected.label + (state.preview ? "，外观预览" : "，下一轮生效") : "暂无可用档位");
    elements.sliderFill.style.width = "calc(" + (progress * 100).toFixed(2) + "% + " + (13 - progress * 13).toFixed(2) + "px)";
    const tickSignature = JSON.stringify([state.preview, levels, enabled]);
    if (tickSignature !== state.lastTickSignature) {
      const ticks = document.createDocumentFragment();
      levels.forEach((level, i) => {
        const button = document.createElement("button"); button.type = "button"; button.className = "effort-tick";
        button.textContent = level.label; button.title = state.preview ? level.description : level.value + (level.description ? " · " + level.description : "");
        button.disabled = !enabled;
        button.addEventListener("click", () => selectEffort(i)); ticks.append(button);
      });
      elements.ticks.replaceChildren(ticks);
      state.lastTickSignature = tickSignature;
    }
    [...elements.ticks.children].forEach((button, i) => button.setAttribute("aria-pressed", String(i === index)));
    elements.effortDescription.textContent = state.preview ? selected.description : !isConnected() ? "档位由 Codex 返回，眼睛亮度随选择变化。" : !levels.length ? "这个模型未提供可选档位，将使用模型默认设置。" : isActive() ? "当前任务保持原设置；新选择用于下一轮发送。" : "发送任务时使用此档位，不改变其他 Codex 聊天。";
    // Max and Ultra have distinct appearances even when the model's list ends at Max.
    const namedEyeLevel = selected?.value === "ultra" ? "ultra" : selected?.value === "max" ? "max" : null;
    const eyeIntensity = namedEyeLevel === "ultra" ? 1 : namedEyeLevel === "max" ? .85 : progress < .6 ? 0 : Math.pow((progress - .6) / .4, 1.5);
    elements.stage.dataset.face = progress < .35 && eyeIntensity === 0 ? "idle" : "awake";
    elements.stage.dataset.eyeLevel = eyeIntensity > 0 ? namedEyeLevel || "max" : "off";
    elements.stage.style.setProperty("--eye-intensity", eyeIntensity.toFixed(3));
    elements.stage.style.setProperty("--stage-energy", progress.toFixed(3));
  }

  function selectEffort(index) {
    const levels = state.preview ? PREVIEW_LEVELS : effortsFor(currentModel());
    if (!Number.isInteger(index) || index < 0 || index >= levels.length) return;
    if (state.preview) state.previewIndex = index;
    else if (isConnected()) state.draft.effort = levels[index].value;
    renderEffort(); renderControls();
  }

  function isAbsolutePath(value) { return value.startsWith("/") || /^[A-Za-z]:[\\/]/.test(value) || /^\\\\[^\\]+\\[^\\]+/.test(value); }

  function renderControls() {
    const active = isActive();
    elements.start.disabled = !state.ready || !isConnected() || state.snapshot?.auth?.status === "required" || state.preview || !currentModel() || active || Boolean(state.busy) || !elements.prompt.value.trim() || !isAbsolutePath(elements.cwd.value.trim());
    elements.startLabel.textContent = state.busy === "start" ? "正在提交" : state.preview ? "预览中" : "开始任务";
    elements.stop.hidden = !active;
    elements.stop.disabled = state.busy === "interrupt" || !isConnected();
    elements.prompt.disabled = state.busy === "start";
    elements.cwd.disabled = active || state.busy === "start";
    elements.newThread.disabled = active || Boolean(state.busy);
    elements.refresh.disabled = bridge.mode === "preview" || !state.ready || state.refreshing;
    elements.promptCount.textContent = String(elements.prompt.value.length);
    elements.promptNote.textContent = state.preview ? "当前仅预览外观，提交已停用" : active ? "可以准备下一条；本轮结束后再发送" : "发送时使用上方所选模型与档位";
  }

  function renderMessages() {
    const messages = Array.isArray(state.snapshot?.messages) ? state.snapshot.messages : [];
    const signature = JSON.stringify(messages);
    if (signature !== state.lastMessageSignature) {
      const stickToBottom = elements.output.scrollHeight - elements.output.scrollTop - elements.output.clientHeight < 60;
      const fragment = document.createDocumentFragment();
      if (!messages.length) fragment.append(elements.emptyOutput);
      else messages.forEach((message, index) => {
        const article = document.createElement("article"); article.className = "message"; article.dataset.role = message.role || "system";
        if (index === messages.length - 1 && message.role === "assistant" && state.snapshot?.status === "running" && isConnected()) article.classList.add("message-streaming");
        const role = document.createElement("div"); role.className = "message-role"; role.textContent = message.role === "user" ? "你" : message.role === "assistant" ? "Codex" : "运行记录";
        const text = document.createElement("p"); text.className = "message-text"; text.textContent = String(message.text || "");
        article.append(role, text); fragment.append(article);
      });
      elements.output.replaceChildren(fragment);
      if (stickToBottom) elements.output.scrollTop = elements.output.scrollHeight;
      state.lastMessageSignature = signature;
    }
    if (state.snapshot?.status !== "running" || !isConnected()) for (const item of elements.output.querySelectorAll(".message-streaming")) item.classList.remove("message-streaming");
    elements.outputState.textContent = isActive() && !isConnected() ? "连接中断 · 记录待更新" : isActive() ? "读取真实进度" : messages.length ? messages.length + " 条记录" : "等待第一条任务";
    const threadId = state.snapshot?.threadId;
    elements.sessionMeta.textContent = threadId ? "会话 " + String(threadId).slice(0, 12) : "尚未创建会话";
    elements.sessionMeta.title = threadId ? String(threadId) : "";
    const updated = state.snapshot?.lastUpdated;
    const date = typeof updated === "number" ? new Date(updated < 1e12 ? updated * 1000 : updated) : updated ? new Date(updated) : null;
    elements.lastUpdated.textContent = date && Number.isFinite(date.getTime()) ? date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "";
  }

  function renderApprovals() {
    const approvals = Array.isArray(state.snapshot?.approvals) ? state.snapshot.approvals : [];
    const signature = JSON.stringify([approvals, [...state.pendingApprovals], isConnected()]);
    if (signature === state.lastApprovalSignature) return;
    elements.approvals.hidden = !approvals.length;
    const fragment = document.createDocumentFragment();
    for (const approval of approvals) {
      const card = document.createElement("article"); card.className = "approval-card";
      const label = document.createElement("div"); label.className = "approval-label"; label.textContent = "需要你的决定";
      const title = document.createElement("h3"); title.textContent = approval.title || "Codex 请求确认";
      const details = document.createElement("pre"); details.textContent = typeof approval.details === "string" ? approval.details : JSON.stringify(approval.details || {}, null, 2);
      const actions = document.createElement("div"); actions.className = "approval-actions";
      const choices = Array.isArray(approval.choices) ? approval.choices : [];
      for (const choice of choices) {
        const value = typeof choice === "string" ? choice : choice.value;
        const button = document.createElement("button"); button.type = "button";
        button.className = "button " + (value === "accept" ? "button-approve" : "button-decline");
        button.textContent = typeof choice === "object" && choice.label ? choice.label : value === "accept" ? "允许本次" : value === "decline" ? "拒绝" : value === "cancel" ? "取消" : String(value);
        button.disabled = state.pendingApprovals.has(String(approval.requestId)) || !isConnected();
        button.addEventListener("click", () => approve(String(approval.requestId), value)); actions.append(button);
      }
      card.append(label, title, details, actions);
      if (!choices.length) { const hint = document.createElement("p"); hint.className = "approval-help"; hint.textContent = "这项交互暂不支持在面板处理，可停止任务后在完整客户端继续。"; card.append(hint); }
      fragment.append(card);
    }
    elements.approvals.replaceChildren(fragment);
    state.lastApprovalSignature = signature;
  }

  function render() { renderConnection(); renderModels(); renderEffort(); renderControls(); renderMessages(); renderApprovals(); }

  async function refresh(options) {
    if (state.refreshing || bridge.mode === "preview" || !state.ready || bridge.closed) return;
    state.refreshing = true; renderControls();
    try {
      const snapshot = await bridge.call("status", {}, { timeout: 8000 });
      state.transportError = "";
      applySnapshot(snapshot);
    } catch (error) {
      state.transportError = error.message;
      if (options?.showError) showNotice(error.message);
      render();
    } finally { state.refreshing = false; renderControls(); }
  }

  function schedulePoll() {
    clearTimeout(state.pollTimer);
    if (bridge.mode === "preview" || bridge.closed || document.hidden || !state.panelVisible) return;
    state.pollTimer = setTimeout(async () => { await refresh(); schedulePoll(); }, state.transportError ? 3500 : 1200);
  }

  async function connect() {
    if (state.busy || bridge.mode === "preview") return;
    state.busy = "connect"; clearNotice(); render();
    try {
      await bridge.initialize(); state.ready = true;
      const result = await bridge.call("connect", {}, { timeout: 45000 }); applySnapshot(result);
      const models = await bridge.call("models", {}, { timeout: 15000 }); setModels(models);
      await refresh({ showError: true });
      if (isConnected()) state.preview = false;
      if (state.snapshot?.error) showNotice(typeof state.snapshot.error === "string" ? state.snapshot.error : state.snapshot.error.message || "Codex 返回了错误。");
    } catch (error) { showNotice(error.message); await refresh(); }
    finally { state.busy = ""; render(); schedulePoll(); }
  }

  async function start(event) {
    event.preventDefault();
    if (elements.start.disabled) return;
    const cwd = elements.cwd.value.trim();
    if (!isAbsolutePath(cwd)) { showNotice("请填入项目的绝对路径，例如 D:\\Projects\\my-app。"); elements.cwd.focus(); return; }
    const args = { prompt: elements.prompt.value.trim(), cwd, model: state.draft.model, newThread: elements.newThread.checked };
    if (state.draft.effort) args.effort = state.draft.effort;
    state.busy = "start"; clearNotice(); renderControls();
    try {
      const result = await bridge.call("start", args, { timeout: 45000 }); applySnapshot(result);
      await refresh({ showError: true });
      if (!state.snapshot?.error) { elements.prompt.value = ""; elements.newThread.checked = false; }
      if (state.snapshot?.error) showNotice(typeof state.snapshot.error === "string" ? state.snapshot.error : state.snapshot.error.message || "任务未能开始。");
    } catch (error) { showNotice(error.message); await refresh(); }
    finally { state.busy = ""; render(); }
  }

  async function interrupt() {
    if (state.busy || !isConnected() || !isActive()) return;
    state.busy = "interrupt"; renderControls();
    try { applySnapshot(await bridge.call("interrupt", {})); await refresh({ showError: true }); }
    catch (error) { showNotice(error.message); }
    finally { state.busy = ""; render(); }
  }

  async function approve(requestId, decision) {
    if (state.pendingApprovals.has(requestId) || !isConnected()) return;
    state.pendingApprovals.add(requestId); renderApprovals();
    try { applySnapshot(await bridge.call("approve", { requestId, decision })); await refresh({ showError: true }); }
    catch (error) { showNotice(error.message); }
    finally { state.pendingApprovals.delete(requestId); renderApprovals(); }
  }

  elements.slider.addEventListener("input", () => selectEffort(Number(elements.slider.value)));
  elements.model.addEventListener("change", () => { state.draft.model = elements.model.value; state.draft.effort = ""; syncModelSelection(); renderEffort(); renderControls(); });
  elements.previewToggle.addEventListener("click", () => { state.preview = !state.preview; render(); });
  elements.prompt.addEventListener("input", renderControls);
  elements.cwd.addEventListener("input", renderControls);
  elements.connectButton.addEventListener("click", connect);
  elements.stop.addEventListener("click", interrupt);
  elements.refresh.addEventListener("click", () => refresh({ showError: true }));
  $("task-form").addEventListener("submit", start);
  $("notice-dismiss").addEventListener("click", clearNotice);
  $("theme-button").addEventListener("click", () => {
    const explicit = document.documentElement.dataset.theme;
    const isDark = explicit ? explicit === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
    document.documentElement.dataset.theme = isDark ? "light" : "dark"; state.manualTheme = true;
  });
  document.querySelector(".brand").addEventListener("click", event => { event.preventDefault(); window.scrollTo({ top: 0, behavior: "smooth" }); });
  for (const image of document.querySelectorAll(".dragon-image")) {
    image.addEventListener("error", () => { $("asset-placeholder").hidden = false; });
    image.addEventListener("load", () => { if ([...document.querySelectorAll(".dragon-image")].every(item => item.complete && item.naturalWidth > 0)) $("asset-placeholder").hidden = true; });
    if (image.complete && image.naturalWidth === 0) $("asset-placeholder").hidden = false;
  }
  document.addEventListener("visibilitychange", () => { clearTimeout(state.pollTimer); if (!document.hidden && state.panelVisible) { refresh(); schedulePoll(); } });
  window.addEventListener("pagehide", () => { clearTimeout(state.pollTimer); bridge.destroy(); });
  if (typeof IntersectionObserver !== "undefined") {
    const visibilityObserver = new IntersectionObserver(entries => {
      state.panelVisible = entries.some(entry => entry.isIntersecting);
      clearTimeout(state.pollTimer);
      if (state.panelVisible && !document.hidden) { refresh(); schedulePoll(); }
    });
    visibilityObserver.observe(document.body);
  }
  if (typeof ResizeObserver !== "undefined") {
    let resizeFrame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(resizeFrame);
      resizeFrame = requestAnimationFrame(() => bridge.resize(document.documentElement.scrollHeight));
    });
    observer.observe(document.body);
  }

  async function boot() {
    render();
    if (bridge.mode === "preview") { state.ready = true; render(); return; }
    try {
      await bridge.initialize(); state.ready = true;
      await refresh({ showError: true });
      if (isConnected() && !state.models.length) setModels(await bridge.call("models", {}, { timeout: 15000 }));
    } catch (error) {
      state.transportError = error.message; state.preview = true;
      showNotice(error.message);
    } finally { render(); schedulePoll(); }
  }

  boot();
})();

