(function () {
  "use strict";

  const DragonState = window.DragonState;
  const STORAGE_KEY = "gpt-dragon-demo-v2";
  const $ = id => document.getElementById(id);

  const elements = {
    modePill: $("pet-mode-pill"),
    formPill: $("pet-form-pill"),
    stage: $("character-stage"),
    caption: $("stage-caption"),
    patBubble: $("pat-bubble"),
    patLayer: $("dragon-pat-layer"),
    patZone: $("pat-zone"),
    patHearts: $("pat-hearts"),
    popover: $("pet-popover"),
    modeToggle: $("pet-mode-toggle"),
    effortChips: $("pet-effort-chips"),
    formChips: $("pet-form-chips"),
    activityChips: $("pet-activity-chips"),
    patBtn: $("pet-pat-btn"),
    drawerBtn: $("pet-drawer-btn"),
    sizeBtn: $("pet-size-btn"),
    bgBtn: $("pet-bg-btn"),
    consoleLink: $("pet-console-link")
  };

  const FORM_LABELS = { sleepy: "呆萌态", awake: "清醒态", awakened: "觉醒态" };
  const STATUS_LABELS = { idle: "待机", running: "工作中", needs_input: "等确认", completed: "已完成", interrupted: "已停止", failed: "出错", unknown: "待确认" };
  const SIZES = [
    { id: "sm", label: "小号" },
    { id: "md", label: "中号" },
    { id: "lg", label: "大号" }
  ];
  const BGS = [
    { id: "soft", label: "柔底" },
    { id: "transparent", label: "透明" },
    { id: "chroma", label: "绿幕" }
  ];

  function loadStoredDemo() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return DragonState.normalizeDemoState(JSON.parse(raw));
    } catch (_) { /* ignore */ }
    return DragonState.normalizeDemoState({ active: true, form: "auto", effortIndex: 2, activity: "idle", patCount: 0 });
  }

  function saveStoredDemo(demo) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(demo)); } catch (_) { /* ignore */ }
  }

  const query = new URLSearchParams(location.search);
  document.body.classList.toggle("capture-view", query.get("capture") === "1");
  const bridge = new window.DragonBridge({});
  const stored = loadStoredDemo();
  const senderId = "pet-" + Math.random().toString(36).slice(2, 10);
  const state = {
    snapshot: null,
    demo: DragonState.normalizeDemoState({
      ...stored,
      active: bridge.mode === "preview" ? true : (query.get("demo") === "1" ? true : stored.active)
    }),
    demoOnly: false,
    lastSyncedRevision: -1,
    demoPostSeq: 0,
    demoPostInFlight: false,
    transportError: "",
    consecutiveFailures: 0,
    lastSuccessAt: 0,
    stale: false,
    sizeIndex: Math.max(0, SIZES.findIndex(item => item.id === (query.get("size") || "md"))),
    bgIndex: query.get("transparent") === "1" ? 1 : query.get("chroma") === "1" ? 2 : 0,
    drawerOpen: query.get("drawer") === "1",
    currentForm: "sleepy",
    pollTimer: null,
    patAnimTimer: null,
    patBubbleTimer: null
  };

  if (bridge.mode === "preview") {
    elements.consoleLink.href = "./panel.html";
  }

  const syncChannel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("gpt-dragon-sync") : null;

  function formatTime(ms) {
    if (!ms) return "";
    try { return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }); }
    catch (_) { return ""; }
  }

  function broadcastDemo() {
    if (state.demoOnly) state.demo = { ...state.demo, active: true };
    saveStoredDemo(state.demo);
    try { syncChannel?.postMessage({ type: "demo", senderId, payload: state.demo }); } catch (_) { /* ignore */ }
    if (bridge.mode === "http") {
      const seq = ++state.demoPostSeq;
      state.demoPostInFlight = true;
      void bridge.setDemo(state.demo).then(res => {
        if (seq === state.demoPostSeq && res && typeof res.revision === "number") {
          state.lastSyncedRevision = Math.max(state.lastSyncedRevision, res.revision);
        }
      }).finally(() => {
        if (seq === state.demoPostSeq) state.demoPostInFlight = false;
      });
    }
  }

  const indicateShot = DragonState.mountPerformance(elements.stage, $("play-show"), bridge, () => state.demo, applyIncomingDemo);

  function applyIncomingDemo(raw) {
    if (!raw || typeof raw !== "object") return;
    if (bridge.mode === "http") indicateShot(raw.showStep);
    const next = DragonState.normalizeDemoState(raw, state.demo);
    const patIncreased = next.patCount > state.demo.patCount;
    state.demo = {
      ...next,
      active: (bridge.mode === "preview" || state.demoOnly) ? true : next.active
    };
    saveStoredDemo(state.demo);
    render();
    if (patIncreased) playPat(false);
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

  function buildControls() {
    const effFrag = document.createDocumentFragment();
    DragonState.PREVIEW_LEVELS.forEach((level, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "demo-chip";
      btn.dataset.index = String(idx);
      btn.textContent = level.label;
      btn.addEventListener("click", () => {
        state.demo = { ...state.demo, active: true, effortIndex: idx };
        render();
        broadcastDemo();
      });
      effFrag.append(btn);
    });
    elements.effortChips.replaceChildren(effFrag);

    const formFrag = document.createDocumentFragment();
    for (const form of DragonState.FORMS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "demo-chip";
      btn.dataset.form = form.id;
      btn.textContent = form.label;
      btn.addEventListener("click", () => {
        state.demo = { ...state.demo, active: true, form: form.id };
        render();
        broadcastDemo();
      });
      formFrag.append(btn);
    }
    elements.formChips.replaceChildren(formFrag);

    const actFrag = document.createDocumentFragment();
    for (const act of DragonState.DEMO_ACTIVITIES) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "demo-chip";
      btn.dataset.activity = act.id;
      btn.textContent = act.label;
      btn.addEventListener("click", () => {
        state.demo = { ...state.demo, active: true, activity: act.id };
        render();
        broadcastDemo();
      });
      actFrag.append(btn);
    }
    elements.activityChips.replaceChildren(actFrag);
  }

  function render() {
    const size = SIZES[state.sizeIndex] || SIZES[1];
    const bg = BGS[state.bgIndex] || BGS[0];
    document.body.dataset.size = size.id;
    document.body.dataset.bg = bg.id;
    elements.sizeBtn.textContent = size.label;
    elements.bgBtn.textContent = bg.label;
    elements.popover.hidden = !state.drawerOpen;
    elements.drawerBtn.setAttribute("aria-expanded", String(state.drawerOpen));

    const disconnectedOrStale = bridge.mode === "http" && (state.stale || Boolean(state.transportError));
    const connected = !disconnectedOrStale && state.snapshot?.connection === "connected";
    const demoActive = bridge.mode === "preview" || state.demoOnly || state.demo.active;
    const levels = DragonState.PREVIEW_LEVELS;
    const selectedDemo = levels[state.demo.effortIndex] || levels[2];
    const liveEffort = state.snapshot?.effort || "";
    const liveModels = Array.isArray(state.snapshot?.models) ? state.snapshot.models : [];
    const liveModelObj = liveModels.find(m => m.model === state.snapshot?.model || m.id === state.snapshot?.model);
    const liveEfforts = Array.isArray(liveModelObj?.supportedReasoningEfforts)
      ? liveModelObj.supportedReasoningEfforts.map(e => typeof e === "string" ? e : e.reasoningEffort)
      : [];
    const liveIdx = liveEfforts.indexOf(liveEffort);
    const liveProgress = liveEfforts.length > 1 && liveIdx >= 0 ? liveIdx / (liveEfforts.length - 1) : 0;
    const demoProgress = levels.length > 1 ? state.demo.effortIndex / (levels.length - 1) : 0;
    const rawLiveStatus = state.snapshot?.status || "idle";
    const liveActivity = disconnectedOrStale ? "unknown" : rawLiveStatus;

    const visual = DragonState.resolveDragonVisual({
      preview: demoActive,
      demoForm: state.demo.form,
      demoActivity: state.demo.activity,
      liveActivity,
      selectedValue: demoActive ? selectedDemo.value : liveEffort,
      progress: demoActive ? demoProgress : liveProgress,
      connected
    });
    state.currentForm = visual.form;

    elements.stage.dataset.face = visual.face;
    elements.stage.dataset.form = visual.form;
    elements.stage.dataset.activity = visual.activity;
    elements.stage.dataset.eyeLevel = visual.eyeLevel;
    elements.stage.style.setProperty("--eye-intensity", visual.eyeIntensity.toFixed(3));
    elements.stage.style.setProperty("--stage-energy", visual.stageEnergy.toFixed(3));

    const timeHint = state.lastSuccessAt ? "（上次同步 " + formatTime(state.lastSuccessAt) + "）" : "";
    if (demoActive) {
      const actInfo = DragonState.DEMO_ACTIVITIES.find(a => a.id === visual.activity);
      if (disconnectedOrStale) {
        elements.modePill.dataset.mode = "stale";
        elements.modePill.textContent = "演示 · 服务已失联";
        elements.caption.textContent = "与本地服务断开" + timeHint + "，当前仅本地演示。";
      } else {
        elements.modePill.dataset.mode = "demo";
        elements.modePill.textContent = "演示 · " + selectedDemo.label + " · " + (actInfo?.label || "待机");
        elements.caption.textContent = actInfo?.caption || "点一下摸摸龙娘的头。";
      }
    } else if (disconnectedOrStale) {
      elements.modePill.dataset.mode = "error";
      elements.modePill.textContent = "服务失联 · 状态待确认";
      elements.caption.textContent = "无法连接本地服务" + timeHint + "：" + (state.transportError || "状态已过期，等待重连。");
    } else {
      elements.modePill.dataset.mode = "live";
      const statusText = STATUS_LABELS[visual.activity] || visual.activity;
      elements.modePill.textContent = (connected ? "真实 · " : "未连接 · ") + statusText;
      elements.caption.textContent = visual.activity === "running" ? "正在专注执行任务…" : visual.activity === "needs_input" ? "控制台有待确认请求！" : visual.activity === "completed" ? "任务已完成！" : visual.activity === "failed" ? "任务遇到错误，请查看控制台。" : connected ? "已连接独立 Codex 会话。" : "等待连接本机 Codex，或点下方「演示」。";
    }
    elements.formPill.textContent = FORM_LABELS[visual.form] || "清醒态";

    elements.modeToggle.disabled = bridge.mode === "preview" || state.demoOnly;
    elements.modeToggle.textContent = bridge.mode === "preview" ? "离线演示模式" : state.demoOnly ? "演示隔离模式" : demoActive ? "切回真实状态" : "进入外观演示";

    for (const btn of elements.effortChips.children) {
      btn.setAttribute("aria-pressed", String(demoActive && Number(btn.dataset.index) === state.demo.effortIndex));
    }
    for (const btn of elements.formChips.children) {
      btn.setAttribute("aria-pressed", String(demoActive && btn.dataset.form === state.demo.form));
    }
    for (const btn of elements.activityChips.children) {
      btn.setAttribute("aria-pressed", String(demoActive && btn.dataset.activity === state.demo.activity));
    }
  }

  function spawnHearts() {
    const glyphs = ["♡", "✦", "✧"];
    for (let i = 0; i < 3; i++) {
      const heart = document.createElement("span");
      heart.className = "pat-heart";
      heart.textContent = glyphs[(state.demo.patCount + i) % glyphs.length];
      heart.style.left = (38 + i * 12 + (Math.random() * 6 - 3)).toFixed(1) + "%";
      heart.style.top = (16 + (i % 2) * 5) + "%";
      heart.style.animationDelay = (i * 0.08) + "s";
      elements.patHearts.append(heart);
      setTimeout(() => heart.remove(), 1100);
    }
  }

  function playPat(shouldBroadcast = true) {
    elements.patLayer.classList.remove("is-patted");
    void elements.patLayer.offsetWidth;
    elements.patLayer.classList.add("is-patted");
    clearTimeout(state.patAnimTimer);
    state.patAnimTimer = setTimeout(() => elements.patLayer.classList.remove("is-patted"), 620);
    spawnHearts();
    elements.patBubble.textContent = DragonState.nextPatMessage(state.currentForm, state.demo.patCount);
    elements.patBubble.hidden = false;
    clearTimeout(state.patBubbleTimer);
    state.patBubbleTimer = setTimeout(() => { elements.patBubble.hidden = true; }, 3600);
    if (shouldBroadcast) {
      state.demo = { ...state.demo, patCount: state.demo.patCount + 1 };
      broadcastDemo();
    }
  }

  function initPointerFollow() {
    const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)");
    const current = { tiltDeg: 0, shiftX: 0, shiftY: 0, eyeShiftX: 0, eyeShiftY: 0 };
    const target = { tiltDeg: 0, shiftX: 0, shiftY: 0, eyeShiftX: 0, eyeShiftY: 0 };
    let rafId = 0;

    function tick() {
      rafId = 0;
      let moving = false;
      for (const key of Object.keys(current)) {
        const diff = target[key] - current[key];
        if (Math.abs(diff) > 0.015) { current[key] += diff * 0.16; moving = true; }
        else current[key] = target[key];
      }
      elements.stage.style.setProperty("--tilt-deg", current.tiltDeg.toFixed(2) + "deg");
      elements.stage.style.setProperty("--shift-x", current.shiftX.toFixed(2) + "px");
      elements.stage.style.setProperty("--shift-y", current.shiftY.toFixed(2) + "px");
      elements.stage.style.setProperty("--eye-shift-x", current.eyeShiftX.toFixed(2) + "%");
      elements.stage.style.setProperty("--eye-shift-y", current.eyeShiftY.toFixed(2) + "%");
      if (moving && !document.hidden) rafId = requestAnimationFrame(tick);
    }

    window.addEventListener("pointermove", event => {
      if (reduced?.matches || document.hidden) return;
      const rect = elements.stage.getBoundingClientRect();
      Object.assign(target, DragonState.resolvePointerOffset({
        clientX: event.clientX, clientY: event.clientY, rect, reducedMotion: Boolean(reduced?.matches)
      }));
      if (!rafId) rafId = requestAnimationFrame(tick);
    }, { passive: true });

    window.addEventListener("pointerleave", () => {
      Object.assign(target, { tiltDeg: 0, shiftX: 0, shiftY: 0, eyeShiftX: 0, eyeShiftY: 0 });
      if (!rafId) rafId = requestAnimationFrame(tick);
    });
  }

  async function poll() {
    if (bridge.mode !== "http" || document.hidden) return;
    try {
      const [snapshot, demo] = await Promise.all([
        bridge.call("status", {}, { timeout: 6000 }),
        bridge.getDemo({ throwOnError: true })
      ]);
      state.consecutiveFailures = 0;
      state.transportError = "";
      state.stale = false;
      state.lastSuccessAt = Date.now();
      if (snapshot && typeof snapshot === "object") {
        state.snapshot = snapshot;
        state.demoOnly = Boolean(snapshot.demoOnly);
      }
      if (!state.demoPostInFlight && demo && typeof demo === "object") {
        const rev = typeof demo.revision === "number" ? demo.revision : -1;
        if (rev > state.lastSyncedRevision && (rev > 0 || demo.updatedAt)) {
          state.lastSyncedRevision = rev;
          applyIncomingDemo(demo);
        }
      }
      render();
    } catch (error) {
      state.consecutiveFailures += 1;
      state.transportError = error instanceof Error ? error.message : "无法连接本地服务。";
      if (state.consecutiveFailures >= 2 || state.lastSuccessAt === 0 || (Date.now() - state.lastSuccessAt > 4000)) {
        state.stale = true;
      }
      render();
    }
    state.pollTimer = setTimeout(poll, state.stale ? 950 : 650);
  }

  $("capture-toggle").addEventListener("click", () => { document.body.classList.toggle("capture-view"); state.drawerOpen = false; render(); });
  buildControls();
  initPointerFollow();
  elements.patZone.addEventListener("click", () => playPat(true));
  elements.patBtn.addEventListener("click", () => playPat(true));
  elements.drawerBtn.addEventListener("click", () => { state.drawerOpen = !state.drawerOpen; render(); });
  elements.sizeBtn.addEventListener("click", () => { state.sizeIndex = (state.sizeIndex + 1) % SIZES.length; render(); });
  elements.bgBtn.addEventListener("click", () => { state.bgIndex = (state.bgIndex + 1) % BGS.length; render(); });
  elements.modeToggle.addEventListener("click", () => {
    if (bridge.mode === "preview") return;
    state.demo = { ...state.demo, active: !state.demo.active };
    render();
    broadcastDemo();
  });
  for (const image of document.querySelectorAll(".dragon-image")) {
    image.addEventListener("error", () => { $("asset-placeholder").hidden = false; });
    image.addEventListener("load", () => { if ([...document.querySelectorAll(".dragon-image")].every(item => item.complete && item.naturalWidth > 0)) $("asset-placeholder").hidden = true; });
  }
  document.addEventListener("visibilitychange", () => {
    clearTimeout(state.pollTimer);
    if (!document.hidden && bridge.mode === "http") void poll();
  });
  window.addEventListener("pagehide", () => { clearTimeout(state.pollTimer); syncChannel?.close(); bridge.destroy(); });

  render();
  if (bridge.mode === "http") void poll();
})();
