import { mountBodyRig } from './body-rig.js';
export const FORMS = Object.freeze([
  { id: "auto", label: "自动", description: "跟随当前档位自动切换形态" },
  { id: "sleepy", label: "呆萌", description: "白眼呆萌态，缓慢呼吸与轻轻摇晃" },
  { id: "awake", label: "清醒", description: "紫瞳清醒态，专注观察并跟随指针" },
  { id: "awakened", label: "觉醒", description: "悬浮赛博觉醒态，光环与眼部能量强化" }
]);

export const DEMO_ACTIVITIES = Object.freeze([
  { id: "idle", label: "待机", badge: "待机中", caption: "准备好，再唤醒我。" },
  { id: "running", label: "工作", badge: "工作中", caption: "正在专注处理任务，给我一点点时间。" },
  { id: "needs_input", label: "确认", badge: "等你确认", caption: "这里需要你点一下头哦。" },
  { id: "completed", label: "完成", badge: "已完成", caption: "做好啦，快来看看成果！" },
  { id: "failed", label: "出错", badge: "遇到问题", caption: "唔…遇到了一点状况，我们一起看看。" }
]);

export const PREVIEW_LEVELS = Object.freeze([
  { value: "sleepy", label: "轻度", form: "sleepy", description: "外观演示：还没睡醒的小龙，缓慢摇晃。" },
  { value: "drowsy", label: "较低", form: "sleepy", description: "外观演示：正在慢慢醒过来的呆萌小龙。" },
  { value: "awake", label: "中等", form: "awake", description: "外观演示：清醒专注，准备接住你的想法。" },
  { value: "max", label: "Max", form: "awakened", description: "外观演示：双眼明显亮起，进入 Max 专注状态。" },
  { value: "ultra", label: "Ultra", form: "awakened", description: "外观演示：光核爆发与横向光芒，赛博大脑完全唤醒。" }
]);

export const PAT_LINES = Object.freeze({
  sleepy: [
    "唔姆…再让我眯五秒钟嘛…",
    "摸头的话…口水会流得更开心哦。",
    "轻轻摸就好，我在蓄力醒过来呢。"
  ],
  awake: [
    "收到摸头！思路更清晰了。",
    "头上的龙角有点敏感，不过你摸没关系。",
    "嗯嗯，随时可以陪你一起写代码。"
  ],
  awakened: [
    "赛博龙角接收到能量充能！",
    "检测到摸头指令，专注度维持最高档。",
    "哼哼，就算在发光也可以摸头哦。"
  ]
});

export const EYE_CALIBRATION = Object.freeze({
  leftX: 42.37,
  rightX: 56.81,
  y: 39.89,
  width: 5.5,
  height: 5.0
});

const VALID_FORMS = new Set(["auto", "sleepy", "awake", "awakened"]);
const VALID_DEMO_ACTIVITIES = new Set(["idle", "running", "needs_input", "completed", "failed"]);
const VALID_LIVE_ACTIVITIES = new Set(["idle", "running", "needs_input", "completed", "failed", "interrupted", "unknown"]);

