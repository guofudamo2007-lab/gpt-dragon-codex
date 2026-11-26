/** Optional browser QA. Install playwright locally or set DRAGON_PLAYWRIGHT_MODULE. */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startHttp, ROOT } from '../server.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.DRAGON_PLAYWRIGHT_MODULE || 'playwright');
const outputDir = process.env.DRAGON_QA_OUTPUT || path.join(ROOT, 'qa-output');
await mkdir(outputDir, { recursive: true });
const calls = [];
const models = [{ id: 'fixture-reasoning', model: 'fixture-reasoning', displayName: 'UI test fixture', isDefault: true, supportedReasoningEfforts: [{ reasoningEffort: 'low', description: 'low' }, { reasoningEffort: 'high', description: 'high' }, { reasoningEffort: 'ultra', description: 'ultra' }], defaultReasoningEffort: 'high' }, { id: 'fixture-default', model: 'fixture-default', displayName: 'No-effort fixture', supportedReasoningEfforts: [], defaultReasoningEffort: null }];
const state = { connection: 'disconnected', error: null, models: [], auth: { status: 'authenticated' }, status: 'idle', threadId: null, turnId: null, model: null, effort: null, cwd: null, messages: [], approvals: [], lastUpdated: new Date().toISOString() };
const snapshot = () => structuredClone(state);
const service = {
  snapshot,
  async initialize() { state.connection = 'connected'; state.models = models; return snapshot(); },
  async models() { return models; },
  async start(args) { calls.push(args); state.threadId = 'ui-test-thread'; state.turnId = 'ui-test-turn'; state.status = 'running'; state.model = args.model; state.effort = args.effort; state.cwd = args.cwd; state.messages = [{ role: 'user', text: args.prompt }, { role: 'assistant', text: '<script>window.injected = true</script>\nThis is a test fixture, not a model result.' }]; return snapshot(); },
  async interrupt() { state.status = 'interrupted'; state.approvals = []; return snapshot(); },
  async approve(args) { calls.push({ approval: args }); state.approvals = []; state.status = 'running'; return snapshot(); },
  async close() {},
};
const transport = await startHttp({ service });
const browser = await chromium.launch({ headless: true, ...(process.env.DRAGON_CHROMIUM ? { executablePath: process.env.DRAGON_CHROMIUM } : {}), args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 960 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', e => { if (e.type() === 'error') errors.push(e.text()); });
try {
  await page.goto(transport.url);
  await page.waitForFunction(() => document.querySelector('#connection-label').textContent !== '正在检查连接');
  assert.equal(calls.length, 0, 'opening must not start a task');
  assert.ok(await page.locator('#start-button').isDisabled());
  await page.locator('#preview-toggle').click();
  await page.locator('#effort-slider').fill('2');
  await page.waitForTimeout(450);
  assert.ok(await page.locator('#preview-badge').isVisible());
  await page.screenshot({ path: path.join(outputDir, 'desktop-preview.png'), fullPage: true });
  await page.locator('#effort-slider').fill('4');
  await page.waitForTimeout(450);
  await page.screenshot({ path: path.join(outputDir, 'desktop-ultra.png'), fullPage: true });
  await page.setViewportSize({ width: 360, height: 900 });
  await page.waitForTimeout(150);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'mobile must not overflow horizontally');
  await page.screenshot({ path: path.join(outputDir, 'mobile-preview.png'), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 960 });
  await page.locator('#theme-button').click();
  await page.screenshot({ path: path.join(outputDir, 'dark-preview.png'), fullPage: true });
  await page.locator('#theme-button').click();
  await page.locator('#connect-button').click();
  await page.waitForFunction(() => document.querySelector('#model-select').options.length >= 2);
  await page.locator('#cwd-input').fill(process.cwd());
  await page.locator('#prompt-input').fill('UI protocol smoke test');
  await page.locator('#effort-slider').fill('0');
  await page.locator('#start-button').click();
  await page.waitForFunction(() => document.querySelector('#task-status').dataset.state === 'running');
  assert.equal(calls[0].effort, 'low');
  assert.equal(calls[0].model, 'fixture-reasoning');
  assert.equal(await page.evaluate(() => window.injected), undefined, 'output must remain text');
  await page.locator('#effort-slider').fill('2');
  assert.ok(await page.locator('#next-turn-label').isVisible());
  assert.equal(calls.length, 1, 'dragging while running must not submit or mutate a live turn');
  state.status = 'needs_input';
  state.approvals = [{ requestId: 'test-approval', kind: 'command', title: 'UI approval fixture', details: 'This is a simulated approval for UI testing.', choices: [{ value: 'accept', label: '仅允许这一次' }, { value: 'decline', label: '拒绝' }] }];
  await page.locator('#refresh-button').click();
  await page.getByRole('button', { name: '拒绝', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('#approvals').hidden);
  assert.deepEqual(calls[1], { approval: { requestId: 'test-approval', decision: 'decline' } });
  await page.locator('#stop-button').click();
  await page.waitForFunction(() => document.querySelector('#task-status').dataset.state === 'interrupted');
  assert.deepEqual(errors, [], 'no browser exceptions or blocked resources');
  console.log(JSON.stringify({ result: 'passed', taskSubmissions: 1, approvalForwarded: true, responsive: true, outputEscaped: true, screenshots: outputDir }));
} finally { await browser.close(); await transport.close(); }
