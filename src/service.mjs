import { EventEmitter } from 'node:events';
import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { AppServerClient } from './app-server.mjs';

export const MAX_PROMPT_BYTES = 128 * 1024;
const MAX_MESSAGE_CHARS = 200_000;
const MAX_MESSAGES = 200;
const MAX_TOTAL_MESSAGE_CHARS = 1_000_000;
const MAX_APPROVAL_DETAILS = 24_000;
const MAX_EARLY_EVENTS = 500;
const MAX_EVENTS = 200;
const TERMINAL = new Set(['completed', 'failed', 'interrupted']);
const ACTIVE = new Set(['running', 'needs_input']);
const BASIC_CHOICES = [
  { value: 'accept', label: '仅允许这一次' },
  { value: 'decline', label: '拒绝' },
  { value: 'cancel', label: '拒绝并停止任务' },
];

const clone = (value) => structuredClone(value);
const string = (value, limit = 4_000) => typeof value === 'string' ? value.slice(0, limit) : '';
const sameId = (a, b) => typeof a === typeof b && a === b;

export class DragonError extends Error {
  constructor(message, code = 'DRAGON_ERROR') {
    super(message);
    this.name = 'DragonError';
    this.code = code;
  }
}

function publicError(error) {
  // Never serialize arbitrary error.data, process environments, authentication
  // records, or stderr. Preserve a short explanation for actionable failures.
  return string(error?.message || 'Codex 请求失败。', 4_000);
}

function normalizeModel(value) {
  if (!value || typeof value.model !== 'string' || typeof value.id !== 'string') return null;
  const efforts = [];
  const seen = new Set();
  for (const option of value.supportedReasoningEfforts || []) {
    if (!option || typeof option.reasoningEffort !== 'string' ||
      !/^[a-z][a-z0-9_-]{0,31}$/u.test(option.reasoningEffort) || seen.has(option.reasoningEffort)) continue;
    seen.add(option.reasoningEffort);
    efforts.push({ reasoningEffort: option.reasoningEffort, description: string(option.description, 1_000) });
  }
  return {
    id: string(value.id, 256),
    model: string(value.model, 256),
    displayName: string(value.displayName || value.model, 256),
    supportedReasoningEfforts: efforts,
    // Preserve the server's value, including an absent value. Do not manufacture
    // a model capability or an Ultra-to-max mapping.
    defaultReasoningEffort: typeof value.defaultReasoningEffort === 'string' ? value.defaultReasoningEffort : null,
    isDefault: value.isDefault === true,
  };
}

/**
 * One user-controlled task thread per instance. This service never resumes,
 * attaches to, or modifies an arbitrary native-client thread.
 */
export class DragonService extends EventEmitter {
  constructor({ clientFactory, ...clientOptions } = {}) {
    super();
    this.clientFactory = clientFactory || (() => new AppServerClient(clientOptions));
    this.client = null;
    this.generation = 0;
    this.initializing = null;
    this.modelRequest = null;
    this.starting = false;
    this.interrupting = false;
    this.closing = false;
    this.pendingTurn = false;
    this.earlyEvents = [];
    this.pendingApprovals = new Map();
    this.approvalSequence = 0;
    this.messageRecords = [];
    this.messagesByItem = new Map();
    this.completedItems = new Set();
    this.approvalItemDetails = new Map();
    this.finishedTurns = new Set();
    this.events = [];
    this.eventSequence = 0;
    this.revision = 0;
    this.state = {
      connection: 'disconnected', error: null,
      models: [], auth: { status: 'unknown' },
      threadId: null, turnId: null, status: 'idle',
      model: null, effort: null, cwd: null,
      activity: null, lastUpdated: new Date().toISOString(),
    };
  }

  snapshot() {
    return clone({
      ...this.state,
      messages: this.messageRecords.map(({ role, text }) => ({ role, text })),
      approvals: [...this.pendingApprovals.values()].map((entry) => entry.public),
      events: this.events,
      revision: this.revision,
    });
  }

