import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { AppServerClient, resolveCodexCommand } from '../src/app-server.mjs';

const fixture = fileURLToPath(new URL('./fixtures/fake-app-server.mjs', import.meta.url));
function makeClient(t, extra = {}) {
  const client = new AppServerClient({
    launch: { command: process.execPath, argsPrefix: [fixture] },
    requestTimeoutMs: 500, initializeTimeoutMs: 1_000, closeTimeoutMs: 50,
    ...extra,
  });
  t.after(() => client.close());
  return client;
}

test('completes initialize/initialized exactly once before ordinary calls', async (t) => {
  const client = makeClient(t);
  await Promise.all([client.start(), client.start()]);
  assert.equal(client.state, 'connected');
  assert.deepEqual(await client.request('test/echo', { hello: 'world' }), { hello: 'world' });
  const calls = await client.request('test/calls');
  assert.deepEqual(calls.slice(0, 3).map((call) => call.method), ['initialize', 'initialized', 'test/echo']);
  assert.equal(calls.filter((call) => call.method === 'initialize').length, 1);
  assert.equal(calls.some((call) => call.method === 'turn/start'), false);
});

test('decodes Unicode split across stream chunks', async (t) => {
  const client = makeClient(t);
  await client.start();
  const response = await client.request('test/splitUnicode');
  assert.equal(response.text, '龙娘已连接 🐉');
});

test('request timeout does not retry or let a late response corrupt the next call', async (t) => {
  const client = makeClient(t);
  await client.start();
  await assert.rejects(client.request('test/late', { delay: 60 }, { timeoutMs: 15 }), { code: 'RPC_TIMEOUT' });
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.deepEqual(await client.request('test/echo', { after: true }), { after: true });
  const calls = await client.request('test/calls');
  assert.equal(calls.filter((call) => call.method === 'test/late').length, 1);
});

test('incoming server requests are never answered automatically and accept only one response', async (t) => {
  const client = makeClient(t);
  await client.start();
  const incoming = once(client, 'request');
  await client.request('test/serverRequest', { id: 'approval-1', method: 'item/commandExecution/requestApproval', params: { command: 'fixture only' } });
  const [request] = await incoming;
  assert.equal(request.id, 'approval-1');
  assert.deepEqual(await client.request('test/replies'), []);
  await client.respond('approval-1', { decision: 'decline' });
  await assert.rejects(client.respond('approval-1', { decision: 'accept' }), { code: 'REQUEST_NOT_PENDING' });
  assert.deepEqual(await client.request('test/replies'), [{ id: 'approval-1', result: { decision: 'decline' } }]);
});

test('abrupt process death rejects pending requests and reports disconnect', async (t) => {
  const client = makeClient(t);
  await client.start();
  const disconnected = once(client, 'disconnect');
  const pending = client.request('test/hang').catch((error) => error);
  const killed = client.request('test/exit').catch((error) => error);
  const [error] = await disconnected;
  assert.equal(error.code, 'PROCESS_EXIT');
  assert.equal((await pending).code, 'PROCESS_EXIT');
  assert.equal((await killed).code, 'PROCESS_EXIT');
  assert.equal(client.pending.size, 0);
});

test('invalid protocol output fails closed rather than treating it as assistant text', async (t) => {
  const client = makeClient(t);
  await client.start();
  await assert.rejects(client.request('test/malformed'), { code: 'PROTOCOL_ERROR' });
  assert.equal(client.state, 'error');
});

test('RPC error codes are preserved and do not poison a healthy connection', async (t) => {
  const client = makeClient(t);
  await client.start();
  await assert.rejects(client.request('test/rpcError'), { code: -32099, message: 'Expected test error' });
  assert.deepEqual(await client.request('test/echo', { healthy: true }), { healthy: true });
});

test('startup database failures are actionable without exposing stderr paths', async (t) => {
  const client = makeClient(t, { env: { ...process.env, DRAGON_TEST_SCENARIO: 'sqlite-startup' } });
  await assert.rejects(client.start(), (error) => {
    assert.match(error.message, /SQLite/u);
    assert.equal(error.message.includes('fixture-user'), false);
    assert.equal(error.message.includes('secret-location'), false);
    return true;
  });
  assert.equal(client.diagnosticBuffer, '');
});

test('binary overrides are paths, never executable shell command strings', async () => {
  for (const binary of ['codex; echo injected', 'codex --dangerously-bypass-approvals-and-sandbox', 'codex\nwhoami', '../codex']) {
    await assert.rejects(resolveCodexCommand({ binary, env: { PATH: '' } }), { code: 'INVALID_CODEX_BINARY' });
  }
  const resolved = await resolveCodexCommand({ binary: fixture });
  assert.deepEqual(resolved, { command: process.execPath, argsPrefix: [fixture] });
});

test('Windows npm shims resolve to the actual JS entrypoint without cmd.exe', async () => {
  const shim = 'C:\\Users\\测试 用户\\AppData\\Roaming\\npm\\codex.cmd';
  const entry = 'C:\\Users\\测试 用户\\AppData\\Roaming\\npm\\node_modules\\@openai\\codex\\bin\\codex.js';
  const files = new Set([shim, entry]);
  const resolved = await resolveCodexCommand({
    binary: shim, platform: 'win32', fileExists: async (value) => files.has(value),
  });
  assert.deepEqual(resolved, { command: process.execPath, argsPrefix: [entry] });
  await assert.rejects(resolveCodexCommand({
    binary: shim, platform: 'win32', fileExists: async (value) => value === shim,
  }), { code: 'UNSUPPORTED_CODEX_SHIM' });
});

test('Windows native executables remain direct argv calls', async () => {
  const executable = 'C:\\Program Files\\OpenAI\\codex.exe';
  const resolved = await resolveCodexCommand({
    binary: executable, platform: 'win32', fileExists: async (value) => value === executable,
    checkAccess: async () => {},
  });
  assert.deepEqual(resolved, { command: executable, argsPrefix: [] });
});
