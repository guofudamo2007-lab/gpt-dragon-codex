import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DragonService, MAX_PROMPT_BYTES } from '../src/service.mjs';
import { AppServerClient } from '../src/app-server.mjs';

const fixture = fileURLToPath(new URL('./fixtures/fake-app-server.mjs', import.meta.url));

async function makeService(t, scenario = 'normal', options = {}) {
  const cwd = await mkdtemp(path.join(os.tmpdir(), 'dragon-service-test-'));
  const service = new DragonService({
    launch: { command: process.execPath, argsPrefix: [fixture] },
    env: { ...process.env, DRAGON_TEST_SCENARIO: scenario },
    requestTimeoutMs: 500, initializeTimeoutMs: 1_000, closeTimeoutMs: 50,
    ...options,
  });
  t.after(async () => { await service.close(); await rm(cwd, { recursive: true, force: true }); });
  return { service, cwd, input: { prompt: 'Fixture task only', cwd, model: 'fake-model-a', effort: 'high' } };
}

async function notify(service, method, params) {
  await service.client.request('test/notify', { method, params });
}

async function complete(service, status = 'completed', extra = {}) {
  const state = service.snapshot();
  await notify(service, 'turn/completed', {
    threadId: state.threadId, turn: { id: state.turnId, status, items: [], ...extra },
  });
}

async function approval(service, id, method = 'item/commandExecution/requestApproval', extra = {}) {
  const state = service.snapshot();
  await service.client.request('test/serverRequest', {
    id, method, params: { threadId: state.threadId, turnId: state.turnId, itemId: 'fixture-command', command: 'echo test', reason: 'Fixture request', ...extra },
  });
  return service.snapshot().approvals.at(-1);
}

test('connection only reads account and paginated models, and never leaks identity', async (t) => {
  const { service } = await makeService(t);
  assert.equal(service.snapshot().connection, 'disconnected');
  await Promise.all([service.initialize(), service.initialize()]);
  const state = service.snapshot();
  assert.equal(state.connection, 'connected');
  assert.equal(state.status, 'idle');
  assert.equal(state.threadId, null);
  assert.equal(state.auth.status, 'authenticated');
  assert.equal(state.models.length, 3);
  assert.deepEqual(state.models[0].supportedReasoningEfforts.map((value) => value.reasoningEffort), ['low', 'high']);
  assert.equal(JSON.stringify(state).includes('fixture-secret'), false);
  assert.equal(JSON.stringify(state).includes('fixture-private'), false);
  const calls = await service.client.request('test/calls');
  assert.equal(calls.filter((call) => call.method === 'model/list').length, 2);
  assert.equal(calls.some((call) => call.method === 'turn/start' || call.method === 'thread/start'), false);
  assert.equal(calls.find((call) => call.method === 'account/read').params.refreshToken, false);
});

test('a real task request binds effort and sandbox; continuation keeps the owned thread', async (t) => {
  const { service, input } = await makeService(t);
  const first = await service.start(input);
  assert.equal(first.status, 'running');
  assert.equal(first.effort, 'high');
  await complete(service);
  const second = await service.start({ ...input, prompt: 'Continue the fixture', effort: 'low' });
  assert.equal(second.threadId, first.threadId);
  assert.notEqual(second.turnId, first.turnId);
  assert.equal(second.effort, 'low');
  const calls = await service.client.request('test/calls');
  assert.equal(calls.filter((call) => call.method === 'thread/start').length, 1);
  assert.equal(calls.some((call) => call.method === 'thread/resume'), false);
  const tasks = calls.filter((call) => call.method === 'turn/start');
  assert.deepEqual(tasks.map((call) => call.params.effort), ['high', 'low']);
  for (const task of tasks) {
    assert.equal(task.params.approvalPolicy, 'on-request');
    assert.equal(task.params.approvalsReviewer, 'user');
    assert.equal(task.params.sandboxPolicy.type, 'workspaceWrite');
    assert.equal(task.params.sandboxPolicy.networkAccess, false);
    assert.deepEqual(task.params.sandboxPolicy.writableRoots, [input.cwd]);
  }
});