  _touch() {
    this._limitMessages();
    this.state.lastUpdated = new Date().toISOString();
    this.revision++;
    if (this.listenerCount('change')) this.emit('change', this.snapshot());
  }

  async initialize() {
    if (this.closing) throw new DragonError('服务正在关闭。', 'SERVICE_CLOSING');
    // If login was required, an explicit reconnect must see a login completed
    // in another terminal. Rebuild the private transport; no task exists yet.
    if (this.state.connection === 'connected' && this.state.auth.status !== 'required') return this.snapshot();
    if (this.initializing) return this.initializing;
    this.initializing = this._initialize();
    try { return await this.initializing; }
    finally { this.initializing = null; }
  }

  async _initialize() {
    const previousClient = this.client;
    const generation = ++this.generation;
    if (previousClient) await previousClient.close();
    this.pendingApprovals.clear();
    this.pendingTurn = false;
    this.earlyEvents = [];
    // A new transport is a new ownership boundary. Never silently attach to a
    // persisted thread merely because it appeared in another Codex client.
    this.state.threadId = null;
    this.state.turnId = null;
    this.state.connection = 'connecting';
    this.state.status = 'idle';
    this.state.error = null;
    this.state.models = [];
    this.state.auth = { status: 'unknown' };
    this.state.activity = null;
    this.messageRecords = [];
    this.messagesByItem.clear();
    this.completedItems.clear();
    this.approvalItemDetails.clear();
    this.finishedTurns.clear();
    this.events = [];
    this._touch();
    const client = this.clientFactory();
    this.client = client;
    client.on('notification', (message) => {
      if (generation === this.generation && !this.closing) this._notification(message);
    });
    client.on('request', (message) => {
      if (generation === this.generation && !this.closing) this._serverRequest(message);
    });
    client.on('disconnect', (error) => {
      if (generation !== this.generation || this.closing) return;
      this.state.connection = 'error';
      this.state.error = publicError(error);
      if (ACTIVE.has(this.state.status) || this.pendingTurn) this.state.status = 'failed';
      this.state.activity = null;
      this.pendingApprovals.clear();
      this.pendingTurn = false;
      this.earlyEvents = [];
      this._touch();
    });
    try {
      await client.start();
      const results = await Promise.allSettled([
        client.request('account/read', { refreshToken: false }),
        this._readModels(client),
      ]);
      if (generation !== this.generation || this.closing) throw new DragonError('连接已被关闭。', 'SERVICE_CLOSING');
      if (results[1].status === 'rejected') throw results[1].reason;
      if (client.state !== 'connected') throw new DragonError('读取连接状态时 Codex 已断线。', 'NOT_CONNECTED');
      this.state.models = results[1].value;
      if (results[0].status === 'fulfilled') {
        const result = results[0].value;
        if (result?.account && typeof result.account === 'object') {
          this.state.auth = { status: 'authenticated', mode: string(result.account.type, 80) };
        } else {
          this.state.auth = { status: result?.requiresOpenaiAuth === true ? 'required' : 'not_required' };
        }
      }
      this.state.connection = 'connected';
      this.state.error = this.state.auth.status === 'required'
        ? 'Codex 尚未登录。请在本机终端运行 codex login，然后重新连接。'
        : null;
      this._touch();
      return this.snapshot();
    } catch (error) {
      if (generation === this.generation && !this.closing) {
        this.state.connection = 'error';
        this.state.error = publicError(error);
        this._touch();
      }
      await client.close();
      throw error;
    }
  }

