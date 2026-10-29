const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');

const root = resolve(__dirname, '..');

function fixture(t, { storedTheme, storageUnavailable = false } = {}) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', error => errors.push(error));
  const dom = new JSDOM(readFileSync(resolve(root, 'index.html'), 'utf8'), {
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
  w.eval(readFileSync(resolve(root, 'data.js'), 'utf8'));
  w.eval(readFileSync(resolve(root, 'app.js'), 'utf8'));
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

test('model search, provider filter, comparison and selection work together', t => {
  const { q, click, fill, w } = fixture(t);
  click('[data-page="models"]');
  assert.equal(w.document.querySelectorAll('.model-card').length, 6);
  fill('#model-search', 'görsel');
  assert.equal(w.document.querySelectorAll('.model-card').length, 3);
  fill('#provider-filter', 'Google', 'change');
  assert.equal(w.document.querySelectorAll('.model-card').length, 1);
  fill('#model-search', '<script>');
  assert.match(q('#model-results').textContent, /bulunamadı/);
  fill('#provider-filter', 'all', 'change'); fill('#model-search', '');
  click('[data-compare="claude-sonnet"]'); click('[data-compare="gpt-4o"]');
  click('[data-action="compare"]');
  assert.match(q('#modal').textContent, /Claude Sonnet/);
  assert.match(q('#modal').textContent, /GPT-4o/);
  assert.equal(q('#modal').hasAttribute('open'), true);
  click('[data-action="close-modal"]');
  click('[data-use-model="gpt-4o"]');
  assert.match(q('.composer-model').textContent, /GPT-4o/);
  fill('#prompt', 'Taslağımı koru.');
  click('[data-action="select-model"]'); click('[data-select-model="gemini-flash"]');
  assert.equal(q('#prompt').value, 'Taslağımı koru.');
  assert.match(q('.composer-model').textContent, /Gemini Flash/);
});

test('project, API key and MCP lifecycle are scoped to the selected project', async t => {
  const { q, click, fill, submit, copied } = fixture(t);
  click('[data-action="new-project"]');
  fill('[name="name"]', 'test-project'); fill('[name="desc"]', 'UI akışını test et');
  submit('[data-form="project"]');
  const open = [...q('.project-grid').querySelectorAll('[data-project]')].at(-1);
  open.click();
  assert.match(q('.breadcrumbs').textContent, /test-project/);
  click('[data-page="keys"]'); click('[data-action="new-key"]');
  fill('[name="name"]', 'test-key'); submit('[data-form="key"]');
  assert.match(q('#modal').textContent, /uk_demo_/);
  click('#copy-new-key'); await Promise.resolve();
  assert.match(copied(), /^uk_demo_[\da-f]+$/);
  click('[data-action="close-modal"]');
  const row = q('tbody tr'); assert.match(row.textContent, /test-key/); assert.match(row.textContent, /test-project/);
  row.querySelector('[data-revoke]').click();
  click('[data-confirm-revoke]');
  assert.match(q('tbody tr').textContent, /İptal edildi/);
  assert.equal(q('tbody tr [data-revoke]').disabled, true);
  click('[data-page="mcp"]'); click('[data-action="new-mcp"]');
  fill('[name="name"]', 'Demo tools'); fill('[name="url"]', 'https://example.com/mcp');
  submit('[data-form="mcp"]');
  assert.equal(q('[role="switch"]').getAttribute('aria-checked'), 'true');
  click('[role="switch"]');
  assert.equal(q('[role="switch"]').getAttribute('aria-checked'), 'false');
  click('[role="switch"]'); click('[data-page="playground"]');
  assert.match(q('.context').textContent, /Demo tools/);
});

test('streaming adds a request with cost and exports filtered logs', t => {
  const { q, click, fill, submit, finishStream, download, w } = fixture(t);
  fill('#prompt', '<img src=x onerror="alert(1)"> Python örneği göster'); submit('#chat-form');
  assert.ok(q('[data-action="stop"]'));
  assert.equal(w.document.querySelectorAll('.conversation img').length, 0);
  finishStream();
  assert.equal(w.document.querySelectorAll('.message').length, 2);
  assert.match(q('.message-footer').textContent, /giriş/);
  assert.match(q('.context').textContent, /1/);
  click('[data-tab="trace"]');
  assert.equal(w.document.querySelectorAll('tbody tr').length, 1);
  const requestId = q('[data-log]').dataset.log;
  click('[data-log]'); assert.match(q('#modal').textContent, /Toplam maliyet/);
  click('[data-action="close-modal"]'); click('[data-page="logs"]');
  fill('#log-search', requestId);
  assert.equal(w.document.querySelectorAll('tbody tr').length, 1);
  assert.match(q('tbody tr').textContent, new RegExp(requestId));
  click('[data-action="export-logs"]');
  assert.equal(download(), 'ukus-demo-inference-kayitlari.csv');
  fill('#log-status', 'error', 'change');
  assert.match(q('#log-results').textContent, /Sonuç bulunamadı/);
});

test('cancelled responses are logged as cancelled and never billed', t => {
  const { q, click, fill, submit } = fixture(t);
  click('[data-page="logs"]');
  const before = Number(q('[data-log-total]').dataset.logTotal);
  click('[data-page="playground"]');
  fill('#prompt', 'Merhaba'); submit('#chat-form');
  click('[data-tab="trace"]');
  assert.match(q('tbody').textContent, /Çalışıyor/, 'A started request is visible as running');
  click('[data-tab="chat"]'); click('[data-action="stop"]');
  assert.match(q('.conversation').textContent, /Demo yanıt durduruldu/);
  click('[data-tab="trace"]');
  assert.match(q('tbody tr').textContent, /İptal edildi/);
  assert.match(q('tbody tr').textContent, /\$0\.00000/);
  click('[data-page="logs"]');
  assert.equal(Number(q('[data-log-total]').dataset.logTotal), before + 1);
  click('[data-log]');
  assert.match(q('#modal').textContent, /ücretlendirilmez/);
});

test('log screen shows dates, filters by model, period and status, and paginates', t => {
  const { q, click, fill, w } = fixture(t);
  click('[data-page="logs"]');
  const total = Number(q('[data-log-total]').dataset.logTotal);
  assert.ok(total > 20, 'Seed history spans several periods');
  assert.equal(w.document.querySelectorAll('[data-log]').length, 20, 'First page holds 20 records');
  assert.match(q('tbody tr').textContent, /25\.10\.2026 14:32:08/, 'UTC is shown in Istanbul time');
  click('[data-log-page="next"]');
  assert.match(q('.table-footer').textContent, /21–40/);
  fill('#log-month', '2026-08', 'change');
  assert.match(q('.table-footer').textContent, /^1–/, 'Changing a filter returns to the first page');
  for (const row of w.document.querySelectorAll('tbody tr')) assert.match(row.textContent, /\.08\.2026/);
  fill('#log-model', 'llama', 'change');
  for (const row of w.document.querySelectorAll('tbody tr')) assert.match(row.textContent, /Llama 3\.3/);
  fill('#log-model', 'all', 'change'); fill('#log-status', 'cancelled', 'change');
  assert.ok(w.document.querySelectorAll('tbody tr [data-log]').length > 0);
  for (const row of w.document.querySelectorAll('tbody tr')) { assert.match(row.textContent, /İptal edildi/); assert.match(row.textContent, /\$0\.00000/); }
  assert.ok([...q('#log-status').options].some(o => o.textContent === 'Çalışıyor'));
});

test('price changes preserve historical request costs and apply to new requests', t => {
  const { q, click, fill, submit, finishStream } = fixture(t);
  click('[data-page="logs"]'); click('[data-log="req_8f2a91"]');
  const previousCost = q('#modal pre').textContent;
  assert.match(previousCost, /\$0\.008960/);
  click('[data-action="close-modal"]'); click('[data-page="provider"]'); click('[data-edit-price="claude-sonnet"]');
  fill('[name="input"]', '30'); fill('[name="output"]', '150'); fill('[name="cache"]', '3');
  submit('[data-form="price"]');
  click('[data-page="logs"]'); click('[data-log="req_8f2a91"]');
  assert.equal(q('#modal pre').textContent, previousCost);
  click('[data-action="close-modal"]'); click('[data-page="playground"]');
  fill('#prompt', 'Merhaba'); submit('#chat-form'); finishStream();
  click('[data-tab="trace"]'); click('[data-log]');
  assert.match(q('#modal pre').textContent, /× 30/);
  assert.match(q('#modal pre').textContent, /× 150/);
});

test('account and billing demo actions never claim actual payment or invitation', t => {
  const { q, click, fill, submit, w } = fixture(t);
  click('[data-page="organization"]'); click('[data-action="new-member"]');
  fill('[name="name"]', 'Yeni Demo Üye'); fill('[name="email"]', 'new@example.com');
  submit('[data-form="member"]');
  assert.match(q('tbody').textContent, /Yeni Demo Üye/);
  assert.match(q('#toast').textContent, /Davet gönderilmedi/);
  click('[data-page="billing"]');
  assert.match(q('[data-invoice-row="INV-2026-09"]').textContent, /Bekliyor/);
  click('[data-pay-invoice="INV-2026-09"]'); submit('[data-form="payment"]');
  assert.match(q('#toast').textContent, /Gerçek ödeme yapılmadı/);
  assert.match(q('[data-invoice-row="INV-2026-09"]').textContent, /Ödendi/);
  click('[data-action="account"]'); click('[data-account="individual"]');
  assert.equal(w.document.querySelector('.sidebar [data-page="organization"]'), null);
  assert.match(q('.breadcrumbs').textContent, /personal-sandbox/);
  assert.equal(w.document.querySelectorAll('.project-item').length, 1);
  click('[data-page="keys"]');
  assert.deepEqual([...w.document.querySelectorAll('[data-key-row]')].map(r=>r.dataset.keyRow), ['key_demo_3'], 'Only the individual customer\'s key is listed');
  click('[data-page="logs"]');
  for (const row of w.document.querySelectorAll('tbody tr')) assert.match(row.textContent, /personal-sandbox/);
});

test('command menu, keyboard controls, no-result state and API sample work', t => {
  const { q, click, fill, w } = fixture(t);
  w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key:'k', ctrlKey:true, bubbles:true }));
  fill('#command-search', 'kayıt');
  assert.equal(w.document.querySelectorAll('.command-result').length, 1);
  click('.command-result'); assert.match(q('h1').textContent, /Inference kayıtları/);
  click('[data-page="playground"]'); click('[data-tab="code"]');
  assert.match(q('#api-code').textContent, /api\.example\.com/);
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

test('provider capacity and model ownership stay linked across the panel and catalog', t => {
  const {w,q,click,fill,submit}=fixture(t);
  click('[data-page="provider"]');
  assert.equal(q('[data-provider-stat="max"] .stat-value').textContent,'4');
  click('[data-edit-capacity="anthropic"]');
  fill('[name="maxInstances"]','2');submit('[data-form="capacity"]');
  assert.equal(q('[data-provider-stat="max"] .stat-value').textContent,'2');
  fill('#managed-provider','openai','change');
  assert.equal(q('[data-provider-stat="max"] .stat-value').textContent,'6');
  assert.match(q('#price-table tbody').textContent,/GPT-4o/);
  assert.doesNotMatch(q('#price-table tbody').textContent,/Claude Sonnet/);
  fill('#managed-provider','anthropic','change');
  click('[data-action="provider-add"]');
  fill('[name="name"]','Claude Mini');submit('[data-form="provider-model"]');
  assert.equal(q('[data-provider-stat="models"] .stat-value').textContent,'2');
  const added=w.UKUS_DEMO.models.find(m=>m.name==='Claude Mini');
  assert.equal(added.providerId,'anthropic');
  assert.equal(Object.hasOwn(added,'maxInstances'),false,'Limit belongs to the shared provider, not each model');
  click('[data-page="models"]');fill('#provider-filter','Anthropic','change');
  assert.equal(w.document.querySelectorAll('.model-card').length,2);
  for(const card of w.document.querySelectorAll('.model-card')){
    const limit=[...card.querySelectorAll('.detail-row')].find(row=>row.textContent.includes('Sağlayıcı instance limiti'));
    assert.equal(limit.querySelector('dd').textContent,'2');
  }
  click('[data-compare="claude-sonnet"]');click(`[data-compare="${added.id}"]`);click('[data-action="compare"]');
  const row=[...q('#modal').querySelectorAll('tbody tr')].find(row=>row.textContent.includes('Maks. eşzamanlı instance'));
  assert.deepEqual([...row.querySelectorAll('td')].slice(1).map(el=>el.textContent),['2','2']);
});

test('parallel sessions share provider capacity across projects while other providers remain independent', t => {
  const {w,q,click,fill,submit,finishStream}=fixture(t);
  click('[data-page="logs"]');
  const before=Number(q('[data-log-total]').dataset.logTotal);
  click('[data-page="provider"]');click('[data-edit-capacity="anthropic"]');
  fill('[name="maxInstances"]','1');submit('[data-form="capacity"]');
  click('[data-action="provider-add"]');fill('[name="name"]','Claude Mini');submit('[data-form="provider-model"]');
  const added=w.UKUS_DEMO.models.find(m=>m.name==='Claude Mini');
  click('[data-page="playground"]');fill('#prompt','İlk Anthropic isteği');submit('#chat-form');
  const firstSession=q('[data-session]').dataset.session;
  assert.match(q('.composer .capacity-chip').textContent,/1 \/ 1/);
  click('[data-project="research"]');click('[data-action="select-model"]');click(`[data-select-model="${added.id}"]`);
  fill('#prompt','Aynı sağlayıcıya ikinci istek');submit('#chat-form');
  assert.match(q('#toast').textContent,/Anthropic kapasitesi dolu/);
  assert.equal(w.document.querySelectorAll('.message').length,0,'Rejected request does not create messages');
  assert.equal(w.document.querySelectorAll('[data-session]').length,0,'Rejected request does not create a session in the other project');
  assert.equal(q('#prompt').value,'Aynı sağlayıcıya ikinci istek');
  click('[data-action="select-model"]');click('[data-select-model="gpt-4o"]');submit('#chat-form');
  assert.match(q('.composer .capacity-chip').textContent,/1 \/ 6/);
  click('[data-page="provider"]');
  assert.equal(q('[data-provider-stat="active"] .stat-value').textContent,'1');
  fill('#managed-provider','openai','change');
  assert.equal(q('[data-provider-stat="active"] .stat-value').textContent,'1');
  click('[data-project="inference"]');click(`[data-session="${firstSession}"]`);click('[data-action="stop"]');
  click('[data-page="provider"]');
  assert.equal(q('[data-provider-stat="active"] .stat-value').textContent,'1','Cancelling Anthropic does not release OpenAI');
  fill('#managed-provider','anthropic','change');
  assert.equal(q('[data-provider-stat="active"] .stat-value').textContent,'0');
  click('[data-action="new-chat"]');click('[data-action="select-model"]');click(`[data-select-model="${added.id}"]`);
  fill('#prompt','Boşalan kapasiteyi tekrar kullan');submit('#chat-form');
  assert.match(q('.composer .capacity-chip').textContent,/1 \/ 1/);
  finishStream();
  click('[data-page="provider"]');
  assert.equal(q('[data-provider-stat="active"] .stat-value').textContent,'0');
  fill('#managed-provider','openai','change');
  assert.equal(q('[data-provider-stat="active"] .stat-value').textContent,'0');
  fill('#managed-provider','anthropic','change');click('[data-edit-capacity="anthropic"]');
  fill('[name="maxInstances"]','3');submit('[data-form="capacity"]');
  click('[data-page="logs"]');
  assert.equal(Number(q('[data-log-total]').dataset.logTotal),before+3,'Two completed and one cancelled request are logged; the rejected one is not');
  assert.deepEqual([...w.document.querySelectorAll('tbody tr')].slice(0,3).map(r=>r.querySelector('.status').textContent),['Başarılı','Başarılı','İptal edildi']);
  click('[data-log]');
  assert.match(q('#modal').textContent,/Anthropic/);
  assert.match(q('#modal').textContent,/İstekte eşzamanlı limit/);
  const snapshot=[...q('#modal').querySelectorAll('.detail-row')].find(row=>row.textContent.includes('İstekte eşzamanlı limit'));
  assert.equal(snapshot.querySelector('dd').textContent,'1','Historical limit stays at request-time value after a capacity change');
});

test('capacity cannot be fractional, zero or lower than active instances', t => {
  const {w,q,click,fill,submit,finishStream}=fixture(t);
  fill('#prompt','İstek bir');submit('#chat-form');click('[data-action="new-chat"]');
  fill('#prompt','İstek iki');submit('#chat-form');
  click('[data-page="provider"]');
  assert.equal(q('[data-provider-stat="active"] .stat-value').textContent,'2');
  click('[data-edit-capacity="anthropic"]');
  for(const value of ['0','1.5']){
    fill('[name="maxInstances"]',value);
    assert.equal(q('[data-form="capacity"]').checkValidity(),false);
    q('[data-form="capacity"]').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
    assert.match(q('#toast').textContent,/pozitif bir tam sayı/);
    assert.equal(q('[data-provider-stat="max"] .stat-value').textContent,'4');
  }
  fill('[name="maxInstances"]','1');submit('[data-form="capacity"]');
  assert.match(q('#toast').textContent,/aktif instance sayısının altına/);
  assert.equal(q('#modal').open,true);
  assert.equal(q('[data-provider-stat="max"] .stat-value').textContent,'4');
  fill('[name="maxInstances"]','2');submit('[data-form="capacity"]');
  assert.equal(q('[data-provider-stat="max"] .stat-value').textContent,'2');
  finishStream();
  assert.equal(q('[data-provider-stat="active"] .stat-value').textContent,'0');
  assert.equal(q('[data-provider-stat="available"] .stat-value').textContent,'2');
});

test('an interrupted demo failure releases the provider instance without a charge', t => {
  const {w,q,click,fill,submit,finishStream}=fixture(t);
  click('[data-page="logs"]');
  const before=Number(q('[data-log-total]').dataset.logTotal);
  click('[data-page="playground"]');
  fill('#prompt','Hata senaryosu');submit('#chat-form');
  const toISOString=w.Date.prototype.toISOString;
  w.Date.prototype.toISOString=()=>{throw new Error('Simulated request failure');};
  finishStream();
  w.Date.prototype.toISOString=toISOString;
  assert.match(q('.conversation').textContent,/Instance serbest bırakıldı/);
  assert.match(q('.composer .capacity-chip').textContent,/0 \/ 4/);
  click('[data-page="logs"]');
  assert.equal(Number(q('[data-log-total]').dataset.logTotal),before+1);
  assert.match(q('tbody tr').textContent,/Hata/);
  assert.match(q('tbody tr').textContent,/\$0\.00000/);
  click('[data-page="playground"]');
  fill('#prompt','Yeni istek');submit('#chat-form');finishStream();
  assert.match(q('.composer .capacity-chip').textContent,/0 \/ 4/);
  click('[data-page="logs"]');
  assert.equal(Number(q('[data-log-total]').dataset.logTotal),before+2);
  assert.match(q('tbody tr').textContent,/Başarılı/);
});

test('projects, plan and invoices belong to exactly one customer type', t => {
  const {w,q,click,fill,submit}=fixture(t);
  assert.deepEqual([...w.document.querySelectorAll('.project-item')].map(el=>el.textContent.trim()),['inference-service','research-lab'],'Organization does not list individual projects');
  click('[data-page="billing"]');
  assert.match(q('.billing-plan').textContent,/Team/);
  assert.doesNotMatch(q('#invoice-table tbody').textContent,/INV-P-/);
  click('[data-action="new-project"]');
  assert.deepEqual([...w.document.querySelectorAll('[name="teams"]')].map(o=>o.value),['team_platform','team_research']);
  click('[data-action="close-modal"]');
  click('[data-action="account"]');click('[data-account="individual"]');
  click('[data-page="projects"]');click('[data-action="new-project"]');
  assert.equal(w.document.querySelector('[name="teams"]'),null,'Individual projects have no team');
  fill('[name="name"]','solo-app');submit('[data-form="project"]');
  assert.match(q('.project-grid').textContent,/solo-app/);
  assert.match(q('.project-grid').textContent,/Bireysel/);
  click('[data-page="billing"]');
  assert.match(q('.billing-plan').textContent,/Developer/);
  assert.match(q('#invoice-table tbody').textContent,/INV-P-2026-09/);
  assert.doesNotMatch(q('#invoice-table tbody').textContent,/INV-2026-08/);
  click('[data-action="account"]');click('[data-account="organization"]');
  assert.doesNotMatch(q('.sidebar').textContent,/solo-app/);
});

test('requests are sent with a project API key and revoked keys cannot start new requests', t => {
  const {w,q,click,fill,submit,finishStream}=fixture(t);
  click('[data-page="keys"]');
  assert.match(q('[data-key-row="key_demo_4"]').textContent,/İptal edildi · 15\.09\.2026/);
  assert.ok(Number(q('[data-key-row="key_demo_4"] [data-key-requests]').textContent)>0,'Revoked key keeps its usage history');
  const before=Number(q('[data-key-row="key_demo_1"] [data-key-requests]').textContent.replace(/\./g,''));
  click('[data-page="playground"]');
  assert.equal(q('#composer-key').value,'key_demo_1');
  assert.deepEqual([...q('#composer-key').options].map(o=>o.value),['key_demo_1'],'Revoked keys are not offered');
  fill('#prompt','Anahtarlı istek');submit('#chat-form');finishStream();
  click('[data-tab="trace"]');
  assert.match(q('tbody tr').textContent,/development-key/);
  click('[data-page="keys"]');
  assert.equal(Number(q('[data-key-row="key_demo_1"] [data-key-requests]').textContent.replace(/\./g,'')),before+1);
  click('[data-revoke="key_demo_1"]');click('[data-confirm-revoke]');
  click('[data-page="playground"]');
  assert.equal(w.document.querySelector('#composer-key'),null);
  click('[data-action="new-chat"]');fill('#prompt','İptal anahtarla istek');submit('#chat-form');
  assert.match(q('#toast').textContent,/etkin API anahtarı yok/);
  assert.equal(w.document.querySelectorAll('.message').length,0);
  click('[data-page="keys"]');click('[data-action="new-key"]');
  fill('[name="name"]','new-key');submit('[data-form="key"]');click('[data-action="close-modal"]');
  click('[data-page="playground"]');
  assert.equal(q('#composer-key').selectedOptions[0].textContent,'new-key');
  submit('#chat-form');finishStream();
  assert.equal(w.document.querySelectorAll('.message').length,2);
});

test('price changes open dated price periods; old requests keep the period they were charged with', t => {
  const {w,q,click,fill,submit}=fixture(t);
  click('[data-page="models"]');click('[data-price-history="claude-sonnet"]');
  const rows=[...q('#modal').querySelectorAll('[data-price-period]')];
  assert.deepEqual(rows.map(r=>r.querySelector('.status').textContent),['Güncel','Geçmiş']);
  assert.match(rows[1].textContent,/01\.07\.2026 – 01\.10\.2026/);
  assert.ok(Number(rows[1].children[4].textContent.replace(/\./g,''))>0,'Summer requests were charged with the old period');
  click('[data-action="close-modal"]');
  click('[data-page="logs"]');fill('#log-month','2026-08','change');fill('#log-model','claude-sonnet','change');fill('#log-status','success','change');
  click('[data-log]');
  assert.match(q('#modal pre').textContent,/× 3\.6 /,'August request uses the July–September price');
  assert.match(q('#modal').textContent,/01\.07\.2026’den itibaren/);
  click('[data-action="close-modal"]');
  click('[data-page="provider"]');click('[data-edit-price="claude-sonnet"]');
  fill('[name="validFrom"]','2020-01-01T00:00');
  q('[data-form="price"]').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  assert.match(q('#toast').textContent,/geçmişte olamaz/,'Price periods cannot be backdated');
  fill('[name="input"]','4');fill('[name="validFrom"]','2099-01-01T00:00');submit('[data-form="price"]');
  assert.match(q('#toast').textContent,/01\.01\.2099/);
  assert.match(q('#price-table tbody').textContent,/Planlandı: 01\.01\.2099/);
  click('[data-page="models"]');
  const card=[...w.document.querySelectorAll('.model-card')].find(c=>c.textContent.includes('Claude Sonnet'));
  assert.match(card.textContent,/\$3\.000/,'A future period does not change the current price');
  click('[data-price-history="claude-sonnet"]');
  assert.deepEqual([...q('#modal').querySelectorAll('[data-price-period] .status')].map(s=>s.textContent),['Planlandı','Güncel','Geçmiş']);
});

test('dashboard figures are computed from the customer\'s own inference logs', t => {
  const {w,q,click,fill}=fixture(t);
  const inSeptember=l=>l.createdAt>='2026-08-31T21:00:00.000Z'&&l.createdAt<'2026-09-30T21:00:00.000Z';
  const expected=projects=>w.UKUS_DEMO.logs.filter(l=>projects.includes(l.project)&&inSeptember(l));
  const stat=key=>q(`[data-overview-stat="${key}"] .stat-value`).textContent;
  click('[data-page="overview"]');
  fill('#overview-month','2026-09','change');
  assert.equal(stat('requests').replace(/\./g,''),String(expected(['inference','research']).length));
  assert.match(q('[data-overview-period]').textContent,/Eylül 2026/);
  assert.equal(w.document.querySelectorAll('.chart .bar').length,30,'One bar per day of September');
  assert.ok(q('[data-project-usage="inference"]'));assert.ok(q('[data-project-usage="research"]'));
  assert.match(q('.filter-bar').textContent,/Ağustos 2026 ile karşılaştırılıyor/);
  fill('#overview-project','research','change');
  assert.equal(stat('requests').replace(/\./g,''),String(expected(['research']).length));
  assert.equal(w.document.querySelector('[data-project-usage="inference"]'),null);
  const costBefore=stat('cost');
  fill('#overview-project','all','change');
  assert.notEqual(stat('cost'),costBefore);
  fill('#overview-month','all','change');
  assert.equal(w.document.querySelectorAll('.chart .bar').length>=3,true,'Monthly bars for all periods');
  click('[data-action="account"]');click('[data-account="individual"]');
  click('[data-page="overview"]');fill('#overview-month','2026-09','change');
  assert.equal(stat('requests').replace(/\./g,''),String(expected(['personal']).length));
  assert.match(q('[data-sidebar-usage]').textContent,/\/ \$20/);
});

test('MCP connections can be edited and deleted; URLs with credentials are rejected', t => {
  const {w,q,click,fill,submit}=fixture(t);
  click('[data-page="mcp"]');click('[data-action="new-mcp"]');
  const tryUrl=url=>{fill('[name="name"]','Gizli araç');fill('[name="url"]',url);q('[data-form="mcp"]').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));return q('#toast').textContent;};
  assert.match(tryUrl('https://user:pass@tools.example.com/mcp'),/kullanıcı adı veya parola/);
  assert.match(tryUrl('https://tools.example.com/mcp?api_key=abc'),/sorgu parametrelerinde/);
  assert.match(tryUrl('http://tools.example.com/mcp'),/yalnızca HTTPS/);
  assert.match(tryUrl('https://docs.example.com/mcp'),/zaten tanımlı/);
  assert.equal(w.document.querySelectorAll('.connection-card').length,2,'Rejected URLs add nothing');
  tryUrl('http://localhost:8080/mcp');
  assert.match(q('#toast').textContent,/Demo bağlantı eklendi/);
  click('[data-edit-mcp="docs"]');
  assert.equal(q('[name="url"]').value,'https://docs.example.com/mcp');
  fill('[name="name"]','Docs v2');fill('[name="url"]','https://docs.example.com/mcp/v2');submit('[data-form="mcp"]');
  assert.match(q('main').textContent,/Docs v2/);
  assert.match(q('main').textContent,/mcp\/v2/);
  click('[data-delete-mcp="files"]');click('[data-confirm-delete-mcp]');
  assert.doesNotMatch(q('main').textContent,/Filesystem/);
  click('[data-page="playground"]');
  assert.doesNotMatch(q('.context').textContent,/Filesystem/);
  assert.match(q('.context').textContent,/Docs v2/);
});

