// Shared jsdom fixture. Loads every script listed in index.html, in order, so a new
// module only needs a <script> tag to be covered by the tests.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');

const root = resolve(__dirname, '..', '..');
const html = readFileSync(resolve(root, 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map(m => readFileSync(resolve(root, m[1]), 'utf8'));

function fixture(t, { storedTheme, storageUnavailable = false, before } = {}) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', error => errors.push(error));
  const dom = new JSDOM(html, {
    url: 'http://localhost:3000/', runScripts: 'outside-only', virtualConsole
  });
  const w = dom.window;
  if (storedTheme) w.localStorage.setItem('ukus-ai-theme', storedTheme);
  if (storageUnavailable) Object.defineProperty(w, 'localStorage', { get() { throw new Error('Storage unavailable'); } });
  const intervals = new Map();
  let nextId = 0, copied = '', download = null;
  w.setInterval = fn => { intervals.set(++nextId, fn); return nextId; };
  w.clearInterval = id => intervals.delete(id);
  w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  w.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
  Object.defineProperty(w.navigator, 'clipboard', { value: { writeText: async s => { copied = s; } } });
  w.URL.createObjectURL = () => 'blob:demo-test';
  w.URL.revokeObjectURL = () => {};
  w.HTMLAnchorElement.prototype.click = function () { download = this.download; };
  if (before) before(w);   // ör. sahte fetch: sayfa betikleri yüklenmeden önce
  for (const script of scripts) w.eval(script);
  t.after(() => { dom.window.close(); assert.deepEqual(errors, [], 'No DOM runtime errors'); });
  const q = selector => {
    const element = w.document.querySelector(selector);
    assert.ok(element, `Expected element: ${selector}`);
    return element;
  };
  const click = selector => q(selector).click();
  const fill = (selector, value, event = 'input') => {
    const element = q(selector); element.value = value;
    element.dispatchEvent(new w.Event(event, { bubbles: true }));
  };
  const submit = selector => {
    const f = q(selector); assert.equal(f.checkValidity(), true, 'Form is valid');
    f.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  };
  const finishStream = () => {
    let ticks = 0;
    while (intervals.size && ticks++ < 500) for (const fn of [...intervals.values()]) fn();
    assert.ok(ticks < 500, 'Stream finishes');
  };
  return { w, q, click, fill, submit, finishStream, copied: () => copied, download: () => download };
}

module.exports = { fixture };
