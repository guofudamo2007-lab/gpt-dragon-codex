(function () {
  "use strict";

  const DragonState = window.DragonState;
  const STORAGE_KEY = "gpt-dragon-demo-v2";
  const $ = id => document.getElementById(id);
  const elements = {
    notice: $("notice"), noticeText: $("notice-text"), connection: $("connection-state"), connectionLabel: $("connection-label"),
    formBadge: $("form-badge"), previewBadge: $("preview-badge"), sessionBadge: $("session-badge"), stage: $("character-stage"),
    caption: $("stage-caption"), patBubble: $("pat-bubble"), patLayer: $("dragon-pat-layer"), patZone: $("pat-zone"),
    patHearts: $("pat-hearts"), openPetLink: $("open-pet-link"), mcpPetGuide: $("mcp-pet-guide"), mcpGuideClose: $("mcp-guide-close"), effortContext: $("effort-context"), nextTurn: $("next-turn-label"),
    effortLabel: $("effort-label"), effortCode: $("effort-code"), modelCaption: $("model-caption"), slider: $("effort-slider"),
    sliderFill: $("slider-fill"), ticks: $("effort-ticks"), effortDescription: $("effort-description"), demoStudio: $("demo-studio"),
    demoFormChips: $("demo-form-chips"), demoActivityChips: $("demo-activity-chips"), demoPatButton: $("demo-pat-button"),
    demoResetButton: $("demo-reset-button"), companionHint: $("companion-hint"), previewToggle: $("preview-toggle"),
    connectButton: $("connect-button"), connectTitle: $("connect-title"), connectDescription: $("connect-description"),
    model: $("model-select"), cwd: $("cwd-input"), prompt: $("prompt-input"), promptCount: $("prompt-count"),
    promptNote: $("prompt-note"), newThread: $("new-thread"), start: $("start-button"), startLabel: $("start-button-label"),
    stop: $("stop-button"), taskStatus: $("task-status"), approvals: $("approvals"), output: $("output-log"),
    emptyOutput: $("empty-output"), outputState: $("output-state"), refresh: $("refresh-button"), sessionMeta: $("session-meta"),
    lastUpdated: $("last-updated"), transportLabel: $("transport-label"), scopeNote: $("scope-note"), workbench: $("workbench")
  };

  const PREVIEW_LEVELS = DragonState.PREVIEW_LEVELS;
  const FORMS = DragonState.FORMS;
  const DEMO_ACTIVITIES = DragonState.DEMO_ACTIVITIES;
  const EFFORT_LABELS = { none: "关闭", minimal: "轻度", low: "较低", medium: "中等", high: "较高", xhigh: "极高", max: "Max", ultra: "Ultra" };
  const STATUS_LABELS = { idle: "尚未运行", running: "正在工作", needs_input: "等你处理", completed: "已完成", interrupted: "已停止", failed: "运行失败" };
  const FORM_BADGE_LABELS = { sleepy: "呆萌态", awake: "清醒态", awakened: "觉醒态" };
  const ACTIVE_STATUSES = new Set(["running", "needs_input"]);

  function loadStoredDemo() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return DragonState.normalizeDemoState(JSON.parse(raw));
    } catch (_) { /* Storage may be disabled in sandboxed host iframes. */ }
    return DragonState.normalizeDemoState({ active: false, form: "auto", effortIndex: 1, activity: "idle", patCount: 0 });
  }

  function saveStoredDemo(demo) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(demo)); } catch (_) { /* ignore */ }
  }

  const query = new URLSearchParams(location.search);
  const storedDemo = loadStoredDemo();
  const senderId = "console-" + Math.random().toString(36).slice(2, 10);
  const state = {
    snapshot: null, models: [], draft: { model: "", effort: "" },
    previewIndex: storedDemo.effortIndex,
    demoForm: storedDemo.form,
    demoActivity: storedDemo.activity,
    patCount: storedDemo.patCount,
    preview: false,
    demoOnly: false,
    lastSyncedRevision: -1,
    demoPostSeq: 0,
    demoPostInFlight: false,
    lastSuccessAt: 0,
    busy: "", ready: false, transportError: "", refreshing: false, panelVisible: true, pollTimer: null,
    lastMessageSignature: "", lastApprovalSignature: "", lastModelSignature: "", lastTickSignature: "",
    lastServerError: "", pendingApprovals: new Set(), manualTheme: false,
    patBubbleTimer: null, patAnimTimer: null, currentForm: "sleepy"
  };

  const bridge = new window.DragonBridge({ onSnapshot: applySnapshot, onHostContext: applyHostContext });
  const forceDemoFromQuery = query.get("demo") === "1" || query.get("preview") === "1";
  state.preview = bridge.mode === "preview" || forceDemoFromQuery;
  if (elements.openPetLink) {
    if (bridge.mode === "preview") {
      elements.openPetLink.href = "./pet.html";
    } else if (bridge.mode === "mcp") {
      elements.openPetLink.href = "#mcp-pet-guide";
      elements.openPetLink.removeAttribute("target");
      elements.openPetLink.removeAttribute("rel");
      elements.openPetLink.title = "查看本机桌宠与陪伴小窗启动方式";
      const labelSpan = elements.openPetLink.querySelector("span");
      if (labelSpan) labelSpan.textContent = "桌宠指引";
      elements.openPetLink.addEventListener("click", event => {
        event.preventDefault();
        if (elements.mcpPetGuide) elements.mcpPetGuide.hidden = !elements.mcpPetGuide.hidden;
      });
    } else {
      elements.openPetLink.href = state.preview ? "/pet?demo=1" : "/pet";
    }
  }
  elements.mcpGuideClose?.addEventListener("click", () => {
    if (elements.mcpPetGuide) elements.mcpPetGuide.hidden = true;
  });

  const syncChannel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("gpt-dragon-sync") : null;

  function formatTime(ms) {
    if (!ms) return "";
    try { return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }); }
    catch (_) { return ""; }
  }

  function currentDemoPayload() {
    return DragonState.normalizeDemoState({
      active: state.demoOnly ? true : state.preview,
      form: state.demoForm,
      effortIndex: state.previewIndex,
      activity: state.demoActivity,
      patCount: state.patCount
    });
  }

  function persistAndBroadcastDemo() {
    const payload = currentDemoPayload();
    saveStoredDemo(payload);
    if (elements.openPetLink && bridge.mode === "http") {
      elements.openPetLink.href = payload.active ? "/pet?demo=1" : "/pet";
    }
    try { syncChannel?.postMessage({ type: "demo", senderId, payload }); } catch (_) { /* ignore */ }
    if (bridge.mode === "http" && state.ready) {
      const seq = ++state.demoPostSeq;
      state.demoPostInFlight = true;
      void bridge.setDemo(payload).then(res => {
        if (seq === state.demoPostSeq && res && typeof res.revision === "number") {
          state.lastSyncedRevision = Math.max(state.lastSyncedRevision, res.revision);
        }
      }).finally(() => {
        if (seq === state.demoPostSeq) state.demoPostInFlight = false;
      });
    }
  }

  const indicateShot = DragonState.mountPerformance(elements.stage, $("play-show"), bridge, currentDemoPayload, applyIncomingDemo);

  function applyIncomingDemo(raw) {
    if (!raw || typeof raw !== "object") return;
    if (bridge.mode === "http") indicateShot(raw.showStep);
    const normalized = DragonState.normalizeDemoState(raw, currentDemoPayload());
    const patIncreased = normalized.patCount > state.patCount;
    state.preview = (bridge.mode === "preview" || state.demoOnly) ? true : normalized.active;
    state.demoForm = normalized.form;
    state.previewIndex = normalized.effortIndex;
    state.demoActivity = normalized.activity;
    state.patCount = normalized.patCount;
    saveStoredDemo(normalized);
    if (elements.openPetLink && bridge.mode === "http") {
      elements.openPetLink.href = state.preview ? "/pet?demo=1" : "/pet";
    }
    render();
    if (patIncreased) playPatEffects(false);
  }

  if (syncChannel) {
    syncChannel.onmessage = event => {
      if (event?.data?.type !== "demo" || event.data.senderId === senderId) return;
      applyIncomingDemo(event.data.payload);
    };
  }
  window.addEventListener("storage", event => {
    if (event.key !== STORAGE_KEY || !event.newValue) return;
    try { applyIncomingDemo(JSON.parse(event.newValue)); } catch (_) { /* ignore */ }
  });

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

  function buildDemoStudioChips() {
    const formFrag = document.createDocumentFragment();
    for (const form of FORMS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "demo-chip";
      btn.dataset.form = form.id;
      btn.textContent = form.label;
      btn.title = form.description;
      btn.addEventListener("click", () => {
        state.demoForm = form.id;
        render();
        persistAndBroadcastDemo();
      });
      formFrag.append(btn);
    }
    elements.demoFormChips.replaceChildren(formFrag);

    const actFrag = document.createDocumentFragment();
    for (const act of DEMO_ACTIVITIES) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "demo-chip";
      btn.dataset.activity = act.id;
      btn.textContent = act.label;
      btn.addEventListener("click", () => {
        state.demoActivity = act.id;
        render();
        persistAndBroadcastDemo();
      });
      actFrag.append(btn);
    }
    elements.demoActivityChips.replaceChildren(actFrag);
  }

  function renderDemoStudio() {
    elements.demoStudio.hidden = !state.preview;
    for (const btn of elements.demoFormChips.children) {
      btn.setAttribute("aria-pressed", String(btn.dataset.form === state.demoForm));
    }
    for (const btn of elements.demoActivityChips.children) {
      btn.setAttribute("aria-pressed", String(btn.dataset.activity === state.demoActivity));
    }
  }

  function renderConnection() {
    const connected = isConnected();
    const modePreview = bridge.mode === "preview";
    const isolatedDemo = state.demoOnly;
    const connecting = state.busy === "connect" || (!state.ready && bridge.mode === "mcp" && !state.transportError);
    elements.connection.dataset.state = connecting ? "connecting" : state.transportError ? "error" : connectionValue();
    elements.connectionLabel.textContent = modePreview ? "本地外观演示" : isolatedDemo ? "演示隔离模式" : connecting ? "正在连接" : state.transportError ? "连接已断开" : connected ? "Codex 已连接" : connectionValue() === "error" ? "Codex 连接失败" : "Codex 未连接";
    elements.previewBadge.hidden = !state.preview;
    elements.sessionBadge.hidden = !connected || state.preview;
    elements.connectButton.disabled = modePreview || isolatedDemo || Boolean(state.busy) || (!state.ready && !state.transportError);
    elements.connectButton.querySelector("span").textContent = state.busy === "connect" ? "连接中" : connected ? "重连" : "连接";
    const needsLogin = state.snapshot?.auth?.status === "required";
    elements.connectTitle.textContent = modePreview ? "现在是离线外观演示" : isolatedDemo ? "当前为演示隔离模式（Codex 后台已禁用）" : needsLogin ? "需要登录 Codex" : connected ? "本机 Codex 已连接" : "连接本机 Codex";
    elements.connectDescription.textContent = modePreview ? "无额度也可完整测试形态、动作和 Max / Ultra 发光；从服务启动后可运行真实任务。" : isolatedDemo ? "演示入口只开放外观与小窗同步，不读取会话也不执行真实任务。如需连接真实 Codex，请用普通启动（不带 --demo）。" : needsLogin ? "请先在本机完成 Codex 登录，然后重新连接。" : connected ? "使用 Codex 返回的模型和推理档位。" : "读取可用模型后，就能开始任务；不连接也可点下方「试试外观」。";
    elements.previewToggle.hidden = modePreview || isolatedDemo;
    elements.previewToggle.textContent = state.preview ? "返回真实状态" : "试试外观";
    elements.transportLabel.textContent = bridge.mode === "preview" ? "离线外观演示 · 不消耗额度" : isolatedDemo ? "本机演示隔离 · 已禁用 Codex 后台" : bridge.mode === "mcp" ? "Codex 插件面板" : "本地连接";
    elements.companionHint.textContent = state.preview ? "演示只改变外观，不会改动真实任务设置。点龙娘头顶可摸头。" : "眼睛亮度与动作对应真实会话状态。点龙娘头顶可摸头。";
    const rawStatus = state.snapshot?.status || "idle";
    const status = (state.transportError || (ACTIVE_STATUSES.has(rawStatus) && !connected)) ? "unknown" : rawStatus;
    elements.taskStatus.dataset.state = status;
    elements.taskStatus.textContent = status === "unknown" ? "状态待确认" : STATUS_LABELS[status] || String(status);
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
    const rawStatus = state.snapshot?.status || "idle";
    const liveStatus = (state.transportError || (ACTIVE_STATUSES.has(rawStatus) && !isConnected())) ? "unknown" : rawStatus;

    const visual = DragonState.resolveDragonVisual({
      preview: state.preview,
      demoForm: state.demoForm,
      demoActivity: state.demoActivity,
      liveActivity: liveStatus,
      selectedValue: selected?.value || "",
      progress,
      connected: isConnected()
    });
    state.currentForm = visual.form;

    elements.effortContext.textContent = state.preview ? "外观演示（不消耗额度）" : "待发送档位";
    elements.nextTurn.hidden = state.preview || !isConnected() || !model;
    elements.effortLabel.textContent = selected?.label || (model ? "模型默认" : "等待连接");
    elements.effortCode.textContent = !state.preview && selected && selected.label !== selected.value ? selected.value : "";
    elements.modelCaption.textContent = state.preview ? "只演示表情与动作 · 与真实推理设置完全隔离" : model ? model.displayName || model.model || model.id : "连接后读取真实模型与可用档位";
    elements.slider.max = String(Math.max(1, levels.length - 1));
    elements.slider.value = String(index);
    elements.slider.disabled = !enabled || levels.length < 2;
    elements.slider.setAttribute("aria-valuetext", selected ? selected.label + (state.preview ? "，外观演示" : "，下一轮生效") : "暂无可用档位");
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

    elements.stage.dataset.face = visual.face;
    elements.stage.dataset.form = visual.form;
    elements.stage.dataset.activity = visual.activity;
    elements.stage.dataset.eyeLevel = visual.eyeLevel;
    elements.stage.style.setProperty("--eye-intensity", visual.eyeIntensity.toFixed(3));
    elements.stage.style.setProperty("--stage-energy", visual.stageEnergy.toFixed(3));
    elements.formBadge.textContent = FORM_BADGE_LABELS[visual.form] || "清醒态";

    if (state.preview) {
      const actInfo = DEMO_ACTIVITIES.find(item => item.id === visual.activity);
      elements.caption.textContent = actInfo ? actInfo.caption : "拖一下滑块，叫醒这只小龙。";
    } else {
      const timeHint = state.lastSuccessAt ? "（上次同步 " + formatTime(state.lastSuccessAt) + "）" : "";
      elements.caption.textContent = liveStatus === "unknown" ? "连接中断" + timeHint + "，状态待确认。" : liveStatus === "running" ? "在做了，给我一点点时间。" : liveStatus === "needs_input" ? "这里，需要你看一眼。" : liveStatus === "completed" ? "做好了，来看看。" : liveStatus === "failed" ? "遇到了问题，我们一起看看。" : liveStatus === "interrupted" ? "已经停下，等你的下一句话。" : "准备好，再唤醒我。";
    }
  }

  function selectEffort(index) {
    const levels = state.preview ? PREVIEW_LEVELS : effortsFor(currentModel());
    if (!Number.isInteger(index) || index < 0 || index >= levels.length) return;
    if (state.preview) {
      state.previewIndex = index;
      persistAndBroadcastDemo();
    } else if (isConnected()) {
      state.draft.effort = levels[index].value;
    }
    renderEffort();
    renderControls();
  }

  function isAbsolutePath(value) { return value.startsWith("/") || /^[A-Za-z]:[\\/]/.test(value) || /^\\\\[^\\]+\\[^\\]+/.test(value); }

  function renderControls() {
    const active = isActive();
    elements.start.disabled = !state.ready || !isConnected() || state.snapshot?.auth?.status === "required" || state.preview || !currentModel() || active || Boolean(state.busy) || !elements.prompt.value.trim() || !isAbsolutePath(elements.cwd.value.trim());
    elements.startLabel.textContent = state.busy === "start" ? "正在提交" : state.preview ? "演示中" : "开始任务";
    elements.stop.hidden = !active;
    elements.stop.disabled = state.busy === "interrupt" || !isConnected();
    elements.prompt.disabled = state.busy === "start";
    elements.cwd.disabled = active || state.busy === "start";
    elements.newThread.disabled = active || Boolean(state.busy);
    elements.refresh.disabled = bridge.mode === "preview" || !state.ready || state.refreshing;
    elements.promptCount.textContent = String(elements.prompt.value.length);
    elements.promptNote.textContent = state.preview ? "当前仅演示外观，真实任务提交已停用" : active ? "可以准备下一条；本轮结束后再发送" : "发送时使用上方所选模型与档位";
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

  function render() {
    renderConnection();
    renderModels();
    renderEffort();
    renderDemoStudio();
    renderControls();
    renderMessages();
    renderApprovals();
  }

  /* Head-pat interaction (works in both live and demo modes, zero Codex side effect) */
  function spawnPatHearts() {
    const glyphs = ["♡", "✦", "✧"];
    for (let i = 0; i < 3; i++) {
      const heart = document.createElement("span");
      heart.className = "pat-heart";
      heart.textContent = glyphs[(state.patCount + i) % glyphs.length];
      heart.style.left = (38 + i * 12 + (Math.random() * 6 - 3)).toFixed(1) + "%";
      heart.style.top = (16 + (i % 2) * 5) + "%";
      heart.style.animationDelay = (i * 0.08) + "s";
      elements.patHearts.append(heart);
      setTimeout(() => heart.remove(), 1100);
    }
  }

  function playPatEffects(shouldBroadcast = true) {
    elements.patLayer.classList.remove("is-patted");
    void elements.patLayer.offsetWidth;
    elements.patLayer.classList.add("is-patted");
    clearTimeout(state.patAnimTimer);
    state.patAnimTimer = setTimeout(() => elements.patLayer.classList.remove("is-patted"), 620);
    spawnPatHearts();
    elements.patBubble.textContent = DragonState.nextPatMessage(state.currentForm, state.patCount);
    elements.patBubble.hidden = false;
    clearTimeout(state.patBubbleTimer);
    state.patBubbleTimer = setTimeout(() => { elements.patBubble.hidden = true; }, 3600);
    if (shouldBroadcast) {
      state.patCount += 1;
      persistAndBroadcastDemo();
    }
  }

  /* Lightweight damped pointer follow (sleeps at 0% CPU when pointer stops moving) */
  function initPointerFollow() {
    const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)");
    const current = { tiltDeg: 0, shiftX: 0, shiftY: 0, eyeShiftX: 0, eyeShiftY: 0 };
    const target = { tiltDeg: 0, shiftX: 0, shiftY: 0, eyeShiftX: 0, eyeShiftY: 0 };
    let rafId = 0;

    function applyStyles() {
      elements.stage.style.setProperty("--tilt-deg", current.tiltDeg.toFixed(2) + "deg");
      elements.stage.style.setProperty("--shift-x", current.shiftX.toFixed(2) + "px");
      elements.stage.style.setProperty("--shift-y", current.shiftY.toFixed(2) + "px");
      elements.stage.style.setProperty("--eye-shift-x", current.eyeShiftX.toFixed(2) + "%");
      elements.stage.style.setProperty("--eye-shift-y", current.eyeShiftY.toFixed(2) + "%");
    }

    function tick() {
      rafId = 0;
      let moving = false;
      for (const key of Object.keys(current)) {
        const diff = target[key] - current[key];
        if (Math.abs(diff) > 0.015) {
          current[key] += diff * 0.16;
          moving = true;
        } else {
          current[key] = target[key];
        }
      }
      applyStyles();
      if (moving && !document.hidden) rafId = requestAnimationFrame(tick);
    }

    function schedule() {
      if (!rafId && !document.hidden) rafId = requestAnimationFrame(tick);
    }

    window.addEventListener("pointermove", event => {
      if (reduced?.matches || document.hidden) return;
      const rect = elements.stage.getBoundingClientRect();
      const next = DragonState.resolvePointerOffset({
        clientX: event.clientX,
        clientY: event.clientY,
        rect,
        reducedMotion: Boolean(reduced?.matches)
      });
      Object.assign(target, next);
      schedule();
    }, { passive: true });

    window.addEventListener("pointerleave", () => {
      Object.assign(target, { tiltDeg: 0, shiftX: 0, shiftY: 0, eyeShiftX: 0, eyeShiftY: 0 });
      schedule();
    });
  }

  async function refresh(options) {
    if (state.refreshing || bridge.mode === "preview" || !state.ready || bridge.closed) return;
    state.refreshing = true; renderControls();
    try {
      const [snapshot, demo] = await Promise.all([
        bridge.call("status", {}, { timeout: 8000 }),
        bridge.mode === "http" ? bridge.getDemo({ throwOnError: true }) : Promise.resolve(null)
      ]);
      state.lastSuccessAt = Date.now();
      state.transportError = "";
      state.demoOnly = Boolean(snapshot?.demoOnly);
      if (state.demoOnly) state.preview = true;
      applySnapshot(snapshot);
      if (!state.demoPostInFlight && demo && typeof demo === "object") {
        const rev = typeof demo.revision === "number" ? demo.revision : -1;
        if (rev > state.lastSyncedRevision && (rev > 0 || demo.updatedAt)) {
          state.lastSyncedRevision = rev;
          applyIncomingDemo(demo);
        }
      }
    } catch (error) {
      state.transportError = error.message;
      if (options?.showError) showNotice(error.message);
      render();
    } finally { state.refreshing = false; renderControls(); }
  }

  function schedulePoll() {
    clearTimeout(state.pollTimer);
    if (bridge.mode === "preview" || bridge.closed || document.hidden || !state.panelVisible) return;
    state.pollTimer = setTimeout(async () => { await refresh(); schedulePoll(); }, state.transportError ? 1500 : 750);
  }

  async function connect() {
    if (state.busy || bridge.mode === "preview") return;
    state.busy = "connect"; clearNotice(); render();
    try {
      await bridge.initialize(); state.ready = true;
      const result = await bridge.call("connect", {}, { timeout: 45000 }); applySnapshot(result);
      const models = await bridge.call("models", {}, { timeout: 15000 }); setModels(models);
      await refresh({ showError: true });
      if (isConnected()) { state.preview = false; persistAndBroadcastDemo(); }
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

  buildDemoStudioChips();
  initPointerFollow();

  elements.slider.addEventListener("input", () => selectEffort(Number(elements.slider.value)));
  elements.model.addEventListener("change", () => { state.draft.model = elements.model.value; state.draft.effort = ""; syncModelSelection(); renderEffort(); renderControls(); });
  elements.previewToggle.addEventListener("click", () => { state.preview = !state.preview; render(); persistAndBroadcastDemo(); });
  elements.patZone.addEventListener("click", () => playPatEffects(true));
  elements.demoPatButton.addEventListener("click", () => playPatEffects(true));
  elements.demoResetButton.addEventListener("click", () => {
    state.demoForm = "auto";
    state.demoActivity = "idle";
    state.previewIndex = 1;
    render();
    persistAndBroadcastDemo();
  });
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
  window.addEventListener("pagehide", () => { clearTimeout(state.pollTimer); syncChannel?.close(); bridge.destroy(); });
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
      if (forceDemoFromQuery && state.lastSyncedRevision < 1) {
        persistAndBroadcastDemo();
      }
    } catch (error) {
      state.transportError = error.message; state.preview = true;
      showNotice(error.message);
    } finally { render(); schedulePoll(); }
  }

  boot();
})();