test('organization manages teams, many-to-many memberships, team projects and member roles', t => {
  const {w,q,click,fill,submit}=fixture(t);
  click('[data-page="organization"]');
  assert.match(q('[data-member="user_1"]').textContent,/Platform/);
  assert.match(q('[data-member="user_1"]').textContent,/Araştırma/,'A user can be in several teams');
  assert.match(q('[data-team="team_platform"]').textContent,/inference-service, research-lab/,'A project can be in several teams');
  click('[data-action="new-team"]');
  fill('[name="name"]','Platform');submit('[data-form="team"]');
  assert.match(q('#toast').textContent,/zaten var/);
  fill('[name="name"]','Ürün');
  click('[name="members"][value="user_2"]');click('[name="members"][value="user_3"]');click('[name="projects"][value="inference"]');
  submit('[data-form="team"]');
  const team=[...w.document.querySelectorAll('[data-team]')].find(el=>el.textContent.includes('Ürün'));
  assert.match(team.textContent,/2 üye/);assert.match(team.textContent,/inference-service/);
  assert.match(q('[data-member="user_3"]').textContent,/Araştırma/);assert.match(q('[data-member="user_3"]').textContent,/Ürün/);
  click('[data-edit-member="user_2"]');fill('[name="role"]','Görüntüleyici','change');submit('[data-form="member"]');
  assert.match(q('[data-member="user_2"]').textContent,/Görüntüleyici/);
  click('[data-edit-member="user_1"]');fill('[name="role"]','Geliştirici','change');submit('[data-form="member"]');
  assert.match(q('#toast').textContent,/en az bir yönetici/);
  click('[data-action="close-modal"]');
  click('[data-remove-member="user_1"]');assert.match(q('#toast').textContent,/Son yönetici/);
  click('[data-remove-member="user_3"]');click('[data-confirm-remove-member]');
  assert.equal(w.document.querySelector('[data-member="user_3"]'),null);
  click('[data-action="new-member"]');fill('[name="name"]','Kopya');fill('[name="email"]','PLATFORM@example.com');submit('[data-form="member"]');
  assert.match(q('#toast').textContent,/zaten kayıtlı/);
  click('[data-action="close-modal"]');
  click(`[data-delete-team="${team.dataset.team}"]`);click('[data-confirm-delete-team]');
  assert.doesNotMatch(q('main').textContent,/Ürün/);
  click('[data-action="edit-org"]');fill('[name="name"]','UKUŞ Labs');submit('[data-form="org"]');
  assert.match(q('[data-org-name]').textContent,/UKUŞ Labs/);
  assert.match(q('.workspace-switch').textContent,/UKUŞ Labs/);
  click('[data-page="projects"]');click('[data-action="new-project"]');
  fill('[name="name"]','multi-team');click('[name="teams"][value="team_research"]');submit('[data-form="project"]');
  const card=[...w.document.querySelectorAll('.project-card')].find(c=>c.textContent.includes('multi-team'));
  assert.match(card.querySelector('.tag').textContent,/Platform, Araştırma/);
});

