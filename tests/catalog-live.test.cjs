// Canlı Modeller, API anahtarları ve İstek kayıtları ekranları (src/catalog-live.js) — sahibi: Ural Şenyılmaz.
// Canlı hesap kabuğu (U.accounts) ve U.api burada sahtedir; gerçek API çağrılmaz.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { JSDOM } = require('jsdom');

const source = readFileSync(resolve(__dirname, '..', 'src', 'catalog-live.js'), 'utf8');

function setup(responses) {
  const dom = new JSDOM('<div id="app"></div>', { url: 'http://localhost:3000/', runScripts: 'outside-only' });
  const w = dom.window;
  const calls = [];
  const app = () => w.document.querySelector('#app');
  const escape = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  w.UKUS = {
    escape,
    api: async (path, options = {}) => {
      calls.push({ path, method: options.method || 'GET', body: options.body === undefined ? undefined : JSON.parse(JSON.stringify(options.body)) });
      const key = `${options.method || 'GET'} ${path.split('?')[0]}`;
      const r = key in responses ? responses[key] : Object.entries(responses).find(([k]) => new RegExp('^' + k + '$').test(key))?.[1];
      if (r === undefined) throw Object.assign(new Error(`unexpected ${key}`), { status: 500 });
      if (r instanceof Error) throw r;
      return typeof r === 'function' ? r(options.body, path) : r;
    },
    accounts: {
      views: [], safe: escape, back: '<button data-live-click="home">Hesaba dön</button>',
      input: (label, name, type = 'text', attrs = '') => `<label class="field">${label}<input name="${name}" type="${type}" ${attrs} required></label>`,
      draw: (title, content) => { app().innerHTML = `<h1>${escape(title)}</h1>${content}<p role="status"></p>`; },
      notice: message => { app().querySelector('[role="status"]').textContent = message; }
    }
  };
  w.eval(source);
  const view = id => w.UKUS.accounts.views.find(v => v.id === id);
  const values = el => JSON.parse(JSON.stringify(Object.fromEntries(new w.FormData(el))));
  return { w, calls, view, values, app, close: () => w.close() };
}

const pending = code => Object.assign(new Error(`Bu özellik henüz yazılmadı (${code}).`), { status: 501, code });
const individual = { kind: 'individual', id: '9', name: 'Demo', email: 'u@example.com' };
const developer = { kind: 'organization', id: '2', role: 'developer', name: 'Dev' };
const viewer = { kind: 'organization', id: '5', role: 'viewer', name: 'View' };

test('does nothing without the live account shell', () => {
  const dom = new JSDOM('', { runScripts: 'outside-only' });
  dom.window.UKUS = {};
  dom.window.eval(source);
  assert.equal(dom.window.UKUS.catalogLive, undefined);
  dom.window.close();
});

test('screens are for customer accounts', t => {
  const s = setup({});
  t.after(s.close);
  for (const id of ['models', 'keys', 'requests']) {
    assert.equal(s.view(id).visible(individual), true, id);
    assert.equal(s.view(id).visible({ kind: 'provider' }), false, id);
    assert.equal(s.view(id).visible({ kind: 'admin' }), false, id);
  }
});

test('models list current and next prices; a pending catalog query is reported', async t => {
  const s = setup({ 'GET /api/models': [
    { id: 1, name: 'Claude Sonnet', providerName: 'Anthropic', inputPrice: '3.00000000', outputPrice: '15.00000000', cacheHitPrice: '0.30000000', nextValidFrom: null },
    { id: 3, name: 'GPT-4o', providerName: 'OpenAI', inputPrice: '2.50000000', outputPrice: '10.00000000', cacheHitPrice: '1.25000000',
      nextInputPrice: '2.00000000', nextOutputPrice: '8.00000000', nextValidFrom: '2026-12-31T21:00:00' }] });
  t.after(s.close);
  await s.view('models').open(individual);
  const rows = [...s.app().querySelectorAll('[data-model]')].map(r => r.textContent);
  assert.match(rows[0], /Claude Sonnet.*Anthropic.*\$3\.000.*\$15\.000.*\$0\.300.*—/);
  assert.match(rows[1], /\$2\.000 \/ \$8\.000/);

  const p = setup({ 'GET /api/models': pending('U-H1') });
  t.after(p.close);
  await p.view('models').open(individual);
  assert.match(p.app().querySelector('[data-pending]').textContent, /U-H1/);
});

test('creating a key shows the plain key once, then only the hint', async t => {
  let list = [];
  const s = setup({
    'GET /api/projects': [{ id: 3, name: 'personal-sandbox' }],
    'GET /api/keys': () => list,
    'POST /api/keys': body => { list = [{ id: 11, label: body.label, hint: 'Ab9z', projectName: 'personal-sandbox', ownerUserId: null, createdAt: '2026-11-29T10:00:00', revokedAt: null }];
      return { id: 11, key: 'uk_secretvalueAb9z', hint: 'Ab9z', projectId: body.projectId, label: body.label }; }
  });
  t.after(s.close);
  await s.view('keys').open(individual);
  const form = s.app().querySelector('form[data-op="create"]');
  await s.view('keys').submit({ ...s.values(form), label: 'ci' }, individual, form);
  assert.deepEqual(s.calls.find(c => c.method === 'POST').body, { projectId: 3, label: 'ci' });
  assert.match(s.app().querySelector('[data-new-key] code').textContent, /^uk_secretvalueAb9z$/);
  assert.match(s.app().querySelector('[data-key="11"]').textContent, /uk_…Ab9z/);
  await s.view('keys').open(individual);
  assert.equal(s.app().querySelector('[data-new-key]'), null, 'The plain key is not shown again');
  assert.doesNotMatch(s.app().innerHTML, /secretvalue/);
});