  async _readModels(client = this.client) {
    const result = [];
    const seenModels = new Set();
    const seenCursors = new Set();
    let cursor;
    for (let page = 0; page < 100; page++) {
      const response = await client.request('model/list', {
        limit: 100, includeHidden: false, ...(cursor ? { cursor } : {}),
      });
      if (!Array.isArray(response?.data)) throw new DragonError('Codex 模型列表格式无效。', 'INVALID_MODEL_LIST');
      for (const raw of response.data) {
        if (raw?.hidden === true) continue;
        const model = normalizeModel(raw);
        if (!model || seenModels.has(model.model)) continue;
        seenModels.add(model.model);
        result.push(model);
        if (result.length > 2_000) throw new DragonError('Codex 模型列表超过合理大小。', 'INVALID_MODEL_LIST');
      }
      const next = response.nextCursor;
      if (next === null || next === undefined || next === '') return result;
      if (typeof next !== 'string' || seenCursors.has(next)) {
        throw new DragonError('Codex 模型列表分页重复，已停止读取。', 'INVALID_MODEL_LIST');
      }
      seenCursors.add(next);
      cursor = next;
    }
    throw new DragonError('Codex 模型列表分页过多。', 'INVALID_MODEL_LIST');
  }

  async models({ refresh = false } = {}) {
    if (this.state.connection !== 'connected') await this.initialize();
    if (!refresh) return clone(this.state.models);
    if (!this.modelRequest) {
      const client = this.client;
      const generation = this.generation;
      this.modelRequest = this._readModels(client).then((models) => {
        if (this.client !== client || this.generation !== generation || this.closing) {
          throw new DragonError('模型刷新时连接已改变。', 'CONNECTION_CHANGED');
        }
        this.state.models = models;
        this._touch();
        return models;
      }).finally(() => { this.modelRequest = null; });
    }
    return clone(await this.modelRequest);
  }

  async _validateStart({ prompt, cwd, model, effort, newThread = false } = {}) {
    if (typeof prompt !== 'string' || !prompt.trim()) throw new DragonError('请先输入任务。', 'INVALID_PROMPT');
    if (Buffer.byteLength(prompt, 'utf8') > MAX_PROMPT_BYTES || prompt.includes('\0')) {
      throw new DragonError('任务过长或包含无效字符；文本上限为 128 KiB。', 'INVALID_PROMPT');
    }
    if (typeof cwd !== 'string' || cwd.length > 8_192 || cwd.includes('\0') || !path.isAbsolute(cwd)) {
      throw new DragonError('工作目录必须是本机已经存在的绝对路径。', 'INVALID_CWD');
    }
    let actualCwd;
    try {
      actualCwd = await realpath(cwd);
      if (!(await stat(actualCwd)).isDirectory()) throw new Error('not a directory');
    } catch {
      throw new DragonError('工作目录不存在或无法访问。', 'INVALID_CWD');
    }
    if (typeof model !== 'string' || (effort !== null && effort !== undefined && typeof effort !== 'string') || typeof newThread !== 'boolean') {
      throw new DragonError('请选择实际模型和推理档位。', 'INVALID_MODEL');
    }
    return { prompt: prompt.trim(), cwd: actualCwd, model, effort, newThread };
  }

