import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { access, stat } from 'node:fs/promises';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';

const MAX_RPC_LINE_BYTES = 8 * 1024 * 1024;
const MAX_PENDING_REQUESTS = 128;

export class AppServerError extends Error {
  constructor(message, code = 'APP_SERVER_ERROR', data = undefined) {
    super(message);
    this.name = 'AppServerError';
    this.code = code;
    if (data !== undefined) this.data = data;
  }
}

const isId = (value) => typeof value === 'string' ||
  (typeof value === 'number' && Number.isSafeInteger(value));
const idKey = (value) => `${typeof value}:${String(value)}`;

function startupDiagnostic(text) {
  if (/unable to open database file|failed to (?:open state DB|initialize sqlite state)/iu.test(text)) {
    return 'Codex 无法打开本机状态数据库（SQLite）。请检查 Codex 数据目录是否存在、是否可写，并先确认 Codex CLI 能正常启动。';
  }
  if (/unexpected argument|unrecognized option|required argument|invalid value .*--/iu.test(text)) {
    return '当前 Codex CLI 不接受 App Server 启动参数，请检查安装版本及可执行文件路径。';
  }
  if (/permission denied|access denied|operation not permitted/iu.test(text)) {
    return 'Codex 启动时遇到本机文件访问权限错误。请检查安装和数据目录的访问权限。';
  }
  if (/failed to (?:parse|load).*config|invalid.*(?:toml|configuration)|unknown field/iu.test(text)) {
    return 'Codex 启动配置无法读取或解析，请先在终端检查 Codex 配置。';
  }
  if (/connection refused|failed to (?:connect|resolve)|dns error|certificate verify|tls handshake/iu.test(text)) {
    return 'Codex 启动时无法建立所需网络连接，请检查网络或代理配置。';
  }
  if (/unauthorized|authentication failed|not logged in|login required/iu.test(text)) {
    return 'Codex 登录状态不可用，请在本机终端完成 codex login。';
  }
  return null;
}

async function isFile(filename) {
  try { return (await stat(filename)).isFile(); } catch { return false; }
}

/**
 * Resolve only executable files. Never interpolate a user-supplied value into
 * a shell command. The standard npm Windows shim has a known JS entrypoint;
 * invoking that file through the current Node binary also handles spaces and
 * non-ASCII installation paths without cmd.exe quoting.
 */
