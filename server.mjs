#!/usr/bin/env node
/** Local MCP transport and optional loopback-only browser surface. */
import http from 'node:http';
import readline from 'node:readline';
import { readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import * as DragonState from './ui/dragon-state.js';
import { DragonService } from './src/service.mjs';

export const ROOT = path.dirname(fileURLToPath(import.meta.url));
export const PANEL_URI = 'ui://gpt-dragon-codex/panel.html';
export const VERSION = '0.6.3';
const emptyInput = { type: 'object', properties: {}, additionalProperties: false };
const appOnly = { ui: { visibility: ['app'] } };
const readOnly = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };

export const TOOLS = [
  {
    name: 'dragon_open', title: '打开龙娘推理控制面板',
    description: 'Open the GPT dragon control panel. Opening only shows current connection state and local appearance preview. It never starts a model task. This plugin controls its own Codex session, not the surrounding native chat.',
    inputSchema: emptyInput, annotations: readOnly,
    _meta: { ui: { resourceUri: PANEL_URI }, 'openai/ui': { entrypoints: [{ type: 'global' }, { type: 'thread' }] } },
  },
  { name: 'dragon_connect', title: '连接本地 Codex', description: 'Initialize the local Codex app-server connection and read available models. Does not submit an inference task.', inputSchema: emptyInput, annotations: { ...readOnly, readOnlyHint: false }, _meta: appOnly },
  { name: 'dragon_models', title: '读取实际模型和推理档位', description: 'Read the connected account model catalog and supported reasoning effort values.', inputSchema: emptyInput, annotations: readOnly, _meta: appOnly },
  { name: 'dragon_status', title: '读取插件会话状态', description: 'Read only this plugin process current session, pending approvals, and output. Does not connect or generate.', inputSchema: emptyInput, annotations: readOnly, _meta: appOnly },
  {
    name: 'dragon_start', title: '提交 Codex 任务',
    description: 'Submit the explicitly entered task to the plugin-owned Codex session with the chosen model, reasoning effort, and absolute project directory. It may modify project files under Codex workspace permissions. Never call merely to preview an expression.',
    inputSchema: { type: 'object', properties: { prompt: { type: 'string', minLength: 1, maxLength: 16000 }, cwd: { type: 'string', minLength: 1 }, model: { type: 'string', minLength: 1 }, effort: { type: 'string', minLength: 1 }, newThread: { type: 'boolean' } }, required: ['prompt', 'cwd', 'model'], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true }, _meta: appOnly,
  },
  { name: 'dragon_interrupt', title: '停止当前任务', description: 'Interrupt the active turn owned by this plugin. Does not cancel other Codex chats.', inputSchema: emptyInput, annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }, _meta: appOnly },
  { name: 'dragon_approve', title: '回复当前授权请求', description: 'Forward the user selected decision to one outstanding request from this plugin-owned turn. Does not auto-approve or change global permission settings.', inputSchema: { type: 'object', properties: { requestId: { type: 'string', minLength: 1 }, decision: { type: 'string', minLength: 1 } }, required: ['requestId', 'decision'], additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true }, _meta: appOnly },
];

export function createDispatcher(service) {
  return async (name, args = {}) => {
    if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('工具参数必须是对象。');
    switch (name.replace(/^dragon_/, '')) {
      case 'open': case 'status': return service.snapshot();
      case 'connect': await service.initialize(); return service.snapshot();
      case 'models': return { models: await service.models() };
      case 'start': await service.start(args); return service.snapshot();
      case 'interrupt': await service.interrupt(); return service.snapshot();
      case 'approve': await service.approve(args); return service.snapshot();
      default: throw new Error('未知的龙娘控制操作。');
    }
  };
}

const safeError = (error) => ({ error: error instanceof Error ? error.message : '操作失败。' });

export async function panelHtml(panelPath = path.join(ROOT, 'dist', 'panel.html')) {
  try { return await readFile(panelPath, 'utf8'); }
  catch (error) {
    if (error.code === 'ENOENT') throw new Error('缺少已构建的面板。请在插件目录运行 node scripts/build-ui.mjs。');
    throw error;
  }
}