  async start(input) {
    if (this.starting || this.pendingTurn || ACTIVE.has(this.state.status)) {
      throw new DragonError('当前任务尚未结束。请等待完成，或先停止任务。', 'TASK_BUSY');
    }
    if (this.closing) throw new DragonError('服务正在关闭。', 'SERVICE_CLOSING');
    this.starting = true;
    let submitted = false;
    try {
      const request = await this._validateStart(input);
      await this.initialize();
      if (this.state.auth.status === 'required') throw new DragonError(this.state.error, 'AUTH_REQUIRED');
      const selectedModel = this.state.models.find((item) => item.model === request.model || item.id === request.model);
      if (!selectedModel) throw new DragonError('所选模型不在 Codex 返回的可用列表中，请刷新模型列表。', 'INVALID_MODEL');
      if (selectedModel.supportedReasoningEfforts.length === 0 && request.effort != null) {
        throw new DragonError('这个模型没有提供可选推理档位，请使用模型默认设置。', 'INVALID_EFFORT');
      }
      if (selectedModel.supportedReasoningEfforts.length > 0 &&
        !selectedModel.supportedReasoningEfforts.some((item) => item.reasoningEffort === request.effort)) {
        throw new DragonError('这个模型没有返回所选推理档位。请重新选择。', 'INVALID_EFFORT');
      }
      if (this.state.threadId && !request.newThread && this.state.cwd !== request.cwd) {
        throw new DragonError('更换工作目录需要新建会话，防止把两个项目混在一起。', 'CWD_CHANGED');
      }
      const client = this.client;
      if (!this.state.threadId || request.newThread) {
        const response = await client.request('thread/start', {
          model: selectedModel.model, cwd: request.cwd,
          approvalPolicy: 'on-request', approvalsReviewer: 'user',
          sandbox: 'workspace-write', serviceName: 'gpt_dragon_codex',
        });
        if (typeof response?.thread?.id !== 'string' || !response.thread.id) {
          throw new DragonError('Codex 没有返回有效的会话编号。', 'INVALID_THREAD');
        }
        if (response.sandbox && !['workspaceWrite', 'readOnly'].includes(response.sandbox.type)) {
          throw new DragonError('Codex 返回的沙箱范围比请求更宽，已停止启动任务。', 'UNEXPECTED_SANDBOX');
        }
        if ((response.approvalPolicy && response.approvalPolicy !== 'on-request') ||
          (response.approvalsReviewer && response.approvalsReviewer !== 'user')) {
          throw new DragonError('Codex 的审批设置未按要求生效，已停止启动任务。', 'UNEXPECTED_APPROVAL_POLICY');
        }
        this.state.threadId = response.thread.id;
        this.state.turnId = null;
        this.messageRecords = [];
        this.messagesByItem.clear();
        this.completedItems.clear();
        this.finishedTurns.clear();
        this.events = [];
      }
      if (this.closing || client !== this.client || this.state.connection !== 'connected') {
        throw new DragonError('启动前 Codex 连接已改变。', 'CONNECTION_CHANGED');
      }
      this.state.model = selectedModel.model;
      this.state.effort = request.effort ?? null;
      this.state.cwd = request.cwd;
      this.state.turnId = null;
      this.state.status = 'running';
      this.state.error = null;
      this.state.activity = { kind: 'starting', label: '正在提交任务' };
      this.approvalItemDetails.clear();
      this.pendingTurn = true;
      this.earlyEvents = [];
      this._appendMessage('user', request.prompt);
      this._touch();
      submitted = true;
      const response = await client.request('turn/start', {
        threadId: this.state.threadId,
        input: [{ type: 'text', text: request.prompt }],
        model: selectedModel.model, ...(request.effort != null ? { effort: request.effort } : {}), cwd: request.cwd,
        approvalPolicy: 'on-request', approvalsReviewer: 'user',
        sandboxPolicy: { type: 'workspaceWrite', writableRoots: [request.cwd], networkAccess: false },
      });
      if (typeof response?.turn?.id !== 'string' || !response.turn.id) {
        throw new DragonError('Codex 没有返回有效的任务编号，任务没有被自动重试。', 'INVALID_TURN');
      }
      this.state.turnId = response.turn.id;
      this.pendingTurn = false;
      this.state.activity = { kind: 'running', label: 'Codex 正在工作' };
      this._applyTurn(response.turn);
      const buffered = this.earlyEvents;
      this.earlyEvents = [];
      for (const event of buffered) {
        if (event.type === 'notification') this._notification(event.message);
        else this._serverRequest(event.message);
      }
      this._touch();
      return this.snapshot();
    } catch (error) {
      if (submitted) {
        this.pendingTurn = false;
        for (const event of this.earlyEvents) {
          if (event.type === 'request') {
            this.client?.respondError(event.message.id, 'The task start did not complete.', -32800).catch(() => {});
          }
        }
        this.earlyEvents = [];
        this.state.status = 'failed';
        this.state.error = publicError(error);
        this.state.activity = null;
        // A timed-out start may have been accepted. Do not issue another start
        // or resume blindly. Close the private transport and require reconnect.
        if (error.code === 'RPC_TIMEOUT' || error.code === 'INVALID_TURN') {
          this.state.error += ' 提交结果不确定；连接已关闭，请检查 Codex 任务后再重新连接。';
          await this.client?.close();
          this.state.connection = 'error';
          this.pendingApprovals.clear();
        }
        this._touch();
      }
      throw error;
    } finally {
      this.starting = false;
    }
  }