export async function resolveCodexCommand({
  binary = process.env.CODEX_DRAGON_CODEX_BIN || 'codex',
  platform = process.platform,
  env = process.env,
  fileExists = isFile,
  checkAccess = access,
} = {}) {
  if (typeof binary !== 'string' || !binary.trim() || /[\0\r\n]/u.test(binary)) {
    throw new AppServerError('CODEX_DRAGON_CODEX_BIN 必须是可执行文件路径，不能是命令行。', 'INVALID_CODEX_BINARY');
  }
  binary = binary.trim();
  const pathApi = platform === 'win32' ? path.win32 : path;
  const hasDirectory = binary.includes('/') || binary.includes('\\');
  if (!hasDirectory && !/^[A-Za-z0-9._-]+$/u.test(binary)) {
    throw new AppServerError('Codex 可执行文件名称无效；请填写完整文件路径。', 'INVALID_CODEX_BINARY');
  }

  let executable;
  if (hasDirectory) {
    if (!pathApi.isAbsolute(binary)) {
      throw new AppServerError('自定义 Codex 路径必须是绝对路径。', 'INVALID_CODEX_BINARY');
    }
    if (await fileExists(binary)) executable = binary;
  } else {
    const pathEnv = env.PATH ?? env.Path ?? env.path ?? '';
    const directories = pathEnv.split(platform === 'win32' ? ';' : ':').filter(Boolean);
    const suffixes = platform === 'win32' && !pathApi.extname(binary)
      ? ['.exe', '.cmd', ''] : [''];
    for (const directory of directories) {
      const cleanDirectory = directory.replace(/^"|"$/gu, '');
      for (const suffix of suffixes) {
        const candidate = pathApi.join(cleanDirectory, `${binary}${suffix}`);
        if (await fileExists(candidate)) {
          executable = candidate;
          break;
        }
      }
      if (executable) break;
    }
  }

  if (!executable) {
    throw new AppServerError(
      '未找到 Codex。请安装并登录 Codex CLI，或将 CODEX_DRAGON_CODEX_BIN 设为 codex.exe / codex.cmd / bin/codex.js 的完整路径。',
      'CODEX_NOT_FOUND',
    );
  }
  const extension = pathApi.extname(executable).toLowerCase();
  if (extension === '.js' || extension === '.mjs' || extension === '.cjs') {
    return { command: process.execPath, argsPrefix: [executable] };
  }
  if (platform === 'win32' && (extension === '.cmd' || extension === '.bat')) {
    const entrypoint = pathApi.join(pathApi.dirname(executable), 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
    if (!(await fileExists(entrypoint))) {
      throw new AppServerError(
        '这个 Codex 命令包装器不是标准 npm 安装。请把 CODEX_DRAGON_CODEX_BIN 指向实际 codex.exe 或 @openai/codex/bin/codex.js；本插件不会通过 shell 执行命令字符串。',
        'UNSUPPORTED_CODEX_SHIM',
      );
    }
    return { command: process.execPath, argsPrefix: [entrypoint] };
  }
  await checkAccess(executable);
  return { command: executable, argsPrefix: [] };
}

/** A bounded, newline-delimited JSON-RPC client for a private stdio server. */
export class AppServerClient extends EventEmitter {
  constructor({
    binary,
    env = process.env,
    cwd = process.cwd(),
    requestTimeoutMs = 30_000,
    initializeTimeoutMs = 30_000,
    closeTimeoutMs = 1_500,
    // Dependency injection for protocol tests; never populated by an HTTP tool.
    launch,
    spawnImpl = spawn,
  } = {}) {
    super();
    this.options = { binary, env, cwd, requestTimeoutMs, initializeTimeoutMs, closeTimeoutMs, launch, spawnImpl };
    this.state = 'disconnected';
    this.child = null;
    this.pending = new Map();
    this.serverRequests = new Map();
    this.nextId = 1;
    this.buffer = '';
    this.diagnosticBuffer = '';
    this.diagnostic = null;
    this.decoder = new StringDecoder('utf8');
    this.startPromise = null;
    this.closePromise = null;
    this.disconnected = false;
  }

  async start() {
    if (this.state === 'connected') return this.initializeResult;
    if (this.startPromise) return this.startPromise;
    if (this.child || this.disconnected) {
      throw new AppServerError('已关闭的连接不能复用；请创建新连接。', 'CONNECTION_CLOSED');
    }
    this.startPromise = this._start();
    return this.startPromise;
  }

  async _start() {
    this.state = 'connecting';
    try {
      const launch = this.options.launch || await resolveCodexCommand({
        binary: this.options.binary,
        env: this.options.env,
      });
      if (!launch || typeof launch.command !== 'string' || !Array.isArray(launch.argsPrefix)) {
        throw new AppServerError('Codex 启动参数无效。', 'INVALID_LAUNCH');
      }
      const child = this.options.spawnImpl(launch.command,
        [...launch.argsPrefix, 'app-server', '--listen', 'stdio://'], {
          cwd: this.options.cwd,
          env: this.options.env,
          stdio: ['pipe', 'pipe', 'pipe'],
          shell: false,
          windowsHide: true,
        });
      this.child = child;
      child.stdout.on('data', (chunk) => this._receive(chunk));
      // Stderr can contain account and path information. Retain a small
      // transient tail only to recognize known startup failure categories;
      // expose a fixed explanation, never the original diagnostic text.
      child.stderr.on('data', (chunk) => {
        if (this.state !== 'connecting') return;
        this.diagnosticBuffer = (this.diagnosticBuffer + chunk.toString('utf8')).slice(-8_192);
        this.diagnostic = startupDiagnostic(this.diagnosticBuffer) || this.diagnostic;
      });
      child.stdin.on('error', (error) => {
        if (this.state !== 'closing') this._fail(new AppServerError(`Codex 输入通道已关闭（${error.code || 'IO_ERROR'}）。`, 'IO_ERROR'));
      });
      child.once('error', (error) => this._fail(new AppServerError(
        `无法启动 Codex（${error.code || 'PROCESS_ERROR'}）。请检查可执行文件和 Node 环境。`, 'SPAWN_ERROR',
      )));
      child.once('exit', (code, signal) => {
        if (this.state !== 'closing' && !this.disconnected) {
          this._fail(new AppServerError(
            `Codex 连接已结束（${signal || (code ?? 'unknown')}）。任务未被自动重试。`, 'PROCESS_EXIT',
          ));
        }
      });
      const initialized = await this.request('initialize', {
        clientInfo: { name: 'gpt_dragon_codex', title: 'GPT Dragon Codex', version: '0.2.0-preview.2' },
        capabilities: { experimentalApi: false },
      }, { timeoutMs: this.options.initializeTimeoutMs });
      await this.notify('initialized', {});
      if (this.disconnected || this.state === 'closing') {
        throw new AppServerError('Codex 在初始化时断开连接。', 'CONNECTION_CLOSED');
      }
      this.state = 'connected';
      this.diagnosticBuffer = '';
      this.diagnostic = null;
      this.initializeResult = initialized;
      return initialized;
    } catch (error) {
      this._fail(error instanceof AppServerError ? error : new AppServerError(error.message));
      throw error;
    }
  }

  async request(method, params = {}, { timeoutMs = this.options.requestTimeoutMs } = {}) {
    if (!this.child || this.disconnected || this.state === 'closing') {
      throw new AppServerError('Codex 尚未连接。', 'NOT_CONNECTED');
    }
    if (this.pending.size >= MAX_PENDING_REQUESTS) {
      throw new AppServerError('等待中的 Codex 请求过多。', 'TOO_MANY_REQUESTS');
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(idKey(id));
        reject(new AppServerError(`Codex 的 ${method} 请求超时；没有自动重试。`, 'RPC_TIMEOUT', { method }));
      }, timeoutMs);
      this.pending.set(idKey(id), { resolve, reject, timer, method });
      this._write({ id, method, params }).catch((error) => {
        const entry = this.pending.get(idKey(id));
        if (!entry) return;
        this.pending.delete(idKey(id));
        clearTimeout(entry.timer);
        reject(error);
      });
    });
  }

  notify(method, params = {}) { return this._write({ method, params }); }

  async respond(id, result) {
    const key = idKey(id);
    if (!this.serverRequests.has(key)) {
      throw new AppServerError('审批请求已经结束或不存在。', 'REQUEST_NOT_PENDING');
    }
    // Remove before awaiting a write so concurrent button clicks cannot answer
    // one request twice. A failed write closes the transport.
    this.serverRequests.delete(key);
    await this._write({ id, result });
  }

  async respondError(id, message = 'This client does not support this request.', code = -32601) {
    const key = idKey(id);
    if (!this.serverRequests.has(key)) return;
    this.serverRequests.delete(key);
    await this._write({ id, error: { code, message } });
  }

  forgetServerRequest(id) { this.serverRequests.delete(idKey(id)); }

  _write(message) {
    if (!this.child?.stdin?.writable || this.disconnected || this.state === 'closing') {
      return Promise.reject(new AppServerError('Codex 连接已关闭。', 'CONNECTION_CLOSED'));
    }
    const data = JSON.stringify(message) + '\n';
    if (Buffer.byteLength(data) > MAX_RPC_LINE_BYTES) {
      return Promise.reject(new AppServerError('Codex 请求超过大小限制。', 'REQUEST_TOO_LARGE'));
    }
    return new Promise((resolve, reject) => {
      this.child.stdin.write(data, 'utf8', (error) => {
        if (!error) { resolve(); return; }
        const failure = new AppServerError('无法向 Codex 写入请求。', 'IO_ERROR');
        this._fail(failure);
        reject(failure);
      });
    });
  }

  _receive(chunk) {
    if (this.disconnected || this.state === 'closing') return;
    this.buffer += this.decoder.write(chunk);
    let newline;
    while ((newline = this.buffer.indexOf('\n')) !== -1) {
      const line = this.buffer.slice(0, newline).replace(/\r$/u, '');
      this.buffer = this.buffer.slice(newline + 1);
      if (!line.trim()) continue;
      if (Buffer.byteLength(line) > MAX_RPC_LINE_BYTES) {
        this._fail(new AppServerError('Codex 返回了过大的协议消息。', 'PROTOCOL_ERROR'));
        return;
      }
      let message;
      try { message = JSON.parse(line); } catch {
        this._fail(new AppServerError('Codex 返回了无效的 JSON-RPC 数据。', 'PROTOCOL_ERROR'));
        return;
      }
      if (!message || typeof message !== 'object' || Array.isArray(message)) {
        this._fail(new AppServerError('Codex 返回了无效的协议消息。', 'PROTOCOL_ERROR'));
        return;
      }
      const hasId = Object.hasOwn(message, 'id');
      if (hasId && !isId(message.id)) {
        this._fail(new AppServerError('Codex 返回了无效的请求编号。', 'PROTOCOL_ERROR'));
        return;
      }
      if (typeof message.method === 'string') {
        if (hasId) {
          const key = idKey(message.id);
          if (this.serverRequests.has(key)) {
            this._fail(new AppServerError('Codex 重复发送了未完成的请求编号。', 'PROTOCOL_ERROR'));
            return;
          }
          if (this.serverRequests.size >= MAX_PENDING_REQUESTS) {
            this._fail(new AppServerError('Codex 等待的交互请求过多。', 'PROTOCOL_ERROR'));
            return;
          }
          this.serverRequests.set(key, message);
          this.emit('request', message);
        } else {
          this.emit('notification', message);
        }
      } else if (hasId) {
        const entry = this.pending.get(idKey(message.id));
        // Late responses after a timeout are expected and must not revive work.
        if (!entry) continue;
        this.pending.delete(idKey(message.id));
        clearTimeout(entry.timer);
        if (message.error && typeof message.error === 'object') {
          entry.reject(new AppServerError(
            typeof message.error.message === 'string' ? message.error.message.slice(0, 4000) : 'Codex 请求失败。',
            message.error.code ?? 'RPC_ERROR', message.error.data,
          ));
        } else if (Object.hasOwn(message, 'result')) {
          entry.resolve(message.result);
        } else {
          entry.reject(new AppServerError('Codex 响应缺少 result/error。', 'PROTOCOL_ERROR'));
        }
      }
    }
    if (Buffer.byteLength(this.buffer) > MAX_RPC_LINE_BYTES) {
      this._fail(new AppServerError('Codex 返回了没有换行的超长消息。', 'PROTOCOL_ERROR'));
    }
  }

  _fail(error) {
    if (this.disconnected || this.state === 'closing') return;
    if (this.diagnostic) error.message += ` ${this.diagnostic}`;
    this.diagnosticBuffer = '';
    this.disconnected = true;
    this.state = 'error';
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(error);
    }
    this.pending.clear();
    this.serverRequests.clear();
    this.child?.stdin?.destroy();
    if (this.child && this.child.exitCode === null && !this.child.killed) this.child.kill();
    this.emit('disconnect', error);
  }

  async close() {
    if (this.closePromise) return this.closePromise;
    this.closePromise = this._close();
    return this.closePromise;
  }

  async _close() {
    this.state = 'closing';
    this.disconnected = true;
    const error = new AppServerError('Codex 连接已关闭。', 'CONNECTION_CLOSED');
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(error);
    }
    this.pending.clear();
    this.serverRequests.clear();
    const child = this.child;
    if (child?.pid && child.exitCode === null && child.signalCode === null) {
      await new Promise((resolve) => {
        let finished = false;
        let killTimer;
        const finish = () => {
          if (finished) return;
          finished = true;
          clearTimeout(termTimer);
          clearTimeout(killTimer);
          resolve();
        };
        const termTimer = setTimeout(() => {
          child.kill('SIGTERM');
          killTimer = setTimeout(() => { child.kill('SIGKILL'); finish(); }, this.options.closeTimeoutMs);
        }, this.options.closeTimeoutMs);
        child.once('exit', finish);
        child.once('error', finish);
        child.stdin?.end();
      });
    }
    this.state = 'disconnected';
    this.buffer = '';
    this.diagnosticBuffer = '';
  }
}