export async function petHtml(petPath = path.join(ROOT, 'dist', 'pet.html')) {
  try { return await readFile(petPath, 'utf8'); }
  catch (error) {
    if (error.code === 'ENOENT') throw new Error('缺少已构建的陪伴小窗。请在插件目录运行 node scripts/build-ui.mjs。');
    throw error;
  }
}

export function startStdio({ service, input = process.stdin, output = process.stdout, loadPanel = panelHtml }) {
  const dispatch = createDispatcher(service);
  let initialized = false;
  let closed = false;
  const lines = readline.createInterface({ input, crlfDelay: Infinity });
  const send = (message) => { if (!closed) output.write(`${JSON.stringify(message)}\n`); };
  async function handle(message) {
    const hasId = Object.hasOwn(message, 'id');
    if (message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
      if (hasId) send({ jsonrpc: '2.0', id: message.id, error: { code: -32600, message: 'Invalid JSON-RPC request' } });
      return;
    }
    if (!hasId) return;
    const { id, method, params = {} } = message;
    try {
      let result;
      if (method === 'initialize') {
        if (initialized) throw Object.assign(new Error('Already initialized'), { rpcCode: -32600 });
        initialized = true;
        const supported = ['2025-11-25', '2025-06-18', '2024-11-05'];
        result = {
          protocolVersion: supported.includes(params.protocolVersion) ? params.protocolVersion : '2025-11-25',
          serverInfo: { name: 'gpt-dragon-codex', version: VERSION, title: 'GPT 龙娘 · 推理控制' },
          capabilities: { tools: { listChanged: false }, resources: { subscribe: false, listChanged: false } },
          instructions: 'Use dragon_open to show the control panel. Model tasks start only when the user submits them in the panel. The panel controls a separate plugin-owned Codex session; it does not alter the surrounding chat reasoning settings.',
        };
      } else if (method === 'ping') result = {};
      else {
        if (!initialized) throw Object.assign(new Error('Initialize first'), { rpcCode: -32002 });
        switch (method) {
          case 'tools/list': result = { tools: TOOLS }; break;
          case 'tools/call': {
            if (!TOOLS.some(t => t.name === params.name)) throw Object.assign(new Error('Unknown tool'), { rpcCode: -32602 });
            try {
              const data = await dispatch(params.name, params.arguments ?? {});
              result = { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
            } catch (error) {
              const data = safeError(error);
              result = { isError: true, content: [{ type: 'text', text: data.error }], structuredContent: data };
            }
            break;
          }
          case 'resources/list': result = { resources: [{ uri: PANEL_URI, name: 'dragon-panel', title: 'GPT 龙娘控制面板', description: 'Local reasoning control panel with generated dragon sprites.', mimeType: 'text/html;profile=mcp-app' }] }; break;
          case 'resources/templates/list': result = { resourceTemplates: [] }; break;
          case 'resources/read': {
            if (params.uri !== PANEL_URI) throw Object.assign(new Error('Unknown resource'), { rpcCode: -32602 });
            result = { contents: [{ uri: PANEL_URI, mimeType: 'text/html;profile=mcp-app', text: await loadPanel(), _meta: { ui: { prefersBorder: false, csp: { connectDomains: [], resourceDomains: [] } } } }] };
            break;
          }
          default: throw Object.assign(new Error('Method not found'), { rpcCode: -32601 });
        }
      }
      send({ jsonrpc: '2.0', id, result });
    } catch (error) { send({ jsonrpc: '2.0', id, error: { code: error.rpcCode ?? -32603, message: safeError(error).error } }); }
  }
  lines.on('line', line => {
    if (!line.trim()) return;
    if (Buffer.byteLength(line) > 100000) { send({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Request too large' } }); return; }
    let parsed;
    try { parsed = JSON.parse(line); } catch { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Invalid JSON' } }); return; }
    if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') { send({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } }); return; }
    void handle(parsed);
  });
  lines.on('close', () => { closed = true; void service.close(); });
  return { close: async () => { closed = true; lines.close(); await service.close(); } };
}

async function readJsonBody(req) {
  let bytes = 0;
  const chunks = [];
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > 100000) throw Object.assign(new Error('请求过大。'), { httpStatus: 413 });
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw Object.assign(new Error('JSON 格式无效。'), { httpStatus: 400 }); }
}

export function isLoopbackHost(host) {
  return host === '127.0.0.1' || host === '::1' || host === 'localhost';
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function missingPetHtml(detail) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>缺少陪伴小窗构建产物 · GPT 龙娘</title>
  <style>
    body { margin: 0; font: 14px/1.7 "Segoe UI", "Microsoft YaHei", sans-serif; background: #f7f6fb; color: #302d40; display: grid; place-items: center; min-height: 100vh; padding: 24px; }
    main { max-width: 540px; background: #fff; border: 1px solid #d9d1e9; border-radius: 18px; padding: 24px 26px; box-shadow: 0 12px 36px rgb(61 42 96 / 8%); }
    h1 { margin: 0 0 8px; font-size: 18px; color: #7556ae; }
    p { margin: 8px 0; }
    code, pre { font-family: Consolas, monospace; background: #f0eaf9; color: #523b84; border-radius: 8px; }
    code { padding: 2px 6px; }
    pre { padding: 10px 12px; overflow: auto; }
  </style>
</head>
<body>
  <main>
    <h1>陪伴小窗页面缺失（dist/pet.html 未就绪）</h1>
    <p>${escapeHtml(detail || '未能读取 dist/pet.html，因此无法加载陪伴小窗（不会静默退回控制台页面）。')}</p>
    <p>请在插件根目录执行以下任一命令重建产物，然后刷新本页：</p>
    <pre>npm run build
# 或
node scripts/build-ui.mjs</pre>
    <p>完成后可通过 <code>npm run verify:dist</code> 与 <code>npm run doctor</code> 确认产物完整性。</p>
  </main>
</body>
</html>`;
}

export async function startHttp({
  service,
  port = 0,
  host = '127.0.0.1',
  token = randomBytes(32).toString('hex'),
  loadPanel = panelHtml,
  loadPet = petHtml,
  initialDemo = false,
  demoOnly = initialDemo,
  allowNetworkPreview = false,
}) {
  const loopbackOnly = isLoopbackHost(host);
  if (!loopbackOnly) {
    if (!allowNetworkPreview) {
      throw new Error('普通启动仅允许监听本机回环地址（127.0.0.1 / localhost / ::1）。如确需容器或代理预览，请显式传入 --allow-network-preview --demo（仅开放演示界面，禁用真实 Codex 后台）。');
    }
    if (!demoOnly) {
      throw new Error('非回环预览模式必须启用演示隔离（--demo），禁止对外暴露真实 Codex 后台接口。');
    }
  }
  const dispatch = createDispatcher(service);
  const html = await loadPanel();
  let petPage = null;
  let petError = '';
  try { petPage = await loadPet(); }
  catch (error) { petError = error instanceof Error ? error.message : '缺少已构建的陪伴小窗。请运行 node scripts/build-ui.mjs。'; }
  let demoState = {
    ...DragonState.normalizeDemoState({ active: Boolean(initialDemo || demoOnly), form: 'auto', effortIndex: 2, activity: 'idle', patCount: 0 }),
    demoOnly: Boolean(demoOnly),
    revision: (initialDemo || demoOnly) ? 1 : 0,
    updatedAt: (initialDemo || demoOnly) ? new Date().toISOString() : null,
  };
  let showTimer;
  function stopShow() {
    clearTimeout(showTimer);
    demoState = { ...demoState, showStep: -1, revision: demoState.revision + 1 };
  }
  function advanceShow(step) {
    if (step === DragonState.SHOW.length) { stopShow(); return; }
    demoState = { ...demoState, ...DragonState.showFrame(step, demoState), showStep: step,
      revision: demoState.revision + 1, updatedAt: new Date().toISOString() };
    showTimer = setTimeout(() => advanceShow(step + 1), DragonState.SHOT_MS);
    showTimer.unref();
  }
  let base = '';
  const server = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (loopbackOnly) res.setHeader('X-Frame-Options', 'DENY');
    const json = (status, value) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(value)); };
    try {
      const reqHost = req.headers.host || '';
      if (loopbackOnly) {
        if (reqHost !== new URL(base).host) { json(421, { error: '仅接受本机回环地址。' }); return; }
        if (req.headers.origin && req.headers.origin !== base) { json(403, { error: '拒绝跨站请求。' }); return; }
      } else {
        if (!reqHost) { json(400, { error: '缺少 Host 请求头。' }); return; }
        if (req.headers.origin) {
          let originHost = '';
          try { originHost = new URL(req.headers.origin).host; } catch { /* invalid origin */ }
          const expectedHost = String(req.headers['x-forwarded-host'] || reqHost).split(',')[0].trim();
          if (!originHost || (originHost !== expectedHost && originHost !== reqHost)) {
            json(403, { error: '拒绝跨站请求。' }); return;
          }
        }
      }
      const url = new URL(req.url, loopbackOnly ? base : `http://${reqHost}`);
      const csp = loopbackOnly
        ? "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src 'none'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
        : "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src 'none'; connect-src 'self'; base-uri 'none'; form-action 'none'";
      if (req.method === 'GET' && url.pathname === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': csp });
        res.end(html.replaceAll('__DRAGON_HTTP_TOKEN__', token)); return;
      }
      if (req.method === 'GET' && (url.pathname === '/pet' || url.pathname === '/pet/')) {
        if (!petPage) {
          res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'" });
          res.end(missingPetHtml(petError));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': csp });
        res.end(petPage.replaceAll('__DRAGON_HTTP_TOKEN__', token)); return;
      }
      if (req.method === 'GET' && url.pathname === '/favicon.ico') { res.writeHead(204); res.end(); return; }
      const supplied = String(req.headers['x-dragon-token'] || '');
      if (supplied.length !== token.length || !timingSafeEqual(Buffer.from(supplied), Buffer.from(token))) { json(403, { error: '本机连接令牌无效，请重新打开面板。' }); return; }
      if (req.method === 'GET' && url.pathname === '/api/status') {
        if (demoOnly) {
          json(200, {
            connection: 'disconnected',
            status: 'idle',
            demoOnly: true,
            threadId: null,
            cwd: null,
            model: null,
            effort: null,
            models: [],
            messages: [],
            approvals: [],
            auth: { status: 'isolated' },
            error: null,
            lastUpdated: new Date().toISOString(),
          });
          return;
        }
        json(200, { ...service.snapshot(), demoOnly: false }); return;
      }
      if (req.method === 'GET' && url.pathname === '/api/demo') { json(200, demoState); return; }
      if (req.method === 'POST' && url.pathname === '/api/demo') {
        if (!String(req.headers['content-type'] || '').startsWith('application/json')) { json(415, { error: '需要 application/json。' }); return; }
        const body = await readJsonBody(req);
        if (!body || typeof body !== 'object' || Array.isArray(body)) { json(400, { error: '演示参数必须是对象。' }); return; }
        clearTimeout(showTimer);
        if (body.playback === 'start' || body.playback === 'stop') {
          if (body.playback === 'start') advanceShow(0); else stopShow();
          json(200, demoState); return;
        }
        const normalized = DragonState.normalizeDemoState(body, demoState);
        if (demoOnly) normalized.active = true;
        demoState = {
          ...normalized, showStep: -1,
          demoOnly: Boolean(demoOnly),
          revision: demoState.revision + 1,
          updatedAt: new Date().toISOString(),
        };
        json(200, demoState); return;
      }
      if (req.method === 'POST' && url.pathname === '/api/action') {
        if (demoOnly) {
          json(403, { error: '演示或非回环预览模式已禁用真实 Codex 后台操作；如需连接真实 Codex，请使用本机普通启动（不带 --demo）。' });
          return;
        }
        if (!String(req.headers['content-type'] || '').startsWith('application/json')) { json(415, { error: '需要 application/json。' }); return; }
        const body = await readJsonBody(req);
        if (!body || typeof body !== 'object' || !['connect', 'models', 'start', 'interrupt', 'approve'].includes(body.action)) { json(400, { error: '无效操作。' }); return; }
        const result = await dispatch(body.action, body.args ?? {});
        json(200, { result }); return;
      }
      json(404, { error: '未找到此接口。' });
    } catch (error) { if (!res.headersSent) json(error.httpStatus ?? 400, safeError(error)); else res.end(); }
  });
  server.requestTimeout = 120000;
  server.headersTimeout = 10000;
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, resolve); });
  const displayHost = host === '0.0.0.0' ? 'localhost' : host === '::1' ? '[::1]' : host;
  base = `http://${displayHost}:${server.address().port}`;
  return {
    url: `${base}/`,
    petUrl: `${base}/pet`,
    port: server.address().port,
    host,
    demoOnly: Boolean(demoOnly),
    token,
    server,
    close: async () => { clearTimeout(showTimer); await service.close(); server.closeAllConnections?.(); await new Promise(resolve => server.close(resolve)); },
  };
}

async function writeReadyFile(filePath, payload) {
  const target = path.resolve(filePath);
  const temporary = `${target}.${randomUUID()}.tmp`;
  await writeFile(temporary, `${JSON.stringify(payload, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  await rename(temporary, target);
}

async function main() {
  const args = process.argv.slice(2);
  const allowed = new Set(['--stdio', '--http', '--port', '--host', '--demo', '--allow-network-preview', '--ready-file', '--help']);
  for (let i = 0; i < args.length; i++) {
    if (!allowed.has(args[i])) throw new Error(`未知参数: ${args[i]}`);
    if (args[i] === '--port' || args[i] === '--host' || args[i] === '--ready-file') i++;
  }
  if (args.includes('--help')) {
    process.stdout.write('GPT Dragon Codex\n  node server.mjs --stdio\n  node server.mjs --http [--port 0] [--host 127.0.0.1] [--demo] [--ready-file PATH]\n  node server.mjs --http --host 0.0.0.0 --allow-network-preview --demo [--port 3000]\n');
    return;
  }
  if (args.includes('--stdio') && args.includes('--http')) throw new Error('请选择 stdio 或 HTTP 一种入口。');
  const service = new DragonService();
  let transport;
  let readyFilePath = '';
  if (args.includes('--http')) {
    const portIndex = args.indexOf('--port');
    const port = portIndex < 0 ? (process.env.PORT ? Number(process.env.PORT) : 0) : Number(args[portIndex + 1]);
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('端口应在 0 至 65535 之间。');
    const hostIndex = args.indexOf('--host');
    const host = hostIndex < 0 ? (process.env.HOST || '127.0.0.1') : String(args[hostIndex + 1] || '').trim();
    if (!host) throw new Error('主机地址不能为空。');
    const readyIndex = args.indexOf('--ready-file');
    if (readyIndex >= 0) {
      readyFilePath = String(args[readyIndex + 1] || '').trim();
      if (!readyFilePath) throw new Error('--ready-file 需要有效路径。');
    }
    const initialDemo = args.includes('--demo');
    const allowNetworkPreview = args.includes('--allow-network-preview');
    transport = await startHttp({
      service,
      port,
      host,
      initialDemo,
      demoOnly: initialDemo,
      allowNetworkPreview,
    });
    if (readyFilePath) {
      await writeReadyFile(readyFilePath, {
        url: transport.url,
        petUrl: transport.petUrl,
        demoUrl: `${transport.url}?demo=1`,
        token: transport.token,
        host: transport.host,
        port: transport.port,
        demoOnly: transport.demoOnly,
        initialDemo,
        pid: process.pid,
      });
    }
    const modeNote = transport.demoOnly
      ? 'Isolated Demo mode (Codex backend disabled)'
      : 'Local Loopback mode (Codex backend available)';
    process.stdout.write(`GPT Dragon is ready (${modeNote}): ${transport.url}\nCompanion Pet window: ${transport.petUrl}\nZero-quota Demo view: ${transport.url}?demo=1\nClose this terminal or press Ctrl+C to stop.\n`);
  } else transport = startStdio({ service });
  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    const timer = setTimeout(() => process.exit(0), 2500);
    timer.unref();
    if (readyFilePath) {
      try { await unlink(readyFilePath); } catch { /* ignore */ }
    }
    await transport.close();
    process.exit(0);
  };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main().catch(error => { process.stderr.write(`${safeError(error).error}\n`); process.exitCode = 1; });