  _queueEarly(type, message) {
    if (this.earlyEvents.length >= MAX_EARLY_EVENTS) {
      this.state.error = '任务启动期间收到过多事件，已关闭连接以避免状态错乱。';
      this.state.status = 'failed';
      this.state.connection = 'error';
      this.pendingTurn = false;
      this.earlyEvents = [];
      this.client?.close().catch(() => {});
      this._touch();
      return;
    }
    this.earlyEvents.push({ type, message });
  }

  _scoped(params, { allowWithoutTurn = false } = {}) {
    if (!params || !this.state.threadId || params.threadId !== this.state.threadId) return false;
    const turnId = params.turnId || params.turn?.id;
    if (!turnId) return allowWithoutTurn;
    return turnId === this.state.turnId;
  }

  _notification(message) {
    const { method, params = {} } = message;
    if (!this.state.threadId || params.threadId !== this.state.threadId) return;
    if (this.pendingTurn) { this._queueEarly('notification', message); return; }
    if (method === 'serverRequest/resolved') {
      for (const [key, entry] of this.pendingApprovals) {
        if (sameId(entry.rpcId, params.requestId)) {
          this.pendingApprovals.delete(key);
          this.client?.forgetServerRequest(entry.rpcId);
        }
      }
      this._refreshApprovalStatus();
      this._touch();
      return;
    }
    if (!this._scoped(params, { allowWithoutTurn: method === 'thread/status/changed' })) return;
    this.events.push({ sequence: ++this.eventSequence, method, threadId: params.threadId, turnId: params.turnId || params.turn?.id || null, at: new Date().toISOString() });
    if (this.events.length > MAX_EVENTS) this.events.shift();
    if (method === 'turn/started') {
      if (!this.finishedTurns.has(params.turn?.id)) {
        this.state.status = this.pendingApprovals.size ? 'needs_input' : 'running';
        this.state.activity = { kind: 'running', label: 'Codex 正在工作' };
      }
    } else if (method === 'turn/completed') {
      this._applyTurn(params.turn);
    } else if (method === 'item/agentMessage/delta') {
      const key = `${params.turnId}:${params.itemId}`;
      if (!this.finishedTurns.has(params.turnId) && !this.completedItems.has(key) && typeof params.delta === 'string') {
        const record = this._messageFor(key);
        record.text = (record.text + params.delta).slice(0, MAX_MESSAGE_CHARS);
      }
    } else if (method === 'item/started' || method === 'item/completed') {
      this._applyItem(params.item, params.turnId, method === 'item/completed');
    } else if (method === 'error' && !TERMINAL.has(this.state.status)) {
      this.state.error = string(params.error?.message || params.message || 'Codex 报告了一个错误。');
      if (params.willRetry === true) this.state.activity = { kind: 'retrying', label: 'Codex 正在重试请求' };
      // Only a terminal turn event determines failure. An individual tool or
      // retry error must not mark the entire task as finished.
    } else if (method === 'model/rerouted' && !TERMINAL.has(this.state.status)) {
      if (typeof params.toModel === 'string') this.state.model = params.toModel;
      this.state.error = `服务器调整了任务模型：${string(params.toModel, 256)}。`;
    } else if (method === 'thread/status/changed' && params.status?.type === 'systemError' && ACTIVE.has(this.state.status)) {
      this.state.error = 'Codex 会话报告系统错误。请停止任务或检查原始客户端。';
    }
    this._touch();
  }

