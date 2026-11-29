// Canlı sağlayıcı paneli (src/provider-live.js) — sahibi: Ural Şenyılmaz.
// Canlı hesap kabuğu (U.accounts) ve U.api burada sahtedir; gerçek API çağrılmaz.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { JSDOM } = require('jsdom');

const source = readFileSync(resolve(__dirname, '..', 'src', 'provider-live.js'), 'utf8');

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
      const r = Object.entries(responses).find(([k]) => new RegExp('^' + k + '$').test(key))?.[1];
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
  const view = w.UKUS.accounts.views.find(v => v.id === 'provider');
  const values = el => JSON.parse(JSON.stringify(Object.fromEntries(new w.FormData(el))));
  return { w, calls, view, values, app, close: () => w.close() };
}

const pending = code => Object.assign(new Error(`Bu özellik henüz yazılmadı (${code}).`), { status: 501, code });
const provider = { kind: 'provider', id: '2', name: 'OpenAI', email: 'partners@openai.example.com' };
const base = (extra = {}) => ({
  'GET /api/provider': { id: 2, name: 'OpenAI', email: 'p@example.com', maxInstances: 6, running: 1 },
  'GET /api/provider/models': [{ id: 3, name: 'GPT-4o', isActive: true, running: 1 }, { id: 9, name: 'Old', isActive: false, running: 0 }],
  'GET /api/provider/stats': [{ modelId: 3, modelName: 'GPT-4o', isActive: true, requests: 5, success: 2, errors: 1, cancelled: 1, running: 1,
    successRate: '0.5000', inputTokens: 110, outputTokens: 55, cacheHitTokens: 20, revenue: '0.50000000' }],
  ...extra
});

test('does nothing without the live account shell', () => {
  const dom = new JSDOM('', { runScripts: 'outside-only' });
  dom.window.UKUS = {};
  dom.window.eval(source);
  assert.equal(dom.window.UKUS.accounts, undefined);
  dom.window.close();
});

test('panel is for provider accounts only', t => {
  const s = setup(base());
  t.after(s.close);
  assert.equal(s.view.visible(provider), true);
  for (const kind of ['individual', 'organization', 'admin']) assert.equal(s.view.visible({ kind }), false, kind);
  assert.equal(s.view.visible({ ...provider, mustChangePassword: true }), false);
});

test('shows capacity, own models and aggregate stats without customer data', async t => {
  const s = setup(base());
  t.after(s.close);
  await s.view.open(provider);
  assert.match(s.app().querySelector('[data-capacity]').textContent, /1 çalışan \/ 6 eşzamanlı/);
  assert.match(s.app().querySelector('[data-model="9"]').textContent, /Yayında değil.*Yayına al/);
  assert.match(s.app().querySelector('[data-stat="3"]').textContent, /GPT-4o.*5.*50\.0%.*1 \/ 1.*110 \/ 55.*20.*\$0\.5000/);
  assert.match(s.calls.find(c => c.path.startsWith('/api/provider/stats')).path, /period=\d{4}-\d{2}$/);
  assert.doesNotMatch(s.app().textContent, /müşteri:|proje:|anahtar:/i);
});

test('capacity, toggle, new model and new price go to the API', async t => {
  const s = setup(base({
    'PATCH /api/provider': {}, 'PATCH /api/provider/models/\\d+': body => ({ id: 3, name: 'GPT-4o', isActive: body.isActive }),
    'POST /api/provider/models': body => ({ id: 12, priceId: 40, name: body.name }),
    'GET /api/provider/models/\\d+/prices': [{ id: 4, inputPrice: '5', outputPrice: '15', cacheHitPrice: '2.5', validFrom: '2026-06-30T21:00:00' },
      { id: 5, inputPrice: '2.5', outputPrice: '10', cacheHitPrice: '1.25', validFrom: '2026-09-30T21:00:00' },
      { id: 6, inputPrice: '2', outputPrice: '8', cacheHitPrice: '1', validFrom: '2099-01-01T00:00:00' }],
    'POST /api/provider/models/\\d+/prices': () => ({ id: 41 })
  }));
  t.after(s.close);
  await s.view.open(provider);
  const submit = async (op, extra = {}, index = 0) => {
    const f = s.app().querySelectorAll(`form[data-op="${op}"]`)[index];
    await s.view.submit({ ...s.values(f), ...extra }, provider, f);
  };
  await submit('capacity', { maxInstances: '8' });
  assert.deepEqual(s.calls.find(c => c.method === 'PATCH' && c.path === '/api/provider').body, { maxInstances: 8 });
  await submit('toggle');
  assert.deepEqual(s.calls.find(c => c.path === '/api/provider/models/3' && c.method === 'PATCH').body, { isActive: false });
  assert.match(s.app().querySelector('[role="status"]').textContent, /yayından kaldırıldı.*Geçmiş istekler değişmez/);

  await submit('prices');
  const labels = [...s.app().querySelectorAll('[data-price]')].map(r => r.lastElementChild.textContent);
  assert.deepEqual(labels, ['Geçmiş', 'Geçerli', 'Planlandı']);
  await submit('price', { inputPrice: '1', outputPrice: '2', cacheHitPrice: '0.1', validFrom: '2099-02-01T12:00' });
  const sent = s.calls.find(c => c.method === 'POST' && c.path === '/api/provider/models/3/prices').body;
  assert.equal(sent.inputPrice, '1');
  assert.match(sent.validFrom, /^2099-02-01T\d\d:00:00\.000Z$/);

  await submit('model', { name: 'GPT-5 mini', inputPrice: '0.2', outputPrice: '0.8', cacheHitPrice: '0.02' });
  assert.deepEqual(s.calls.find(c => c.method === 'POST' && c.path === '/api/provider/models').body,
    { name: 'GPT-5 mini', inputPrice: '0.2', outputPrice: '0.8', cacheHitPrice: '0.02' });
  assert.match(s.app().querySelector('[role="status"]').textContent, /GPT-5 mini eklendi/);
});

test('pending stats query (U-H3) is reported in its section only', async t => {
  const s = setup(base({ 'GET /api/provider/stats': pending('U-H3') }));
  t.after(s.close);
  await s.view.open(provider);
  assert.match(s.app().querySelector('[data-pending]').textContent, /U-H3/);
  assert.ok(s.app().querySelector('[data-models]'), 'The rest of the panel still renders');
});