test('models without declared effort use their default without inventing a level', async (t) => {
  const { service, input } = await makeService(t);
  await assert.rejects(service.start({ ...input, model: 'fake-model-no-effort', effort: 'high' }), { code: 'INVALID_EFFORT' });
  const { effort, ...withoutEffort } = input;
  const state = await service.start({ ...withoutEffort, model: 'fake-model-no-effort' });
  assert.equal(state.effort, null);
  const task = (await service.client.request('test/calls')).find((call) => call.method === 'turn/start');
  assert.equal(Object.hasOwn(task.params, 'effort'), false);
});

test('events that precede the turn/start response preserve terminal state and final text', async (t) => {
  const { service, input } = await makeService(t, 'events-before-response');
  const state = await service.start(input);
  assert.equal(state.status, 'completed');
  assert.equal(state.messages.at(-1).text, '最终文本');
  await notify(service, 'turn/started', { threadId: state.threadId, turn: { id: state.turnId, status: 'inProgress', items: [] } });
  assert.equal(service.snapshot().status, 'completed');
});

test('assistant deltas stream, authoritative final text replaces them, and late deltas are ignored', async (t) => {
  const { service, input } = await makeService(t);
  const state = await service.start(input);
  const ids = { threadId: state.threadId, turnId: state.turnId, itemId: 'reply' };
  await notify(service, 'item/agentMessage/delta', { ...ids, delta: 'Hello ' });
  await notify(service, 'item/agentMessage/delta', { ...ids, delta: 'dragon' });
  assert.equal(service.snapshot().messages.at(-1).text, 'Hello dragon');
  await notify(service, 'item/completed', { ...ids, item: { id: 'reply', type: 'agentMessage', text: 'Final authoritative answer' } });
  await notify(service, 'item/agentMessage/delta', { ...ids, delta: ' stale data' });
  assert.equal(service.snapshot().messages.at(-1).text, 'Final authoritative answer');
  await complete(service);
  assert.equal(service.snapshot().status, 'completed');
});

test('foreign threads and stale turn notifications cannot change the active task', async (t) => {
  const { service, input } = await makeService(t);
  const first = await service.start(input);
  await complete(service);
  const current = await service.start(input);
  await notify(service, 'item/agentMessage/delta', { threadId: 'native-client-thread', turnId: current.turnId, itemId: 'evil', delta: 'must not appear' });
  await notify(service, 'turn/completed', { threadId: current.threadId, turn: { id: first.turnId, status: 'failed', error: { message: 'stale error' } } });
  assert.equal(service.snapshot().status, 'running');
  assert.equal(JSON.stringify(service.snapshot()).includes('must not appear'), false);
  assert.equal(service.snapshot().error, null);
});

test('command approvals require explicit single-use decisions and cannot widen scope', async (t) => {
  const { service, input } = await makeService(t);
  await service.start(input);
  const request = await approval(service, 900);
  assert.equal(service.snapshot().status, 'needs_input');
  assert.equal(request.kind, 'command');
  assert.deepEqual(await service.client.request('test/replies'), []);
  await assert.rejects(service.approve({ requestId: request.requestId, decision: 'acceptForSession' }), { code: 'INVALID_APPROVAL' });
  assert.equal(service.snapshot().approvals.length, 1);
  await service.approve({ requestId: request.requestId, decision: 'accept' });
  assert.deepEqual(await service.client.request('test/replies'), [{ id: 900, result: { decision: 'accept' } }]);
  await assert.rejects(service.approve({ requestId: request.requestId, decision: 'accept' }), { code: 'STALE_APPROVAL' });
  assert.equal(service.snapshot().status, 'running');
});

test('temporary permission grants contain only the requested scope and expire after the turn', async (t) => {
  const { service, input } = await makeService(t);
  await service.start(input);
  const permissions = { network: { enabled: true }, fileSystem: { read: [input.cwd] } };
  const request = await approval(service, 'perm-1', 'item/permissions/requestApproval', { permissions, cwd: input.cwd });
  await service.approve({ requestId: request.requestId, decision: 'accept' });
  assert.deepEqual(await service.client.request('test/replies'), [{ id: 'perm-1', result: { permissions, scope: 'turn' } }]);
});

