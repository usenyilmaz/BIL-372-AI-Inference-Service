// Canlı bakiye ve faturalandırma ekranları (src/billing-live.js) — sahibi: Yavuz Selim Oktar.
// Anıl'ın canlı hesap kabuğu (U.accounts) ve U.api burada sahte olarak kurulur; gerçek API çağrılmaz.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { JSDOM } = require('jsdom');

const source = readFileSync(resolve(__dirname, '..', 'src', 'billing-live.js'), 'utf8');

function setup(responses) {
  const dom = new JSDOM('<div id="app"></div>', { url: 'http://localhost:3000/', runScripts: 'outside-only' });
  const w = dom.window;
  const calls = [];
  const app = () => w.document.querySelector('#app');
  const escape = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  w.UKUS = {
    escape,
    api: async (path, options = {}) => {
      // JSON round trip: jsdom objects come from another realm and fail strict deep equality.
      calls.push({ path, method: options.method || 'GET', body: options.body === undefined ? undefined : JSON.parse(JSON.stringify(options.body)) });
      const key = `${options.method || 'GET'} ${path.split('?')[0]}`;
      if (!(key in responses)) throw Object.assign(new Error(`unexpected ${key}`), { status: 500 });
      const r = responses[key];
      if (r instanceof Error) throw r;
      return typeof r === 'function' ? r(options.body) : r;
    },
    accounts: {
      views: [],
      safe: escape,
      back: '<button data-live-click="home">Hesaba dön</button>',
      input: (label, name, type = 'text', attrs = '') => `<label class="field">${label}<input name="${name}" type="${type}" ${attrs} required></label>`,
      draw: (title, content) => { app().innerHTML = `<h1>${escape(title)}</h1>${content}<p role="status"></p>`; },
      notice: message => { app().querySelector('[role="status"]').textContent = message; }
    }
  };
  w.eval(source);
  const view = id => w.UKUS.accounts.views.find(v => v.id === id);
  const values = selector => JSON.parse(JSON.stringify(Object.fromEntries(new w.FormData(w.document.querySelector(selector)))));
  return { w, calls, view, values, app, close: () => w.close() };
}


test('does nothing without the live account shell', () => {
  const dom = new JSDOM('', { runScripts: 'outside-only' });
  dom.window.UKUS = {};
  dom.window.eval(source);
  assert.equal(dom.window.UKUS.accounts, undefined);
  dom.window.close();
});

test('individual balance: shows credit, tops up once per form and lists history', async t => {
  let available = '1.25000000';
  const s = setup({
    'GET /api/balance': () => ({ available, currency: 'USD' }),
    'GET /api/balance/history': () => [{ at: '2026-11-30T09:00:00Z', kind: 'topup', amount: '5.00000000', requests: 0 },
      { at: '2026-11-29T00:00:00Z', kind: 'usage', amount: '-0.25000000', requests: 3 }],
    'POST /api/balance/topups': body => { available = '6.25000000'; return { invoiceId: '9', paymentStatus: 'success', replayed: false, available }; }
  });
  t.after(s.close);
  const user = { kind: 'individual', name: 'Demo', email: 'u@example.com' };
  assert.equal(s.view('balance').visible(user), true);
  assert.equal(s.view('balance').visible({ kind: 'organization' }), false);
  assert.equal(s.view('billing').visible(user), false);
  await s.view('balance').open(user);
  assert.match(s.app().querySelector('[data-balance]').textContent, /\$1\.2500/);
  assert.match(s.app().textContent, /Kullanım \(3 istek\)/);
  assert.equal(s.app().querySelectorAll('[data-balance-row]').length, 2);
  assert.match(s.app().textContent, /Kullanım faturası kesilmez/);
  const form = s.values('[data-op="topup"]');
  assert.match(form.reference, /^[A-Za-z0-9_-]{8,128}$/);
  await s.view('balance').submit({ ...form, amount: '5' }, user, s.app().querySelector('form'));
  assert.deepEqual(s.calls.find(c => c.method === 'POST').body, { amount: '5', method: 'saved', reference: form.reference });
  assert.match(s.app().querySelector('[data-balance]').textContent, /\$6\.2500/);
  assert.match(s.app().querySelector('[role="status"]').textContent, /\$5\.00 yüklendi\. Gerçek ödeme yapılmadı/);
  assert.notEqual(s.values('[data-op="topup"]').reference, form.reference, 'A new form gets a new reference');
});

test('failed and replayed top-ups say so', async t => {
  let outcome = { invoiceId: '1', paymentStatus: 'failed', replayed: false, available: '0' };
  const s = setup({ 'GET /api/balance': { available: '0' }, 'GET /api/balance/history': [], 'POST /api/balance/topups': () => outcome });
  t.after(s.close);
  const user = { kind: 'individual' };
  await s.view('balance').open(user);
  assert.match(s.app().textContent, /Henüz hareket yok/);
  await s.view('balance').submit({ amount: '2', method: 'fail', reference: 'abcdefgh' }, user);
  assert.match(s.app().querySelector('[role="status"]').textContent, /başarısız/);
  outcome = { invoiceId: '1', paymentStatus: 'success', replayed: true, available: '2' };
  await s.view('balance').submit({ amount: '2', method: 'saved', reference: 'abcdefgh' }, user);
  assert.match(s.app().querySelector('[role="status"]').textContent, /zaten işlendi/);
});

