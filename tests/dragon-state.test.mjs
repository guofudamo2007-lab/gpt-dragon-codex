import test from 'node:test';
import assert from 'node:assert/strict';
import * as DragonState from '../ui/dragon-state.js';

test('resolveDragonVisual distinguishes sleepy, awake, and awakened forms automatically and manually', () => {
  const disconnected = DragonState.resolveDragonVisual({
    preview: false,
    connected: false,
    selectedValue: '',
    progress: 0,
  });
  assert.equal(disconnected.form, 'sleepy');
  assert.equal(disconnected.face, 'idle');
  assert.equal(disconnected.eyeLevel, 'off');

  const awakePreview = DragonState.resolveDragonVisual({
    preview: true,
    demoForm: 'auto',
    selectedValue: 'awake',
    progress: 0.5,
  });
  assert.equal(awakePreview.form, 'awake');
  assert.equal(awakePreview.face, 'awake');
  assert.equal(awakePreview.eyeLevel, 'off');

  const manualAwakened = DragonState.resolveDragonVisual({
    preview: true,
    demoForm: 'awakened',
    demoActivity: 'running',
    selectedValue: 'awake',
    progress: 0.5,
  });
  assert.equal(manualAwakened.form, 'awakened');
  assert.equal(manualAwakened.activity, 'running');
  assert.equal(manualAwakened.mode, 'demo');

  const manualSleepy = DragonState.resolveDragonVisual({
    preview: true,
    demoForm: 'sleepy',
    demoActivity: 'completed',
    selectedValue: 'awake',
    progress: 0.5,
  });
  assert.equal(manualSleepy.form, 'sleepy');
  assert.equal(manualSleepy.face, 'idle');
  assert.equal(manualSleepy.activity, 'completed');
});

test('Max and Ultra keep distinct glow levels and non-Ultra ceilings never impersonate Ultra', () => {
  const maxOnly = DragonState.resolveDragonVisual({
    preview: false,
    connected: true,
    selectedValue: 'max',
    progress: 0,
  });
  assert.equal(maxOnly.eyeLevel, 'max');
  assert.equal(maxOnly.eyeIntensity, 0.85);
  assert.equal(maxOnly.face, 'awake');

  const ultra = DragonState.resolveDragonVisual({
    preview: true,
    demoForm: 'auto',
    selectedValue: 'ultra',
    progress: 1,
  });
  assert.equal(ultra.eyeLevel, 'ultra');
  assert.equal(ultra.eyeIntensity, 1);
  assert.equal(ultra.form, 'awakened');

  const highCeiling = DragonState.resolveDragonVisual({
    preview: false,
    connected: true,
    selectedValue: 'high',
    progress: 1,
  });
  assert.equal(highCeiling.eyeLevel, 'max');
  assert.notEqual(highCeiling.eyeLevel, 'ultra');
});

test('live mode ignores demo activity and demo form overrides', () => {
  const live = DragonState.resolveDragonVisual({
    preview: false,
    connected: true,
    demoForm: 'sleepy',
    demoActivity: 'failed',
    liveActivity: 'needs_input',
    selectedValue: 'high',
    progress: 0.5,
  });
  assert.equal(live.mode, 'live');
  assert.equal(live.activity, 'needs_input');
  assert.equal(live.form, 'awake');
});

test('normalizeDemoState clamps and sanitizes arbitrary input', () => {
  const clean = DragonState.normalizeDemoState({
    active: true,
    form: 'invalid-form',
    effortIndex: 99,
    activity: 'rm-rf',
    patCount: -5,
  });
  assert.deepEqual(clean, {
    active: true,
    form: 'auto',
    effortIndex: 4,
    activity: 'idle',
    patCount: 0,
  });
});

test('resolvePointerOffset clamps angles and keeps eye parallax within socket bounds', () => {
  const rect = { left: 100, top: 100, width: 280, height: 280 };
  const farRight = DragonState.resolvePointerOffset({ clientX: 5000, clientY: -5000, rect });
  assert.ok(Math.abs(farRight.tiltDeg) <= 4);
  assert.ok(Math.abs(farRight.eyeShiftX) <= 0.5);
  assert.ok(Math.abs(farRight.eyeShiftY) <= 0.4);

  const reduced = DragonState.resolvePointerOffset({ clientX: 5000, clientY: 5000, rect, reducedMotion: true });
  assert.deepEqual(reduced, { tiltDeg: 0, shiftX: 0, shiftY: 0, eyeShiftX: 0, eyeShiftY: 0 });
});

test('nextPatMessage cycles deterministic friendly responses per form', () => {
  const first = DragonState.nextPatMessage('sleepy', 0);
  const second = DragonState.nextPatMessage('sleepy', 1);
  assert.ok(typeof first === 'string' && first.length > 0);
  assert.notEqual(first, second);
});

test('resolveMotionProfile distinguishes each form under the same activity', () => {
  const activities = ['idle', 'running', 'needs_input', 'completed', 'failed'];
  for (const act of activities) {
    const sleepy = DragonState.resolveDragonVisual({ preview: true, demoForm: 'sleepy', demoActivity: act, selectedValue: 'awake', progress: 0.5 });
    const awake = DragonState.resolveDragonVisual({ preview: true, demoForm: 'awake', demoActivity: act, selectedValue: 'awake', progress: 0.5 });
    const awakened = DragonState.resolveDragonVisual({ preview: true, demoForm: 'awakened', demoActivity: act, selectedValue: 'max', progress: 0.75 });
    assert.equal(sleepy.motionProfile, `sleepy-${act}`);
    assert.equal(awake.motionProfile, `awake-${act}`);
    assert.equal(awakened.motionProfile, `awakened-${act}`);
    assert.equal(new Set([sleepy.motionProfile, awake.motionProfile, awakened.motionProfile]).size, 3);
  }
});