test('file approval includes the proposed diff; oversized requests cannot be accepted unseen', async (t) => {
  const { service, input } = await makeService(t);
  const state = await service.start(input);
  await notify(service, 'item/started', {
    threadId: state.threadId, turnId: state.turnId,
    item: { id: 'file-one', type: 'fileChange', changes: [{ path: path.join(input.cwd, 'answer.txt'), kind: { type: 'add' }, diff: '+a visible change' }] },
  });
  const request = await approval(service, 'file-approval', 'item/fileChange/requestApproval', { itemId: 'file-one' });
  assert.match(request.details, /a visible change/u);
  await service.approve({ requestId: request.requestId, decision: 'decline' });
  const huge = await approval(service, 'huge-command', 'item/commandExecution/requestApproval', { command: 'x'.repeat(30_000) });
  assert.equal(huge.choices.some((choice) => choice.value === 'accept'), false);
  await assert.rejects(service.approve({ requestId: huge.requestId, decision: 'accept' }), { code: 'INVALID_APPROVAL' });
});

test('approvals are isolated to the active owned thread and expire with the task', async (t) => {
  const { service, input } = await makeService(t);
  await service.start(input);
  await approval(service, 'foreign', 'item/commandExecution/requestApproval', { threadId: 'another-client' });
  assert.equal(service.snapshot().approvals.length, 0);
  const replies = await service.client.request('test/replies');
  assert.equal(replies[0].id, 'foreign');
  assert.equal(replies[0].error.code, -32602);
  const request = await approval(service, 'local');
  await complete(service);
  await assert.rejects(service.approve({ requestId: request.requestId, decision: 'accept' }), { code: 'STALE_APPROVAL' });
});

test('resolved approval notifications are scoped and do not approve anything', async (t) => {
  const { service, input } = await makeService(t);
  await service.start(input);
  const request = await approval(service, 'pending');
  await notify(service, 'serverRequest/resolved', { threadId: 'other-thread', requestId: 'pending' });
  assert.equal(service.snapshot().approvals.length, 1);
  await notify(service, 'serverRequest/resolved', { threadId: service.snapshot().threadId, requestId: 'pending' });
  assert.equal(service.snapshot().approvals.length, 0);
  await assert.rejects(service.approve({ requestId: request.requestId, decision: 'accept' }), { code: 'STALE_APPROVAL' });
  assert.deepEqual(await service.client.request('test/replies'), []);
});

test('cancel explicitly interrupts and only a terminal event marks the task interrupted', async (t) => {
  const { service, input } = await makeService(t);
  await service.start(input);
  const request = await approval(service, 'cancel-me');
  await service.approve({ requestId: request.requestId, decision: 'cancel' });
  // A subsequent RPC proves all preceding fixture notifications were consumed.
  await service.client.request('test/echo', {});
  assert.equal(service.snapshot().status, 'interrupted');
  assert.equal(service.snapshot().approvals.length, 0);
  const calls = await service.client.request('test/calls');
  assert.equal(calls.filter((call) => call.method === 'turn/interrupt').length, 1);
});

test('retry and individual tool failures do not falsely complete the overall task', async (t) => {
  const { service, input } = await makeService(t);
  const state = await service.start(input);
  await notify(service, 'error', { threadId: state.threadId, turnId: state.turnId, willRetry: true, error: { message: 'Temporary fixture error' } });
  assert.equal(service.snapshot().status, 'running');
  await notify(service, 'item/completed', { threadId: state.threadId, turnId: state.turnId, item: { id: 'command', type: 'commandExecution', status: 'failed', exitCode: 1 } });
  assert.equal(service.snapshot().status, 'running');
  await complete(service, 'failed', { error: { message: 'Final failure' } });
  assert.equal(service.snapshot().status, 'failed');
  assert.equal(service.snapshot().error, 'Final failure');
});

test('bad input and unsupported capabilities never send a model task', async (t) => {
  const { service, input, cwd } = await makeService(t);
  await assert.rejects(service.start({ ...input, prompt: '' }), { code: 'INVALID_PROMPT' });
  await assert.rejects(service.start({ ...input, prompt: 'x'.repeat(MAX_PROMPT_BYTES + 1) }), { code: 'INVALID_PROMPT' });
  await assert.rejects(service.start({ ...input, cwd: '.' }), { code: 'INVALID_CWD' });
  const filename = path.join(cwd, 'not-a-directory');
  await writeFile(filename, 'fixture');
  await assert.rejects(service.start({ ...input, cwd: filename }), { code: 'INVALID_CWD' });
  assert.equal(service.snapshot().connection, 'disconnected');
  await assert.rejects(service.start({ ...input, model: 'invented-model' }), { code: 'INVALID_MODEL' });
  await assert.rejects(service.start({ ...input, effort: 'ultra' }), { code: 'INVALID_EFFORT' });
  const calls = await service.client.request('test/calls');
  assert.equal(calls.some((call) => call.method === 'thread/start' || call.method === 'turn/start'), false);
});