const subscription = {
  current: { id: 2, plan: 'Team', startedAt: '2026-08-31T21:00:00Z', endedAt: null },
  history: [{ id: 2, plan: 'Team', startedAt: '2026-08-31T21:00:00Z', endedAt: null },
            { id: 1, plan: 'Developer', startedAt: '2026-06-30T21:00:00Z', endedAt: '2026-08-31T21:00:00Z' }],
  discounts: [{ id: 1, name: 'Öğrenci indirimi', rate: '10.00', validFrom: '2026-06-30T21:00:00Z', validTo: null, state: 'active' },
              { id: 2, name: 'Lansman indirimi', rate: '5.00', validFrom: '2026-06-30T21:00:00Z', validTo: '2026-09-30T21:00:00Z', state: 'expired' }],
  appliedRate: '10.00'
};
const catalog = [{ id: 1, name: 'Öğrenci indirimi', rate: '10.00', state: 'active' }, { id: 2, name: 'Lansman indirimi', rate: '5.00', state: 'expired' },
                 { id: 3, name: 'Akademik ortaklık', rate: '15.00', state: 'active' }];
const invoices = [{ id: '7', period: '2026-10', total: '0.01890000', paid: '0.00000000', remaining: '0.01890000', status: 'open' },
                  { id: '1', period: '2026-08', total: '0.01021486', paid: '0.01021486', remaining: '0.00000000', status: 'paid' }];

test('organization admin manages plan and discounts and pays open invoices', async t => {
  const s = setup({
    'GET /api/subscription': subscription, 'GET /api/discounts': catalog, 'GET /api/invoices': invoices,
    'POST /api/subscription': { subscriptionId: '3', changed: true },
    'POST /api/subscription/discounts': undefined, 'DELETE /api/subscription/discounts/1': undefined,
    'POST /api/invoices/7/payments': { paymentId: '4', paymentStatus: 'success', invoiceStatus: 'partial', replayed: false }
  });
  t.after(s.close);
  const admin = { kind: 'organization', role: 'admin' };
  await s.view('billing').open(admin);
  const app = s.app();
  assert.match(app.querySelector('[data-plan]').textContent, /Team · uygulanan indirim %10/);
  assert.match(app.querySelector('[data-discount="2"]').textContent, /Süresi doldu/);
  assert.deepEqual([...app.querySelectorAll('[name="discountId"] option')].map(o => o.value), ['3'], 'Only unexpired, unattached discounts are offered');
  assert.ok(app.querySelector('[data-invoice-row="2026-10"] form[data-op="pay"]'), 'Open invoice can be paid');
  assert.equal(app.querySelector('[data-invoice-row="2026-08"] form'), null, 'Paid invoice has no pay form');
  assert.equal(app.querySelector('[data-invoice-row="2026-10"] [name="amount"]').value, '0.01890000');
  assert.match(app.textContent, /Developer · .* – /);

  const payForm = app.querySelector('[data-invoice-row="2026-10"] form');
  const pay = s.values('[data-invoice-row="2026-10"] form');
  await s.view('billing').submit(pay, admin, payForm);
  assert.deepEqual(s.calls.find(c => c.path === '/api/invoices/7/payments').body, { amount: '0.01890000', method: 'saved', reference: pay.reference });
  assert.match(s.app().querySelector('[role="status"]').textContent, /Kısmen ödendi.*Gerçek ödeme yapılmadı/);

  await s.view('billing').submit({ plan: 'Enterprise' }, admin, s.app().querySelector('[data-op="plan"]'));
  assert.deepEqual(s.calls.find(c => c.path === '/api/subscription' && c.method === 'POST').body, { plan: 'Enterprise' });
  await s.view('billing').submit({ discountId: '3' }, admin, s.app().querySelector('[data-op="attach"]'));
  assert.deepEqual(s.calls.find(c => c.path === '/api/subscription/discounts').body, { discountId: 3 });
  await s.view('billing').submit({ discountId: '1' }, admin, s.app().querySelector('[data-op="detach"]'));
  assert.ok(s.calls.some(c => c.method === 'DELETE' && c.path === '/api/subscription/discounts/1'));
});

test('organization members without admin role only read invoices', async t => {
  const s = setup({ 'GET /api/subscription': subscription, 'GET /api/invoices': () => [{ id: '4', period: '2026-11', total: '12.00000000', paid: '0.00000000',
    remaining: '12.00000000', status: 'open' }] });
  t.after(s.close);
  await s.view('billing').open({ kind: 'organization', role: 'viewer' });
  assert.equal(s.app().querySelector('form'), null, 'No write forms for non-admins');
  assert.ok(!s.calls.some(c => c.path === '/api/discounts'), 'Catalog is only loaded for admins');
  assert.ok(s.app().querySelector('[data-invoice-row="2026-11"]'));
});