test('revoke buttons follow the role rules; viewers get no create form', async t => {
  const keys = [{ id: 1, label: 'mine', hint: 'aaaa', projectName: 'p', ownerUserId: 2, createdAt: null, revokedAt: null },
    { id: 2, label: 'theirs', hint: 'bbbb', projectName: 'p', ownerUserId: 1, createdAt: null, revokedAt: null },
    { id: 3, label: 'old', hint: 'cccc', projectName: 'p', ownerUserId: 2, createdAt: null, revokedAt: '2026-11-01T00:00:00' }];
  const s = setup({ 'GET /api/projects': [{ id: 1, name: 'p' }], 'GET /api/keys': keys, 'DELETE /api/keys/\\d+': () => undefined });
  t.after(s.close);
  await s.view('keys').open(developer);
  const revokable = [...s.app().querySelectorAll('form[data-op="revoke"]')].map(f => f.elements.keyId.value);
  assert.deepEqual(revokable, ['1']);
  await s.view('keys').submit({ keyId: '1' }, developer, s.app().querySelector('form[data-op="revoke"]'));
  assert.equal(s.calls.find(c => c.method === 'DELETE').path, '/api/keys/1');
  assert.match(s.app().querySelector('[role="status"]').textContent, /iptal edildi/);

  await s.view('keys').open(viewer);
  assert.equal(s.app().querySelector('form[data-op="create"]'), null);
  assert.equal(s.app().querySelector('form[data-op="revoke"]'), null);
  assert.match(s.app().textContent, /Görüntüleyici rolü anahtar oluşturamaz/);
});

const page = (items, total = items.length, n = 1) => ({ items, total, page: n, pageSize: 20 });
const log = (id, extra = {}) => ({ id, projectName: 'p', keyLabel: 'k', modelName: 'Claude Sonnet', providerName: 'Anthropic', servedModel: 'qwen3-0.6b',
  status: 'success', errorCode: null, inputTokens: 10, outputTokens: 5, cacheHitTokens: 2, cost: '0.00012345', createdAt: '2026-10-01T10:00:00', durationMs: 1250, ...extra });

test('request log: filters and pages go to the API; rows show real tokens, model and cost', async t => {
  const s = setup({
    'GET /api/projects': [{ id: 3, name: 'personal' }],
    'GET /api/models': [{ id: 1, name: 'Claude Sonnet' }],
    'GET /api/requests': (_, path) => path.includes('page=2') ? page([log(1)], 21, 2) : page([log(21), log(20, { status: 'running', durationMs: null })], 21)
  });
  t.after(s.close);
  await s.view('requests').open(individual);
  assert.equal(s.calls.at(-1).path, '/api/requests?page=1');
  const first = s.app().querySelector('[data-request="21"]').textContent;
  assert.match(first, /Claude Sonnet.*yanıtlayan: qwen3-0\.6b.*10 \/ 5.*1250 ms.*\$0\.000123.*Başarılı/);
  assert.match(s.app().querySelector('[data-request="20"]').textContent, /—.*Çalışıyor/);
  assert.match(s.app().querySelector('[data-pager]').textContent, /Toplam 21 kayıt · sayfa 1 \/ 2/);

  const filter = s.app().querySelector('form[data-op="filter"]');
  await s.view('requests').submit({ projectId: '3', modelId: '', status: 'error', from: '2026-10-01', to: '' }, individual, filter);
  assert.equal(s.calls.at(-1).path, '/api/requests?projectId=3&status=error&from=2026-10-01&page=1');
  const next = s.app().querySelector('form[data-op="page"]');
  await s.view('requests').submit(s.values(next), individual, next);
  assert.equal(s.calls.at(-1).path, '/api/requests?projectId=3&status=error&from=2026-10-01&page=2');
});

test('request log: a pending query (U-H2) is reported; CSV escapes formulas and quotes', async t => {
  const s = setup({ 'GET /api/projects': pending('A-H3'), 'GET /api/models': pending('U-H1'), 'GET /api/requests': pending('U-H2') });
  t.after(s.close);
  await s.view('requests').open(individual);
  assert.match(s.app().querySelector('[data-pending]').textContent, /U-H2/);
  const csv = s.w.UKUS.catalogLive.csv([log(1, { keyLabel: '=HYPERLINK("x")', projectName: 'a,b' })]);
  const [header, row] = csv.split('\n');
  assert.match(header, /^id,createdAt,projectName,keyLabel,/);
  assert.ok(row.includes(`"a,b","'=HYPERLINK(""x"")"`), row);   // virgüllü alan tırnakta; formül etkisiz
});