  _applyTurn(turn) {
    if (!turn || turn.id !== this.state.turnId) return;
    for (const item of turn.items || []) this._applyItem(item, turn.id, TERMINAL.has(turn.status));
    if (!TERMINAL.has(turn.status)) return;
    if (this.finishedTurns.has(turn.id)) return;
    this.finishedTurns.add(turn.id);
    if (this.finishedTurns.size > 500) this.finishedTurns.delete(this.finishedTurns.values().next().value);
    this.state.status = turn.status;
    this.state.activity = null;
    this.state.error = turn.status === 'failed' ? string(turn.error?.message || 'Codex 任务失败。') : null;
    for (const entry of this.pendingApprovals.values()) this.client?.forgetServerRequest(entry.rpcId);
    this.pendingApprovals.clear();
  }

  _appendMessage(role, text, key = null) {
    const record = { role, text: text.slice(0, MAX_MESSAGE_CHARS), key };
    this.messageRecords.push(record);
    if (key) this.messagesByItem.set(key, record);
    while (this.messageRecords.length > MAX_MESSAGES) {
      const removed = this.messageRecords.shift();
      if (removed.key) this.messagesByItem.delete(removed.key);
    }
    return record;
  }

  _limitMessages() {
    let total = this.messageRecords.reduce((sum, record) => sum + record.text.length, 0);
    while (total > MAX_TOTAL_MESSAGE_CHARS && this.messageRecords.length > 1) {
      const removed = this.messageRecords.shift();
      total -= removed.text.length;
      if (removed.key) this.messagesByItem.delete(removed.key);
    }
  }

  _messageFor(key) {
    return this.messagesByItem.get(key) || this._appendMessage('assistant', '', key);
  }

  _applyItem(item, turnId, completed) {
    if (!item || typeof item.id !== 'string') return;
    const key = `${turnId}:${item.id}`;
    if (!completed && !this.finishedTurns.has(turnId)) {
      if (item.type === 'commandExecution' && typeof item.command === 'string') {
        this.approvalItemDetails.set(key, [item.command, item.cwd && `目录：${item.cwd}`].filter(Boolean).join('\n').slice(0, MAX_APPROVAL_DETAILS + 1));
      } else if (item.type === 'fileChange' && Array.isArray(item.changes)) {
        const details = item.changes.map((change) => [
          `文件：${string(change.path, 8_192)}`,
          change.kind && `操作：${typeof change.kind === 'string' ? change.kind : JSON.stringify(change.kind)}`,
          typeof change.diff === 'string' ? change.diff : '',
        ].filter(Boolean).join('\n')).join('\n\n');
        this.approvalItemDetails.set(key, details.slice(0, MAX_APPROVAL_DETAILS + 1));
      }
      if (this.approvalItemDetails.size > 200) this.approvalItemDetails.delete(this.approvalItemDetails.keys().next().value);
    }
    if (item.type === 'agentMessage') {
      if (completed) {
        this._messageFor(key).text = string(item.text, MAX_MESSAGE_CHARS);
        this.completedItems.add(key);
      } else if (!this.completedItems.has(key) && !this.finishedTurns.has(turnId) && item.text) {
        const record = this._messageFor(key);
        if (String(item.text).length >= record.text.length) record.text = string(item.text, MAX_MESSAGE_CHARS);
      }
    }
    if (this.completedItems.size > 2_000) this.completedItems.delete(this.completedItems.values().next().value);
    if (!TERMINAL.has(this.state.status) && !completed) {
      const labels = {
        reasoning: '正在推理', commandExecution: '正在执行命令',
        fileChange: '正在修改文件', mcpToolCall: '正在调用工具',
        webSearch: '正在搜索资料', contextCompaction: '正在整理上下文',
        agentMessage: '正在输出',
      };
      if (labels[item.type]) this.state.activity = { kind: item.type, label: labels[item.type] };
    }
  }

