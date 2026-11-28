import test from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { once } from 'node:events';
import http from 'node:http';
import { startHttp, startStdio, TOOLS, PANEL_URI, createDispatcher } from '../server.mjs';

function serviceFixture() {
  const calls = [];
  let connection = 'disconnected';
  return {
    calls,
    snapshot: () => ({ connection, status: 'idle', threadId: null, messages: [], approvals: [] }),
    initialize: async () => { calls.push('initialize'); connection = 'connected'; },
    models: async () => { calls.push('models'); return [{ model: 'fixture-model', supportedReasoningEfforts: [{ reasoningEffort: 'high' }] }]; },
    start: async args => { calls.push({ start: args }); },
    interrupt: async () => { calls.push('interrupt'); },
    approve: async args => { calls.push({ approve: args }); },
    close: async () => { calls.push('close'); },
  };
}

test('opening and status are side-effect-free and expose the MCP UI resource', async () => {
  const service = serviceFixture();
  const dispatch = createDispatcher(service);
  assert.equal((await dispatch('dragon_open')).connection, 'disconnected');
  assert.equal((await dispatch('dragon_status')).status, 'idle');
  assert.deepEqual(service.calls, []);
  const open = TOOLS.find(t => t.name === 'dragon_open');
  assert.equal(open._meta.ui.resourceUri, PANEL_URI);
  assert.ok(open._meta['openai/ui'].entrypoints.some(e => e.type === 'thread'));
  assert.deepEqual(TOOLS.find(t => t.name === 'dragon_start')._meta.ui.visibility, ['app']);
  assert.equal(TOOLS.find(t => t.name === 'dragon_start').annotations.readOnlyHint, false);
});

