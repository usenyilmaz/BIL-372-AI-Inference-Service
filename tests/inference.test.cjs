// Inference istekleri ve kayıtlar — sahibi: Ural Şenyılmaz
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fixture } = require('./helpers/fixture.cjs');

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