  _serverRequest(message) {
    const params = message.params || {};
    if (this.pendingTurn && params.threadId === this.state.threadId) {
      this._queueEarly('request', message);
      return;
    }
    if (!this._scoped(params, { allowWithoutTurn: message.method === 'mcpServer/elicitation/request' }) ||
      !ACTIVE.has(this.state.status)) {
      this.client?.respondError(message.id, 'No active task owned by this client matches this request.', -32602).catch(() => {});
      return;
    }
    let kind;
    let title;
    let details;
    let choices;
    let permissions;
    if (message.method === 'item/commandExecution/requestApproval') {
      kind = 'command';
      title = params.networkApprovalContext ? 'Codex 请求网络访问' : 'Codex 请求执行命令';
      details = [params.reason, params.command || this.approvalItemDetails.get(`${params.turnId}:${params.itemId}`), params.cwd && `目录：${params.cwd}`,
        params.networkApprovalContext && `网络：${JSON.stringify(params.networkApprovalContext)}`].filter(Boolean).join('\n');
      choices = BASIC_CHOICES;
      if (Array.isArray(params.availableDecisions)) {
        choices = BASIC_CHOICES.filter((choice) => params.availableDecisions.includes(choice.value));
        if (!choices.length) choices = [{ value: 'cancel', label: '停止任务' }];
      }
    } else if (message.method === 'item/fileChange/requestApproval') {
      kind = 'file'; title = 'Codex 请求修改文件';
      details = [params.reason, params.grantRoot && `写入范围：${params.grantRoot}`,
        this.approvalItemDetails.get(`${params.turnId}:${params.itemId}`), params.itemId && `操作：${params.itemId}`].filter(Boolean).join('\n');
      choices = BASIC_CHOICES;
    } else if (message.method === 'item/permissions/requestApproval') {
      kind = 'permissions'; title = 'Codex 请求临时权限';
      const source = params.permissions;
      if (!source || typeof source !== 'object' || Array.isArray(source)) {
        this.client?.respondError(message.id, 'Invalid permission request.', -32602).catch(() => {});
        return;
      }
      // Return at most the exact requested network/filesystem scope, for this
      // turn only. No persistent rules or hidden session-wide approvals.
      permissions = {};
      if (source.network !== undefined) permissions.network = clone(source.network);
      if (source.fileSystem !== undefined) permissions.fileSystem = clone(source.fileSystem);
      details = [params.reason, JSON.stringify(permissions, null, 2)].filter(Boolean).join('\n');
      choices = [ { value: 'accept', label: '允许本轮请求的权限' }, { value: 'decline', label: '拒绝' } ];
    } else if (message.method === 'mcpServer/elicitation/request') {
      kind = 'elicitation'; title = '工具需要补充确认';
      details = `${string(params.message)}\n此版本不代填外部登录或结构化表单。可以拒绝该请求或停止任务。`;
      choices = [{ value: 'decline', label: '拒绝这项请求' }, { value: 'cancel', label: '停止任务' }];
    } else if (message.method === 'item/tool/requestUserInput' || message.method === 'tool/requestUserInput') {
      kind = 'user_input'; title = 'Codex 需要补充信息';
      details = (Array.isArray(params.questions) ? params.questions : []).map((question) => string(question?.question)).join('\n') +
        '\n当前面板尚不支持该结构化问答。停止后可以在任务文本中补充这些信息，再继续本会话。';
      choices = [{ value: 'cancel', label: '停止并补充任务' }];
    } else {
      this.client?.respondError(message.id).catch(() => {});
      this.state.error = `Codex 请求了当前面板不支持的交互：${string(message.method, 160)}。`;
      this._touch();
      return;
    }
    if (typeof details === 'string' && details.length > MAX_APPROVAL_DETAILS) {
      details = details.slice(0, MAX_APPROVAL_DETAILS) + '\n\n此请求太长，无法在当前面板完整展示；只提供拒绝或停止，避免批准未展示的范围。';
      choices = choices.filter((choice) => choice.value !== 'accept');
    }
    const requestId = `approval-${++this.approvalSequence}`;
    this.pendingApprovals.set(requestId, {
      rpcId: message.id, threadId: params.threadId, turnId: params.turnId || this.state.turnId,
      kind, permissions, responding: false,
      public: { requestId, kind, title, details: string(details, MAX_APPROVAL_DETAILS + 200), choices: clone(choices) },
    });
    this.state.status = 'needs_input';
    this.state.activity = { kind: 'approval', label: '等待你的决定' };
    this._touch();
  }