test('stdio MCP negotiates lifecycle and tool calls without mixing stdout logs', async () => {
  const input = new PassThrough(); const output = new PassThrough();
  const service = serviceFixture();
  const transport = startStdio({ service, input, output, loadPanel: async () => '<html>fixture</html>' });
  let pending = ''; const replies = [];
  output.on('data', chunk => { pending += chunk; while (pending.includes('\n')) { const end = pending.indexOf('\n'); replies.push(JSON.parse(pending.slice(0, end))); pending = pending.slice(end + 1); output.emit('reply'); } });
  async function request(id, method, params) {
    input.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    for (;;) { const found = replies.find(r => r.id === id); if (found) return found; await once(output, 'reply'); }
  }
  assert.equal((await request(1, 'tools/list')).error.code, -32002);
  const init = await request(2, 'initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  assert.equal(init.result.protocolVersion, '2025-11-25');
  assert.equal((await request(3, 'tools/list')).result.tools.length, 7);
  const opened = await request(4, 'tools/call', { name: 'dragon_open', arguments: {} });
  assert.equal(opened.result.structuredContent.connection, 'disconnected');
  assert.deepEqual(service.calls, []);
  const ui = await request(5, 'resources/read', { uri: PANEL_URI });
  assert.equal(ui.result.contents[0].mimeType, 'text/html;profile=mcp-app');
  assert.equal((await request(6, 'resources/read', { uri: 'file:///etc/passwd' })).error.code, -32602);
  assert.equal((await request(7, 'tools/call', { name: 'run_shell' })).error.code, -32602);
  await request(8, 'tools/call', { name: 'dragon_connect', arguments: {} });
  assert.deepEqual(service.calls, ['initialize']);
  await transport.close();
});

test('HTTP listener requires a capability token and rejects hostile origin / host', async (t) => {
  const service = serviceFixture();
  const token = 'a'.repeat(64);
  const transport = await startHttp({ service, token, loadPanel: async () => '<meta name="dragon-http-token" content="__DRAGON_HTTP_TOKEN__">' });
  t.after(() => transport.close());
  const home = await fetch(transport.url);
  assert.equal(home.status, 200);
  assert.ok((await home.text()).includes(token));
  assert.equal(home.headers.get('x-frame-options'), 'DENY');
  assert.equal((await fetch(transport.url + 'api/status')).status, 403);
  const headers = { 'X-Dragon-Token': token, 'Content-Type': 'application/json' };
  const status = await fetch(transport.url + 'api/status', { headers });
  assert.equal(status.status, 200);
  assert.equal((await status.json()).connection, 'disconnected');
  const hostile = await fetch(transport.url + 'api/action', { method: 'POST', headers: { ...headers, Origin: 'https://untrusted.example' }, body: JSON.stringify({ action: 'start', args: {} }) });
  assert.equal(hostile.status, 403);
  assert.deepEqual(service.calls, []);
  const rebindingStatus = await new Promise((resolve, reject) => {
    const req = http.get(transport.url + 'api/status', { headers: { ...headers, Host: 'untrusted.example' } }, res => { res.resume(); resolve(res.statusCode); });
    req.once('error', reject);
  });
  assert.equal(rebindingStatus, 421);
  assert.deepEqual(service.calls, []);
  const connected = await fetch(transport.url + 'api/action', { method: 'POST', headers, body: JSON.stringify({ action: 'connect' }) });
  assert.equal(connected.status, 200);
  assert.equal((await connected.json()).result.connection, 'connected');
  assert.deepEqual(service.calls, ['initialize']);
  assert.equal((await fetch(transport.url + 'api/action', { method: 'POST', headers, body: '{bad' })).status, 400);
  assert.equal((await fetch(transport.url + 'api/action', { method: 'POST', headers, body: JSON.stringify({ action: 'shell', args: { command: 'bad' } }) })).status, 400);
});

test('HTTP listener rejects non-loopback host unless explicit isolated preview mode is enabled', async () => {
  const service = serviceFixture();
  await assert.rejects(
    () => startHttp({ service, host: '0.0.0.0', loadPanel: async () => '<html></html>', loadPet: async () => '<html></html>' }),
    /普通启动仅允许监听本机回环地址/,
  );
  await assert.rejects(
    () => startHttp({ service, host: '0.0.0.0', allowNetworkPreview: true, demoOnly: false, loadPanel: async () => '<html></html>', loadPet: async () => '<html></html>' }),
    /必须启用演示隔离/,
  );
});

test('HTTP listener on 0.0.0.0 with --allow-network-preview --demo isolates Codex backend while enforcing token and origin checks', async (t) => {
  const service = serviceFixture();
  const token = 'b'.repeat(64);
  const transport = await startHttp({
    service,
    host: '0.0.0.0',
    token,
    initialDemo: true,
    demoOnly: true,
    allowNetworkPreview: true,
    loadPanel: async () => '<meta name="dragon-http-token" content="__DRAGON_HTTP_TOKEN__">',
    loadPet: async () => '<meta name="dragon-http-token" content="__DRAGON_HTTP_TOKEN__">',
  });
  t.after(() => transport.close());
  const home = await fetch(transport.url);
  assert.equal(home.status, 200);
  assert.equal(home.headers.get('x-frame-options'), null);
  assert.ok(!String(home.headers.get('content-security-policy') || '').includes('frame-ancestors'));
  assert.equal((await fetch(transport.url + 'api/status')).status, 403);
  const headers = { 'X-Dragon-Token': token, 'Content-Type': 'application/json' };
  const statusRes = await fetch(transport.url + 'api/status', { headers });
  assert.equal(statusRes.status, 200);
  const statusJson = await statusRes.json();
  assert.equal(statusJson.demoOnly, true);
  assert.equal(statusJson.connection, 'disconnected');

  const blockedAction = await fetch(transport.url + 'api/action', {
    method: 'POST',
    headers: { ...headers, 'X-Forwarded-Host': 'preview.example.run.app', Origin: 'https://preview.example.run.app' },
    body: JSON.stringify({ action: 'connect' }),
  });
  assert.equal(blockedAction.status, 403);
  assert.deepEqual(service.calls, [], 'isolated preview must never invoke Codex service actions');

  const hostile = await fetch(transport.url + 'api/demo', {
    method: 'POST',
    headers: { ...headers, Origin: 'https://untrusted.example' },
    body: JSON.stringify({ form: 'awakened' }),
  });
  assert.equal(hostile.status, 403);
});

test('HTTP listener serves /pet companion view, monotonic demo revisions, and blocks /api/action in demo mode', async (t) => {
  const service = serviceFixture();
  const token = 'c'.repeat(64);
  const transport = await startHttp({
    service,
    token,
    initialDemo: true,
    loadPanel: async () => '<html>panel __DRAGON_HTTP_TOKEN__</html>',
    loadPet: async () => '<html>pet __DRAGON_HTTP_TOKEN__</html>',
  });
  t.after(() => transport.close());
  const petPage = await fetch(transport.petUrl);
  assert.equal(petPage.status, 200);
  const petBody = await petPage.text();
  assert.ok(petBody.includes('pet ' + token));
  assert.equal((await fetch(transport.url + 'api/demo')).status, 403);
  const headers = { 'X-Dragon-Token': token, 'Content-Type': 'application/json' };
  const initial = await (await fetch(transport.url + 'api/demo', { headers })).json();
  assert.equal(initial.active, true);
  assert.equal(initial.revision, 1);
  const updated = await fetch(transport.url + 'api/demo', {
    method: 'POST',
    headers,
    body: JSON.stringify({ active: false, form: 'awakened', effortIndex: 4, activity: 'completed', patCount: 2 }),
  });
  assert.equal(updated.status, 200);
  const payload = await updated.json();
  assert.equal(payload.active, true, 'demoOnly server keeps demo active isolated');
  assert.equal(payload.form, 'awakened');
  assert.equal(payload.effortIndex, 4);
  assert.equal(payload.activity, 'completed');
  assert.equal(payload.patCount, 2);
  assert.equal(payload.revision, 2);
  const blocked = await fetch(transport.url + 'api/action', {
    method: 'POST',
    headers,
    body: JSON.stringify({ action: 'connect' }),
  });
  assert.equal(blocked.status, 403);
  assert.deepEqual(service.calls, [], 'demo mode must never invoke Codex service actions');
});

test('HTTP listener returns 503 repair guidance when dist/pet.html is missing instead of falling back to panel', async (t) => {
  const service = serviceFixture();
  const token = 'd'.repeat(64);
  const transport = await startHttp({
    service,
    token,
    loadPanel: async () => '<html>PANEL_ONLY __DRAGON_HTTP_TOKEN__</html>',
    loadPet: async () => {
      const err = new Error('缺少已构建的陪伴小窗。请在插件目录运行 node scripts/build-ui.mjs。');
      err.code = 'ENOENT';
      throw err;
    },
  });
  t.after(() => transport.close());
  const petPage = await fetch(transport.petUrl);
  assert.equal(petPage.status, 503);
  const body = await petPage.text();
  assert.ok(body.includes('dist/pet.html'));
  assert.ok(body.includes('build-ui.mjs'));
  assert.ok(!body.includes('PANEL_ONLY'));
});