test('subscription discounts can be attached, defined and removed within the 100% cap; plan changes keep history', t => {
  const {w,q,click,fill,submit}=fixture(t);
  click('[data-page="billing"]');
  assert.match(q('[data-discount="disc_launch"]').textContent,/Süresi doldu/,'Expired discount stays visible but is not applied');
  assert.match(q('[data-discount-total]').textContent,/%10$/);
  assert.match(q('[data-period-estimate]').textContent,/Öğrenci indirimi/);
  assert.doesNotMatch(q('[data-period-estimate]').textContent,/Lansman/);
  click('[data-action="attach-discount"]');
  assert.deepEqual([...q('[name="discount"]').options].map(o=>o.value),['disc_academic','disc_volume'],'Expired and already attached discounts are not offered');
  fill('[name="discount"]','disc_academic','change');submit('[data-form="attach-discount"]');
  assert.match(q('[data-discount-total]').textContent,/%25$/);
  click('[data-action="attach-discount"]');fill('[name="discount"]','disc_volume','change');submit('[data-form="attach-discount"]');
  assert.match(q('#toast').textContent,/%100’ü geçemez/);
  click('[data-action="close-modal"]');
  click('[data-action="new-discount"]');
  fill('[name="name"]','Ters tarih');fill('[name="rate"]','5');fill('[name="validFrom"]','2026-12-01');fill('[name="validTo"]','2026-11-01');
  submit('[data-form="discount"]');
  assert.match(q('#toast').textContent,/başlangıçtan sonra/);
  fill('[name="name"]','Kış kampanyası');fill('[name="validFrom"]','2099-12-01');fill('[name="validTo"]','');submit('[data-form="discount"]');
  assert.match(q('#discount-table').textContent,/Kış kampanyası.*Başlamadı/);
  assert.match(q('[data-discount-total]').textContent,/%25$/,'An upcoming discount is not applied yet');
  click('[data-detach-discount="disc_academic"]');
  assert.match(q('[data-discount-total]').textContent,/%10$/);
  click('[data-action="plans"]');click('[data-plan="Enterprise"]');
  assert.match(q('.billing-plan').textContent,/Enterprise/);
  const history=[...q('#subscription-table tbody').querySelectorAll('tr')].map(r=>r.textContent);
  assert.equal(history.length,3);
  assert.match(history[0],/Enterprise.*Etkin/);assert.match(history[1],/Team.*Sona erdi/);
  assert.match(q('#discount-table').textContent,/Öğrenci indirimi/,'Unexpired discounts move to the new subscription');
  assert.doesNotMatch(q('#discount-table').textContent,/Lansman/,'Expired discounts are not carried over');
  assert.match(q('.workspace-switch').textContent,/Enterprise/);
});

