// Canlı MCP bağlantıları ekranı (src/mcp-live.js) — sahibi: Ural Şenyılmaz.
// Canlı hesap kabuğu (U.accounts) ve U.api burada sahtedir; gerçek API çağrılmaz.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { JSDOM } = require('jsdom');

const source = readFileSync(resolve(__dirname, '..', 'src', 'mcp-live.js'), 'utf8');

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
  const view = w.UKUS.accounts.views.find(v => v.id === 'mcp');
  const values = el => JSON.parse(JSON.stringify(Object.fromEntries(new w.FormData(el))));
  return { w, calls, view, values, app, close: () => w.close() };
}

const items = [{ id: 1, projectId: 1, projectName: 'inference-service', name: 'Documentation', serverUrl: 'https://docs.example.com/mcp', isEnabled: true }];
const admin = { kind: 'organization', id: '1', role: 'admin' };
const viewer = { kind: 'organization', id: '5', role: 'viewer' };

test('does nothing without the live account shell', () => {
  const dom = new JSDOM('', { runScripts: 'outside-only' });
  dom.window.UKUS = {};
  dom.window.eval(source);
  assert.equal(dom.window.UKUS.accounts, undefined);
  dom.window.close();
});

test('lists connections; viewers only read', async t => {
  const s = setup({ 'GET /api/mcp': items, 'GET /api/projects': [{ id: 1, name: 'inference-service' }] });
  t.after(s.close);
  assert.equal(s.view.visible({ kind: 'provider' }), false);
  await s.view.open(viewer);
  assert.match(s.app().querySelector('[data-connection="1"]').textContent, /Documentation.*inference-service.*docs\.example\.com.*Açık/);
  assert.equal(s.app().querySelector('form'), null);
  assert.match(s.app().textContent, /Görüntüleyici rolü bağlantı ekleyemez/);
});

test('add, switch off, edit and delete go to the API', async t => {
  const s = setup({
    'GET /api/mcp': items, 'GET /api/projects': [{ id: 1, name: 'inference-service' }],
    'POST /api/mcp': body => ({ id: 7, ...body, isEnabled: true }),
    'PATCH /api/mcp/\\d+': body => ({ ...items[0], ...body }),
    'DELETE /api/mcp/\\d+': () => undefined
  });
  t.after(s.close);
  await s.view.open(admin);
  const submit = async (op, extra = {}) => {
    const f = s.app().querySelector(`form[data-op="${op}"]`);
    await s.view.submit({ ...s.values(f), ...extra }, admin, f);
  };
  await submit('add', { name: 'Files', serverUrl: 'https://files.example.com/mcp' });
  assert.deepEqual(s.calls.find(c => c.method === 'POST').body, { projectId: 1, name: 'Files', serverUrl: 'https://files.example.com/mcp' });
  await submit('toggle');
  assert.deepEqual(s.calls.find(c => c.method === 'PATCH').body, { isEnabled: false });
  assert.match(s.app().querySelector('[role="status"]').textContent, /kapatıldı/);
  await submit('edit');
  await submit('save', { name: 'Docs v2', serverUrl: 'https://docs.example.com/v2' });
  assert.deepEqual(s.calls.filter(c => c.method === 'PATCH').at(-1).body, { name: 'Docs v2', serverUrl: 'https://docs.example.com/v2' });
  await submit('delete');
  assert.equal(s.calls.find(c => c.method === 'DELETE').path, '/api/mcp/1');
});

test('an address with credentials is stopped before the request', async t => {
  const s = setup({ 'GET /api/mcp': [], 'GET /api/projects': [{ id: 1, name: 'p' }] });
  t.after(s.close);
  await s.view.open(admin);
  const f = s.app().querySelector('form[data-op="add"]');
  for (const url of ['https://user:pw@example.com/mcp', 'https://example.com/mcp?token=abc', 'ftp://example.com']) {
    await s.view.submit({ ...s.values(f), name: 'x', serverUrl: url }, admin, f);
    assert.match(s.app().querySelector('[role="status"]').textContent, /kullanıcı adı, parola ya da token/);
  }
  assert.equal(s.calls.filter(c => c.method === 'POST').length, 0);
});
