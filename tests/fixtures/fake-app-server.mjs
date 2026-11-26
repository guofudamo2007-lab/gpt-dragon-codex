// Protocol test fixture only. No model, network, filesystem task, or Codex
// account is involved. Every model name deliberately identifies it as fake.
import readline from 'node:readline';

const scenario = process.env.DRAGON_TEST_SCENARIO || 'normal';
if (scenario === 'sqlite-startup') {
  process.stderr.write('Error: failed to initialize sqlite state runtime under /private/fixture-user/secret-location: unable to open database file\n');
  process.exit(1);
}
const calls = [];
const replies = [];
let initialized = false;
let notified = false;
let threadSequence = 0;
let turnSequence = 0;
const turns = new Map();

const send = (value) => process.stdout.write(JSON.stringify(value) + '\n');
const result = (id, value) => send({ id, result: value });
const notification = (method, params) => send({ method, params });
const model = (name, efforts, isDefault = false) => ({
  id: name, model: name, displayName: `Test fixture: ${name}`,
  supportedReasoningEfforts: efforts.map((reasoningEffort) => ({ reasoningEffort, description: 'Fixture capability' })),
  defaultReasoningEffort: efforts[0], isDefault, hidden: false,
});

const input = readline.createInterface({ input: process.stdin });
input.on('close', () => process.exit(0));
input.on('line', (line) => {
  let message;
  try { message = JSON.parse(line); } catch { process.exit(20); }
  if (!message.method) { replies.push(message); return; }
  calls.push(message);
  const { id, method, params = {} } = message;
  if (method === 'initialize') {
    if (initialized) { send({ id, error: { code: -32600, message: 'Already initialized' } }); return; }
    initialized = true;
    result(id, { userAgent: 'fake-codex-test-only', platformFamily: 'unix', platformOs: 'linux' });
    return;
  }
  if (method === 'initialized') { notified = true; return; }
  if (!initialized || !notified) {
    send({ id, error: { code: -32000, message: 'Handshake was not completed' } });
    return;
  }
  if (method === 'account/read') {
    if (scenario === 'no-auth') result(id, { account: null, requiresOpenaiAuth: true });
    else result(id, { account: { type: 'chatgpt', email: 'fixture-secret@example.invalid', chatgptAccountId: 'fixture-private-id' }, requiresOpenaiAuth: true });
  } else if (method === 'model/list') {
    if (scenario === 'cursor-loop') {
      result(id, { data: [model('fake-model-a', ['low', 'high'], true)], nextCursor: 'repeat' });
    } else if (!params.cursor) {
      result(id, { data: [model('fake-model-a', ['low', 'high'], true)], nextCursor: 'page-two' });
    } else {
      result(id, { data: [model('fake-model-b', ['medium']), model('fake-model-no-effort', [])], nextCursor: null });
    }
  } else if (method === 'thread/start') {
    const threadId = `owned-thread-${++threadSequence}`;
    notification('thread/started', { thread: { id: threadId } });
    result(id, {
      thread: { id: threadId }, model: params.model, modelProvider: 'openai', cwd: params.cwd,
      approvalPolicy: 'on-request', approvalsReviewer: 'user',
      sandbox: { type: scenario === 'unsafe-sandbox' ? 'dangerFullAccess' : 'workspaceWrite', networkAccess: false },
    });
  } else if (method === 'turn/start') {
    const turn = { id: `turn-${++turnSequence}`, status: 'inProgress', items: [], error: null };
    turns.set(params.threadId, turn);
    if (scenario === 'start-timeout') {
      notification('turn/started', { threadId: params.threadId, turn });
      return;
    }
    if (scenario === 'events-before-response') {
      notification('turn/started', { threadId: params.threadId, turn });
      notification('item/agentMessage/delta', { threadId: params.threadId, turnId: turn.id, itemId: 'answer', delta: '早到的文本' });
      notification('turn/completed', { threadId: params.threadId, turn: { ...turn, status: 'completed', items: [{ id: 'answer', type: 'agentMessage', text: '最终文本' }] } });
      result(id, { turn });
    } else {
      result(id, { turn });
      notification('turn/started', { threadId: params.threadId, turn });
    }
  } else if (method === 'turn/interrupt') {
    const turn = turns.get(params.threadId);
    result(id, {});
    if (turn?.id === params.turnId) {
      notification('turn/completed', { threadId: params.threadId, turn: { ...turn, status: 'interrupted' } });
    }
  } else if (method === 'test/notify') {
    notification(params.method, params.params);
    result(id, {});
  } else if (method === 'test/serverRequest') {
    send({ id: params.id, method: params.method, params: params.params });
    result(id, {});
  } else if (method === 'test/calls') {
    result(id, calls);
  } else if (method === 'test/replies') {
    result(id, replies);
  } else if (method === 'test/echo') {
    result(id, params);
  } else if (method === 'test/late') {
    setTimeout(() => result(id, { late: true }), params.delay || 100);
  } else if (method === 'test/exit') {
    process.exit(7);
  } else if (method === 'test/malformed') {
    process.stdout.write('This is deliberately not JSON.\n');
  } else if (method === 'test/splitUnicode') {
    const payload = Buffer.from(JSON.stringify({ id, result: { text: '龙娘已连接 🐉' } }) + '\n');
    const splitAt = payload.indexOf(Buffer.from('龙')) + 1;
    process.stdout.write(payload.subarray(0, splitAt));
    setTimeout(() => process.stdout.write(payload.subarray(splitAt)), 5);
  } else if (method === 'test/rpcError') {
    send({ id, error: { code: -32099, message: 'Expected test error', data: { fixture: true } } });
  } else if (method === 'test/hang') {
    // Deliberately no response: this is a timeout test.
  } else {
    send({ id, error: { code: -32601, message: `Unsupported fixture method ${method}` } });
  }
});