test('invoices are built from billed requests and can be paid partially, once per reference, never over the total', t => {
  const {w,q,click,fill,submit}=fixture(t);
  const sept=w.UKUS_DEMO.logs.filter(l=>['inference','research'].includes(l.project)&&l.status==='success'&&l.createdAt>='2026-08-31T21:00:00.000Z'&&l.createdAt<'2026-09-30T21:00:00.000Z');
  click('[data-page="billing"]');
  const row=q('[data-invoice-row="INV-2026-09"]');
  assert.equal(row.children[2].textContent.replace(/\./g,''),String(sept.length),'Only successful September requests are billed');
  assert.match(row.textContent,/%15/,'Discount snapshot: student 10% + launch 5% valid at period start');
  assert.match(q('[data-invoice-row="INV-2026-08"]').textContent,/%5\)/);
  assert.equal(w.document.querySelector('[data-invoice-row="INV-2026-10"]'),null,'The running month is not invoiced yet');
  assert.match(q('#invoice-table').closest('.panel').textContent,/Ekim 2026 açık dönem/);
  assert.match(q('#payment-table').textContent,/Başarısız/);
  click('[data-invoice="INV-2026-09"]');
  assert.match(q('[data-invoice-summary]').textContent,/kesim anındaki oran/);
  assert.match(q('#modal').textContent,/Claude Sonnet/);
  click('[data-pay-invoice="INV-2026-09"]');
  const total=Number(q('[name="amount"]').value);
  fill('[name="amount"]',(total+1).toFixed(2));
  q('[data-form="payment"]').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  assert.match(q('#toast').textContent,/Fazla ödeme reddedildi/);
  fill('[name="amount"]','0.50');fill('[name="method"]','fail','change');submit('[data-form="payment"]');
  assert.match(q('#toast').textContent,/başarısız/);
  assert.match(q('[data-invoice-row="INV-2026-09"]').textContent,/Bekliyor/,'A failed payment does not count');
  click('[data-pay-invoice="INV-2026-09"]');fill('[name="amount"]','0.50');submit('[data-form="payment"]');
  assert.match(q('[data-invoice-row="INV-2026-09"]').textContent,/Kısmen ödendi/);
  q('[data-form="payment"]').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  assert.match(q('#toast').textContent,/zaten işlendi/,'Same reference is not charged twice');
  click('[data-pay-invoice="INV-2026-09"]');
  assert.equal(Number(q('[name="amount"]').value),Number((total-0.5).toFixed(2)));
  submit('[data-form="payment"]');
  assert.match(q('[data-invoice-row="INV-2026-09"]').textContent,/Ödendi/);
  assert.equal(w.document.querySelector('[data-pay-invoice="INV-2026-09"]'),null);
  assert.match(q('[data-amount-due]').textContent,/\$0\.00/);
  click('[data-page="logs"]');fill('#log-month','2026-09','change');fill('#log-status','success','change');click('[data-log]');
  assert.match(q('#modal').textContent,/INV-2026-09/);
});

