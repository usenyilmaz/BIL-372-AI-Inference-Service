// Statik sitenin (GitHub Pages) bu bilgisayardaki sunucuyu kullanması — sahibi: Ural Şenyılmaz.
// fetch sahtedir: /api/health, /api/auth/signup ve /v1/chat/completions (OpenAI biçiminde akış).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fixture } = require('./helpers/fixture.cjs');

const tick = () => new Promise(r => setTimeout(r, 0));
const settle = async (n = 20) => { for (let i = 0; i < n; i++) await tick(); };
const sse = chunks => chunks.map(c => `data: ${typeof c === 'string' ? c : JSON.stringify(c)}\n\n`).join('');
function stream(text, pieces = 3) {
  const bytes = new TextEncoder().encode(text), size = Math.ceil(bytes.length / pieces);
  let at = 0;
  return new ReadableStream({ pull(c) { if (at >= bytes.length) return c.close(); c.enqueue(bytes.slice(at, at += size)); } });
}
const answer = sse([
  { choices: [{ delta: { role: 'assistant' } }] }, { choices: [{ delta: { content: 'Mer' } }] }, { choices: [{ delta: { content: 'haba' } }] },
  { choices: [{ delta: {}, finish_reason: 'stop' }], ukus: { request_id: '77', served_model: 'qwen3-0.6b', cost: '0.00012345' } },
  { choices: [], usage: { prompt_tokens: 44, completion_tokens: 12, total_tokens: 56, prompt_tokens_details: { cached_tokens: 43 } } },
  '[DONE]']);

function server({ health = { llm: 'ok', database: 'ok' }, chat } = {}) {
  const calls = [];
  const fetch = async (url, options = {}) => {
    calls.push({ url, method: options.method || 'GET', headers: options.headers || {}, body: options.body ? JSON.parse(options.body) : null, signal: options.signal });
    if (url.endsWith('/api/health')) {
      if (health instanceof Error) throw health;
      return { ok: true, status: 200, json: async () => health };
    }
    if (url.endsWith('/api/auth/signup')) return { ok: true, status: 201, json: async () => ({ apiKey: 'uk_local_test_key' }) };
    if (url.endsWith('/v1/chat/completions')) return chat ? chat(options) : { ok: true, status: 200, body: stream(answer, 4) };
    // GitHub Pages gibi: başka her yol 404 (canlı hesap kabuğu buna bakıp demo moduna geçer).
    return { ok: false, status: 404, json: async () => ({}) };
  };
  return { calls, before: w => { w.fetch = fetch; w.TextDecoder = TextDecoder; } };
}

test('without a local server the workspace stays a demo', async t => {
  const s = server({ health: new TypeError('connection refused') });
  const { q, w } = fixture(t, { before: s.before });
  await settle();
  assert.match(q('[data-local-status="unreachable"]').textContent, /Yerel sunucuya ulaşılamadı.*Demo yanıtlar gösteriliyor/);
  assert.ok(q('[data-action="find-local"]'));
  assert.equal(w.document.querySelector('[data-action="connect-local"]'), null);
  assert.ok(s.calls.some(c => c.url === 'http://127.0.0.1:3000/api/health'), 'Probed the local server');
});

test('connects once, then answers stream from the local model with real usage and cost', async t => {
  const s = server();
  const { q, click, fill, submit, w } = fixture(t, { before: s.before });
  await settle();
  click('[data-action="connect-local"]');
  await settle();
  const signup = s.calls.find(c => c.url.endsWith('/api/auth/signup'));
  assert.equal(signup.body.kind, 'organization');
  assert.match(signup.body.email, /^yerel-[a-z0-9]+@example\.test$/);
  assert.ok(signup.body.password.length >= 10);
  assert.equal(signup.headers['X-UKUS-Request'], '1');
  assert.equal(w.localStorage.getItem('ukus.localKey'), 'uk_local_test_key');
  assert.ok(q('[data-local-tag]'));
  assert.match(q('[data-local-caption]').textContent, /bu bilgisayardaki sunucudan/);

  fill('#prompt', 'Selam'); submit('#chat-form');
  await settle();
  const chat = s.calls.find(c => c.url.endsWith('/v1/chat/completions'));
  assert.equal(chat.headers.Authorization, 'Bearer uk_local_test_key');
  assert.equal(chat.body.stream, true);
  assert.deepEqual(chat.body.stream_options, { include_usage: true });
  assert.deepEqual(chat.body.messages, [{ role: 'user', content: 'Selam' }]);
  assert.equal(typeof chat.body.model, 'string');
  const reply = [...w.document.querySelectorAll('.message')].at(-1);
  assert.match(reply.querySelector('.message-content').textContent, /^Merhaba$/);
  assert.match(reply.textContent, /YEREL MODEL · qwen3-0\.6b/);
  assert.match(reply.querySelector('.message-footer').textContent, /44 giriş.*12 çıkış.*\$0\.00012/);

  click('[data-tab="trace"]');
  assert.match(q('tbody tr').textContent, /req_77/);
});

test('a refused key is forgotten; an unknown model gets a hint', async t => {
  let status = 404;
  const s = server({ chat: () => ({ ok: false, status, json: async () => ({ error: status === 401
    ? { message: 'API anahtarı geçersiz ya da iptal edilmiş.', code: 'invalid_api_key' }
    : { message: 'Model bulunamadı: Gemini Flash', code: 'model_not_found' } }) }) });
  const { q, fill, submit, w } = fixture(t, { before: w => { s.before(w); w.localStorage.setItem('ukus.localKey', 'uk_old'); } });
  await settle();
  fill('#prompt', 'bir'); submit('#chat-form'); await settle();
  assert.match([...w.document.querySelectorAll('.message-content')].at(-1).textContent, /kataloğunda yok/);
  status = 401;
  fill('#prompt', 'iki'); submit('#chat-form'); await settle();
  assert.equal(w.localStorage.getItem('ukus.localKey'), null);
  assert.ok(q('[data-action="connect-local"]'), 'Offers to connect again');
});

test('stop aborts the request to the local server', async t => {
  const s = server({ chat: options => new Promise((_, reject) => options.signal.addEventListener('abort', () =>
    reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))) });
  const { q, click, fill, submit, w } = fixture(t, { before: w => { s.before(w); w.localStorage.setItem('ukus.localKey', 'uk_k'); } });
  await settle();
  fill('#prompt', 'uzun'); submit('#chat-form'); await settle(3);
  click('[data-action="stop"]');
  await settle();
  assert.equal(s.calls.find(c => c.url.endsWith('/v1/chat/completions')).signal.aborted, true);
  assert.match([...w.document.querySelectorAll('.message-content')].at(-1).textContent, /Sunucu isteği “İptal edildi” olarak kaydetti/);
  assert.equal(w.document.querySelector('[data-action="stop"]'), null);
});