test('unauthenticated clients can inspect models but cannot start a task', async (t) => {
  const { service, input } = await makeService(t, 'no-auth');
  await service.initialize();
  assert.equal(service.snapshot().auth.status, 'required');
  await assert.rejects(service.start(input), { code: 'AUTH_REQUIRED' });
  const calls = await service.client.request('test/calls');
  assert.equal(calls.some((call) => call.method === 'turn/start'), false);
});

test('explicit reconnect after a login requirement re-reads account state', async (t) => {
  const { service } = await makeService(t, 'no-auth');
  await service.initialize();
  assert.equal(service.snapshot().auth.status, 'required');
  const original = service.client;
  // Simulate a user completing login in another terminal between connections.
  service.clientFactory = () => new AppServerClient({
    launch: { command: process.execPath, argsPrefix: [fixture] },
    env: { ...process.env, DRAGON_TEST_SCENARIO: 'normal' },
    requestTimeoutMs: 500, initializeTimeoutMs: 1_000, closeTimeoutMs: 50,
  });
  await service.initialize();
  assert.notEqual(service.client, original);
  assert.equal(service.snapshot().auth.status, 'authenticated');
  assert.equal(service.snapshot().threadId, null);
  const calls = await service.client.request('test/calls');
  assert.equal(calls.some((call) => call.method === 'turn/start'), false);
});

test('a server returning a broader sandbox is rejected before any model turn', async (t) => {
  const { service, input } = await makeService(t, 'unsafe-sandbox');
  await assert.rejects(service.start(input), { code: 'UNEXPECTED_SANDBOX' });
  const calls = await service.client.request('test/calls');
  assert.equal(calls.some((call) => call.method === 'turn/start'), false);
});

test('overlapping submits cannot create two model turns', async (t) => {
  const { service, input } = await makeService(t);
  const first = service.start(input);
  await assert.rejects(service.start(input), { code: 'TASK_BUSY' });
  await first;
  await assert.rejects(service.start(input), { code: 'TASK_BUSY' });
  const calls = await service.client.request('test/calls');
  assert.equal(calls.filter((call) => call.method === 'turn/start').length, 1);
});

test('a timed-out start is not retried and leaves an explicit uncertain state', async (t) => {
  const { service, input } = await makeService(t, 'start-timeout', { requestTimeoutMs: 80 });
  await assert.rejects(service.start(input), { code: 'RPC_TIMEOUT' });
  const state = service.snapshot();
  assert.equal(state.status, 'failed');
  assert.equal(state.connection, 'error');
  assert.match(state.error, /不确定/u);
  assert.equal(service.client.pending.size, 0);
});

test('repeated model pagination cursors are bounded and surfaced', async (t) => {
  const { service } = await makeService(t, 'cursor-loop');
  await assert.rejects(service.initialize(), { code: 'INVALID_MODEL_LIST' });
  assert.equal(service.snapshot().connection, 'error');
});

test('disconnect fails an active task and clears actionable approvals', async (t) => {
  const { service, input } = await makeService(t);
  await service.start(input);
  await approval(service, 'pending-on-exit');
  await assert.rejects(service.client.request('test/exit'), { code: 'PROCESS_EXIT' });
  const state = service.snapshot();
  assert.equal(state.connection, 'error');
  assert.equal(state.status, 'failed');
  assert.equal(state.approvals.length, 0);
});

test('snapshots cannot mutate the service model catalog or task messages', async (t) => {
  const { service, input } = await makeService(t);
  await service.start(input);
  const snapshot = service.snapshot();
  snapshot.models[0].supportedReasoningEfforts.push({ reasoningEffort: 'invented' });
  snapshot.messages[0].text = 'tampered';
  assert.equal(service.snapshot().models[0].supportedReasoningEfforts.some((value) => value.reasoningEffort === 'invented'), false);
  assert.equal(service.snapshot().messages[0].text, input.prompt);
});