function clamp(value, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

export function normalizeDemoState(input, previous) {
  const base = previous && typeof previous === "object" ? previous : {
    active: false,
    form: "auto",
    effortIndex: 2,
    activity: "idle",
    patCount: 0
  };
  return {
    active: typeof input?.active === "boolean" ? input.active : Boolean(base.active),
    form: VALID_FORMS.has(input?.form) ? input.form : (VALID_FORMS.has(base.form) ? base.form : "auto"),
    effortIndex: Number.isInteger(input?.effortIndex)
      ? clamp(input.effortIndex, 0, PREVIEW_LEVELS.length - 1)
      : clamp(base.effortIndex ?? 2, 0, PREVIEW_LEVELS.length - 1),
    activity: VALID_DEMO_ACTIVITIES.has(input?.activity)
      ? input.activity
      : (VALID_DEMO_ACTIVITIES.has(base.activity) ? base.activity : "idle"),
    patCount: Number.isInteger(input?.patCount) && input.patCount >= 0
      ? input.patCount
      : (Number.isInteger(base.patCount) ? base.patCount : 0)
  };
}

export function resolveEyeGlow({ selectedValue, progress, form }) {
  const normalizedValue = typeof selectedValue === "string" ? selectedValue.toLowerCase() : "";
  const p = clamp(progress, 0, 1);
  const namedEyeLevel = normalizedValue === "ultra"
    ? "ultra"
    : normalizedValue === "max"
      ? "max"
      : null;

  if (form === "sleepy" && !namedEyeLevel) {
    return { eyeLevel: "off", eyeIntensity: 0 };
  }

  if (namedEyeLevel === "ultra") {
    return { eyeLevel: "ultra", eyeIntensity: 1 };
  }
  if (namedEyeLevel === "max") {
    return { eyeLevel: "max", eyeIntensity: 0.85 };
  }

  const numericIntensity = p < 0.6 ? 0 : Math.pow((p - 0.6) / 0.4, 1.5);
  if (numericIntensity > 0) {
    return { eyeLevel: "max", eyeIntensity: Number(numericIntensity.toFixed(3)) };
  }
  return { eyeLevel: "off", eyeIntensity: 0 };
}

export function resolveDragonVisual({
  preview = false,
  demoForm = "auto",
  demoActivity = "idle",
  liveActivity = "idle",
  selectedValue = "",
  progress = 0,
  connected = false
} = {}) {
  const p = clamp(progress, 0, 1);
  const normalizedValue = typeof selectedValue === "string" ? selectedValue.toLowerCase() : "";
  const activity = preview
    ? (VALID_DEMO_ACTIVITIES.has(demoActivity) ? demoActivity : "idle")
    : (VALID_LIVE_ACTIVITIES.has(liveActivity) ? liveActivity : "idle");

  let autoForm;
  if (!preview && !connected) {
    autoForm = "sleepy";
  } else if (normalizedValue === "ultra" || normalizedValue === "max" || p >= 0.72) {
    autoForm = "awakened";
  } else if (p < 0.35 && normalizedValue !== "medium" && normalizedValue !== "awake") {
    autoForm = "sleepy";
  } else {
    autoForm = "awake";
  }

  const form = preview && demoForm !== "auto" && VALID_FORMS.has(demoForm)
    ? demoForm
    : autoForm;

  const { eyeLevel, eyeIntensity } = resolveEyeGlow({
    selectedValue: normalizedValue,
    progress: p,
    form
  });

  const face = form === "sleepy" && eyeIntensity === 0 ? "idle" : "awake";
  const stageEnergy = form === "awakened"
    ? Math.max(p, eyeLevel === "ultra" ? 1 : 0.78)
    : form === "awake"
      ? Math.max(0.32, p)
      : Math.min(0.28, p);

  return {
    mode: preview ? "demo" : "live",
    form,
    face,
    activity,
    motionProfile: resolveMotionProfile(form, activity),
    eyeLevel,
    eyeIntensity,
    stageEnergy: Number(stageEnergy.toFixed(3))
  };
}

export function resolveMotionProfile(form, activity) {
  const safeForm = form === "sleepy" || form === "awakened" ? form : "awake";
  const safeAct = VALID_LIVE_ACTIVITIES.has(activity) ? activity : "idle";
  return `${safeForm}-${safeAct}`;
}

export function resolvePointerOffset({ clientX, clientY, rect, reducedMotion = false } = {}) {
  if (reducedMotion || !rect || !rect.width || !rect.height) {
    return { tiltDeg: 0, shiftX: 0, shiftY: 0, eyeShiftX: 0, eyeShiftY: 0 };
  }
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height * 0.42;
  const nx = clamp((clientX - cx) / Math.max(rect.width * 0.85, 160), -1, 1);
  const ny = clamp((clientY - cy) / Math.max(rect.height * 0.85, 160), -1, 1);
  return {
    tiltDeg: Number((nx * 3.8).toFixed(2)),
    shiftX: Number((nx * 4.5).toFixed(2)),
    shiftY: Number((ny * 3.2).toFixed(2)),
    eyeShiftX: Number((nx * 0.42).toFixed(2)),
    eyeShiftY: Number((ny * 0.32).toFixed(2))
  };
}

export function nextPatMessage(form, count) {
  const key = Object.prototype.hasOwnProperty.call(PAT_LINES, form) ? form : "awake";
  const list = PAT_LINES[key];
  const index = Math.abs(Number(count) || 0) % list.length;
  return list[index];
}

// Each shot holds long enough for an independently polling desktop client.
export const SHOW = Object.freeze([
  { effortIndex: 0, activity: "idle" },
  { effortIndex: 2, activity: "idle" },
  { effortIndex: 3, activity: "running" },
  { effortIndex: 4, activity: "needs_input" },
  { effortIndex: 4, activity: "needs_input", pat: true },
  { effortIndex: 2, activity: "completed" },
  { effortIndex: 2, activity: "failed" }
]);
export const SHOT_MS = 2750;

export function showFrame(index, previous) {
  const shot = SHOW[index];
  return normalizeDemoState({ ...shot, form: "auto", active: true,
    patCount: previous.patCount + (shot.pat ? 1 : 0) }, previous);
}

export function mountPerformance(stage, button, bridge, current, apply) {
  mountBodyRig(stage).catch(error => console.error('Body rig:', error));
  let timer, blinkTimer, blinking = false, localStep = -1;
  function indicate(step) {
    const playing = Number.isInteger(step) && step >= 0;
    button.setAttribute("aria-pressed", String(playing));
    button.textContent = playing ? "停止连播 · " + (step + 1) + "/7" : "自动演示连播";
  }
  function advance() {
    if (++localStep >= SHOW.length) { localStep = -1; indicate(-1); return; }
    apply(showFrame(localStep, current()));
    indicate(localStep);
    timer = setTimeout(advance, SHOT_MS);
  }
  button.addEventListener("click", async () => {
    const playing = button.getAttribute("aria-pressed") === "true";
    if (bridge.mode === "http") {
      button.disabled = true;
      try {
        const result = await bridge.setDemo({ playback: playing ? "stop" : "start" });
        if (result) { apply(result); indicate(result.showStep); }
      } finally { button.disabled = false; }
    } else {
      clearTimeout(timer);
      localStep = -1;
      if (playing) indicate(-1); else advance();
    }
  });
  function blink(second = false) {
    if (!document.hidden && stage.dataset.form !== "sleepy") {
      blinking = true;
      stage.classList.add("blinking");
    }
    blinkTimer = setTimeout(() => {
      if (blinking) stage.classList.remove("blinking");
      blinking = false;
      const doubleBlink = !second && Math.random() < 0.17;
      blinkTimer = setTimeout(() => blink(doubleBlink), doubleBlink ? 155 : 2300 + Math.random() * 4700);
    }, 125);
  }
  blinkTimer = setTimeout(blink, 2000 + Math.random() * 2500);
  window.addEventListener("pagehide", () => { clearTimeout(timer); clearTimeout(blinkTimer); });
  return indicate;
}

if (typeof globalThis !== "undefined") {
  globalThis.DragonState = Object.freeze({
    mountPerformance,
    FORMS,
    DEMO_ACTIVITIES,
    PREVIEW_LEVELS,
    PAT_LINES,
    EYE_CALIBRATION,
    normalizeDemoState,
    resolveEyeGlow,
    resolveMotionProfile,
    resolveDragonVisual,
    resolvePointerOffset,
    nextPatMessage
  });
}
