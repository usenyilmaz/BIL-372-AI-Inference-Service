// Canlı çalışma alanı (src/inference-live.js) — sahibi: Ural Şenyılmaz.
// Canlı hesap kabuğu (U.accounts), U.api ve fetch burada sahtedir; gerçek API ya da model çağrılmaz.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { JSDOM } = require('jsdom');

const source = readFileSync(resolve(__dirname, '..', 'src', 'inference-live.js'), 'utf8');
const MODELS = [
  { id: 1, name: 'Claude Sonnet', providerName: 'Anthropic' },
  { id: 3, name: 'GPT-4o', providerName: 'OpenAI' }
];
const sse = events => events.map(([name, data]) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`).join('');

/* Bir yanıt gövdesini istenen parçalara bölerek akıtır (olay sınırları parçaların ortasına düşebilir). */
function streamOf(text, pieces = 3) {
  const bytes = new TextEncoder().encode(text);
  const size = Math.ceil(bytes.length / pieces);
  let at = 0;
  return new ReadableStream({ pull(c) { if (at >= bytes.length) return c.close(); c.enqueue(bytes.slice(at, at += size)); } });
}

function setup({ models = MODELS, respond }) {
  const dom = new JSDOM('<div id="app"></div>', { url: 'http://localhost:3000/', runScripts: 'outside-only' });
  const w = dom.window;
  const app = () => w.document.querySelector('#app');
  const escape = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const sent = [];
  w.TextDecoder = TextDecoder;
  w.fetch = async (path, options) => {
    sent.push({ path, method: options.method, headers: options.headers, body: JSON.parse(options.body) });
    return respond(options);
  };
  w.UKUS = {
    escape,
    api: async path => {
      if (path === '/api/inference/config') return { beta: true, servedModel: 'qwen3-0.6b', slots: 2, availableSlots: 2 };
      if (path !== '/api/models') throw Object.assign(new Error('unexpected'), { status: 500 });
      if (models instanceof Error) throw models;
      return models;
    },
    accounts: {
      views: [], safe: escape, back: '<button data-live-click="home">Hesaba dön</button>',
      draw: (title, content) => { app().innerHTML = `<h1>${escape(title)}</h1>${content}<p role="status"></p>`; },
      notice: message => { app().querySelector('[role="status"]').textContent = message; }
    }
  };
  w.eval(source);
  const view = w.UKUS.accounts.views.find(v => v.id === 'workspace');
  return { w, app, view, sent, close: () => w.close() };
}

const user = { kind: 'individual', name: 'Demo', email: 'u@example.com' };

test('does nothing without the live account shell', () => {
  const dom = new JSDOM('', { runScripts: 'outside-only' });
  dom.window.UKUS = {};
  dom.window.eval(source);
  assert.equal(dom.window.UKUS.inferenceLive, undefined);
  dom.window.close();
});

test('workspace is for customer accounts only', t => {
  const s = setup({ respond: () => null });
  t.after(s.close);
  assert.equal(s.view.visible(user), true);
  assert.equal(s.view.visible({ kind: 'organization', role: 'viewer' }), true);
  assert.equal(s.view.visible({ kind: 'provider' }), false);
  assert.equal(s.view.visible({ kind: 'individual', mustChangePassword: true }), false);
});

test('a message streams in, shows the serving model and the real tokens and cost', async t => {
  const body = sse([['start', { requestId: '41', servedModel: 'qwen3-0.6b' }], ['delta', { text: 'Mer' }], ['delta', { text: 'haba' }],
    ['done', { requestId: '41', status: 'success', inputTokens: 12, outputTokens: 5, cacheHitTokens: 4, cost: '0.00012000' }]]);
  const s = setup({ respond: () => ({ ok: true, status: 200, body: streamOf(body, 4) }) });
  t.after(s.close);
  await s.view.open(user);
  assert.match(s.app().querySelector('[data-beta]').textContent, /bütün modeller qwen3-0\.6b modeline yönlendirilir/);
  const code = s.app().querySelector('[data-api-sample] pre').textContent;
  assert.match(code, /base_url="http:\/\/localhost:3000\/v1"/);
  assert.match(code, /model="Claude Sonnet"/);
  assert.doesNotMatch(code, /uk_[A-Za-z0-9]/, 'No real key in the sample');
  assert.deepEqual([...s.app().querySelectorAll('select[name="modelId"] option')].map(o => o.textContent), ['Claude Sonnet · Anthropic', 'GPT-4o · OpenAI']);
  await s.view.submit({ modelId: '3', prompt: '  Selam  ' }, user);
  const call = s.sent[0];
  assert.equal(call.path, '/api/inference');
  assert.equal(call.headers['X-UKUS-Request'], '1');
  assert.equal(call.body.modelId, 3);
  assert.deepEqual(call.body.messages, [{ role: 'user', content: 'Selam' }]);
  assert.match(call.body.idempotencyKey, /^[A-Za-z0-9_-]{8,128}$/);
  const reply = s.app().querySelector('[data-role="assistant"]');
  assert.match(reply.textContent, /GPT-4o · yanıtlayan: qwen3-0\.6b/);
  assert.match(reply.querySelector('.message-content').textContent, /^Merhaba$/);
  assert.match(reply.querySelector('[data-stats]').textContent, /12 giriş.*5 çıkış.*4 cache hit.*\$0\.000120/);
  assert.equal(s.w.UKUS.inferenceLive.lastResult().requestId, '41');
});

test('the next message sends the conversation so far', async t => {
  let n = 0;
  const s = setup({ respond: () => ({ ok: true, status: 200, body: streamOf(sse([['delta', { text: `yanıt ${++n}` }],
    ['done', { requestId: String(n), status: 'success', inputTokens: 1, outputTokens: 1, cacheHitTokens: 0, cost: '0' }]])) }) });
  t.after(s.close);
  await s.view.open(user);
  await s.view.submit({ modelId: '1', prompt: 'bir' }, user);
  await s.view.submit({ modelId: '1', prompt: 'iki' }, user);
  assert.deepEqual(s.sent[1].body.messages, [{ role: 'user', content: 'bir' }, { role: 'assistant', content: 'yanıt 1' }, { role: 'user', content: 'iki' }]);
});

test('a refusal before streaming (no credit) is shown on the reply', async t => {
  const s = setup({ respond: () => ({ ok: false, status: 402, json: async () => ({ error: 'insufficient_credit', code: 45113, message: 'Yetersiz bakiye.' }) }) });
  t.after(s.close);
  await s.view.open(user);
  await s.view.submit({ modelId: '1', prompt: 'selam' }, user);
  assert.match(s.app().querySelector('[data-error]').textContent, /Yetersiz bakiye/);
});

test('a model server error event is shown and the failed reply is not sent back as history', async t => {
  let first = true;
  const s = setup({ respond: () => ({ ok: true, status: 200, body: streamOf(first ? (first = false, sse([['start', { requestId: '7', servedModel: 'qwen3-0.6b' }],
    ['error', { requestId: '7', error: 'llm_unavailable', message: 'Model sunucusuna ulaşılamıyor.' }]])) : sse([])) }) });
  t.after(s.close);
  await s.view.open(user);
  await s.view.submit({ modelId: '1', prompt: 'selam' }, user);
  assert.match(s.app().querySelector('[data-error]').textContent, /ulaşılamıyor/);
  await s.view.submit({ modelId: '1', prompt: 'tekrar' }, user);
  assert.deepEqual(s.sent[1].body.messages, [{ role: 'user', content: 'selam' }, { role: 'user', content: 'tekrar' }]);
});

test('stop aborts the request and says it was not charged', async t => {
  const s = setup({ respond: options => new Promise((_, reject) => options.signal.addEventListener('abort', () =>
    reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))) });
  t.after(s.close);
  await s.view.open(user);
  const sending = s.view.submit({ modelId: '1', prompt: 'uzun bir soru' }, user);
  const stop = s.app().querySelector('[data-workspace-stop]');
  assert.equal(stop.hidden, false);
  stop.click();
  await sending;
  assert.match(s.app().querySelector('[data-error]').textContent, /durduruldu.*ücretlendirilmedi/);
  assert.equal(stop.hidden, true);
});

test('a pending catalog query (U-H1) is reported instead of the workspace', async t => {
  const s = setup({ models: Object.assign(new Error('Bu özellik henüz yazılmadı (U-H1).'), { status: 501, code: 'U-H1' }), respond: () => null });
  t.after(s.close);
  await s.view.open(user);
  assert.match(s.app().textContent, /henüz yazılmadı \(U-H1\)/);
  assert.equal(s.app().querySelector('form'), null);
});