test('provider panel shows aggregate usage and revenue, manages provider info and takes models off sale', t => {
  const {w,q,click,fill,submit,finishStream}=fixture(t);
  const sept=w.UKUS_DEMO.logs.filter(l=>['claude-sonnet'].includes(l.model)&&l.createdAt>='2026-08-31T21:00:00.000Z'&&l.createdAt<'2026-09-30T21:00:00.000Z');
  click('.sidebar [data-page="provider"]');
  assert.match(q('.sidebar').textContent,/Sağlayıcı arayüzü/);
  assert.match(q('[data-provider-email]').textContent,/partners@anthropic\.example\.com/);
  fill('#provider-month','2026-09','change');
  assert.equal(q('[data-model-usage="claude-sonnet"]').children[1].textContent.replace(/\./g,''),String(sept.length),'Usage counts requests of every customer');
  assert.equal(q('[data-provider-usage-stat="requests"] .stat-value').textContent.replace(/\./g,''),String(sept.length));
  assert.match(q('[data-provider-usage-stat="revenue"] .stat-value').textContent,/^\$\d+\.\d\d$/);
  assert.doesNotMatch(q('#provider-usage-table').textContent,/inference-service|personal-sandbox/,'No customer or project details');
  click('[data-action="edit-provider"]');fill('[name="email"]','ops@anthropic.example.com');submit('[data-form="provider"]');
  assert.match(q('[data-provider-email]').textContent,/ops@anthropic/);
  click('[data-action="new-provider"]');fill('[name="name"]','Anthropic');fill('[name="email"]','x@example.com');submit('[data-form="provider"]');
  assert.match(q('#toast').textContent,/zaten var/);
  fill('[name="name"]','Cohere');fill('[name="maxInstances"]','5');submit('[data-form="provider"]');
  assert.equal(q('#managed-provider').value.startsWith('prov_'),true);
  assert.equal(q('[data-provider-stat="max"] .stat-value').textContent,'5');
  assert.equal(q('[data-provider-stat="models"] .stat-value').textContent,'0');
  fill('#managed-provider','anthropic','change');
  click('[data-toggle-model="claude-sonnet"]');
  assert.match(q('#price-table').textContent,/Yayında değil/);
  click('[data-page="models"]');
  assert.equal(w.document.querySelectorAll('.model-card').length,5,'Off-sale model leaves the catalog');
  click('[data-page="playground"]');
  assert.doesNotMatch(q('.composer-model').textContent,/Claude Sonnet/,'Composer switched to an available model');
  click('[data-action="select-model"]');
  assert.equal(w.document.querySelector('[data-select-model="claude-sonnet"]'),null);
  click('[data-action="close-modal"]');
  click('[data-page="logs"]');
  assert.match(q('#log-results').textContent,/Claude Sonnet/,'History keeps the off-sale model');
  click('[data-page="provider"]');click('[data-toggle-model="claude-sonnet"]');
  click('[data-page="models"]');
  assert.equal(w.document.querySelectorAll('.model-card').length,6);
});
