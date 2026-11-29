// Ortak kabuk: gezinme, komut menüsü, tema
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fixture } = require('./helpers/fixture.cjs');

test('all report screens render and navigation has no runtime errors', t => {
  const { q, click } = fixture(t);
  assert.match(q('main').textContent, /Bir fikirle başla/);
  for (const page of ['overview', 'models', 'logs', 'keys', 'mcp', 'projects', 'organization', 'billing', 'provider']) {
    click(`.sidebar [data-page="${page}"]`);
    assert.ok(q('h1').textContent.length > 5);
    assert.match(q('.demo-indicator').textContent, /Demo çalışma alanı/);
    assert.ok(q('.nav-item.active').dataset.page === page);
  }
});

test('command menu, keyboard controls, no-result state and API sample work', t => {
  const { q, click, fill, w } = fixture(t);
  w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key:'k', ctrlKey:true, bubbles:true }));
  fill('#command-search', 'kayıt');
  assert.equal(w.document.querySelectorAll('.command-result').length, 1);
  click('.command-result'); assert.match(q('h1').textContent, /Inference kayıtları/);
  click('[data-page="playground"]'); click('[data-tab="code"]');
  assert.match(q('#api-code').textContent, /base_url="http:\/\/localhost:3000\/v1"/);
  assert.doesNotMatch(q('#api-code').textContent, /api\.example\.com/);
  assert.match(q('#api-code').textContent, /os\.environ/);
  click('[data-tab="chat"]'); fill('#prompt', 'Test');
  q('#prompt').dispatchEvent(new w.KeyboardEvent('keydown', { key:'Enter', shiftKey:true, bubbles:true, cancelable:true }));
  assert.equal(w.document.querySelectorAll('.message').length, 0);
});

test('theme switching preserves the draft and stays selected across page navigation', t => {
  const { w, q, click, fill } = fixture(t);
  assert.equal(w.document.documentElement.dataset.theme, 'obsidian');
  fill('#prompt', 'Tema değiştirirken bu taslak korunmalı.');
  const prompt = q('#prompt');
  click('[data-action="toggle-theme"]');
  assert.equal(w.document.documentElement.dataset.theme, 'light');
  assert.equal(w.localStorage.getItem('ukus-ai-theme'), 'light');
  assert.equal(q('#prompt'), prompt, 'Theme switching does not replace the composer');
  assert.equal(prompt.value, 'Tema değiştirirken bu taslak korunmalı.');
  assert.equal(q('meta[name="theme-color"]').content, '#ffffff');
  click('[data-page="models"]');
  assert.equal(q('.theme-toggle').getAttribute('aria-pressed'), 'false');
  click('[data-page="playground"]');
  assert.equal(q('#prompt').value, 'Tema değiştirirken bu taslak korunmalı.');
  click('[data-action="toggle-theme"]');
  assert.equal(w.localStorage.getItem('ukus-ai-theme'), 'obsidian');
  assert.equal(q('meta[name="theme-color"]').content, '#151517');
});

test('saved light preference is restored at startup', t => {
  const { w, q } = fixture(t, { storedTheme:'light' });
  assert.equal(w.document.documentElement.dataset.theme, 'light');
  assert.equal(q('.theme-toggle').getAttribute('aria-label'), 'Obsidian koyu temaya geç');
});

test('themes still work when browser storage is unavailable', t => {
  const { w, click } = fixture(t, { storageUnavailable:true });
  assert.equal(w.document.documentElement.dataset.theme, 'obsidian');
  click('[data-action="toggle-theme"]');
  assert.equal(w.document.documentElement.dataset.theme, 'light');
});

test('modules cannot claim a page, action, form or API name that another module already owns', t => {
  const { w } = fixture(t);
  const U = w.UKUS;
  assert.throws(() => U.register({ pages:[{ id:'billing', section:'management', order:99, icon:'card', label:'Kopya', render:() => '' }] }), /page "billing"/);
  assert.throws(() => U.register({ actions:{ 'new-key':() => {} } }), /actions "new-key"/);
  assert.throws(() => U.register({ forms:{ payment:() => {} } }), /forms "payment"/);
  assert.throws(() => U.register({ state:{ logs:[] } }), /state "logs"/);
  assert.throws(() => U.provide({ cost:() => 0 }), /API "cost"/);
});