  _refreshApprovalStatus() {
    if (!ACTIVE.has(this.state.status)) return;
    this.state.status = this.pendingApprovals.size ? 'needs_input' : 'running';
    this.state.activity = this.pendingApprovals.size
      ? { kind: 'approval', label: '等待你的决定' }
      : { kind: 'running', label: 'Codex 正在工作' };
  }

  async approve({ requestId, decision } = {}) {
    if (typeof requestId !== 'string' || typeof decision !== 'string') throw new DragonError('审批参数无效。', 'INVALID_APPROVAL');
    const entry = this.pendingApprovals.get(requestId);
    if (!entry || entry.responding || !ACTIVE.has(this.state.status) || entry.threadId !== this.state.threadId || entry.turnId !== this.state.turnId) {
      throw new DragonError('这个审批已经结束或不属于当前任务。', 'STALE_APPROVAL');
    }
    if (!entry.public.choices.some((choice) => choice.value === decision)) {
      throw new DragonError('审批选项无效；不能扩大本次请求的授权范围。', 'INVALID_APPROVAL');
    }
    entry.responding = true;
    try {
      if (entry.kind === 'command' || entry.kind === 'file') {
        await this.client.respond(entry.rpcId, { decision });
      } else if (entry.kind === 'permissions') {
        await this.client.respond(entry.rpcId, { permissions: decision === 'accept' ? entry.permissions : {}, scope: 'turn' });
      } else if (entry.kind === 'elicitation') {
        await this.client.respond(entry.rpcId, { action: decision, content: null });
      } else {
        // A user-input request has no cancel response in the protocol. Only an
        // explicit user action interrupts it; no answer is invented.
        await this.client.respondError(entry.rpcId, 'The user cancelled this question to revise the task.', -32800);
      }
      this.pendingApprovals.delete(requestId);
      this._refreshApprovalStatus();
      if (decision === 'cancel') await this.interrupt();
      this._touch();
      return this.snapshot();
    } catch (error) {
      entry.responding = false;
      this.state.error = publicError(error);
      this._touch();
      throw error;
    }
  }

  async interrupt() {
    if (this.interrupting) return this.snapshot();
    if (this.pendingTurn || !this.state.turnId) {
      throw new DragonError('正在等待 Codex 返回任务编号；稍后再停止。', 'TURN_STARTING');
    }
    if (!ACTIVE.has(this.state.status)) return this.snapshot();
    if (this.state.connection !== 'connected') throw new DragonError('Codex 已断线，无法确认任务是否停止。', 'NOT_CONNECTED');
    this.interrupting = true;
    try {
      await this.client.request('turn/interrupt', { threadId: this.state.threadId, turnId: this.state.turnId });
      // Only a matching turn/completed notification confirms interruption.
      if (ACTIVE.has(this.state.status)) this.state.activity = { kind: 'interrupting', label: '正在等待 Codex 停止' };
      this._touch();
      return this.snapshot();
    } catch (error) {
      this.state.error = publicError(error);
      this._touch();
      throw error;
    } finally {
      this.interrupting = false;
    }
  }

  async close() {
    if (this.closing) return;
    this.closing = true;
    const client = this.client;
    if (client && ACTIVE.has(this.state.status) && this.state.threadId && this.state.turnId) {
      try {
        await client.request('turn/interrupt', { threadId: this.state.threadId, turnId: this.state.turnId }, { timeoutMs: 2_000 });
      } catch { /* Closing cannot claim that an unconfirmed task finished. */ }
    }
    this.generation++;
    await client?.close();
    this.pendingApprovals.clear();
    this.earlyEvents = [];
    this.pendingTurn = false;
    if (ACTIVE.has(this.state.status)) {
      this.state.status = 'failed';
      this.state.error = '连接已关闭，面板不再跟踪此任务。';
    }
    this.state.connection = 'disconnected';
    this.state.activity = null;
    this._touch();
  }
}
