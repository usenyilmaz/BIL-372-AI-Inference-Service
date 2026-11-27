// Abonelik, fatura ve ödeme — sahibi: Yavuz Selim Oktar
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fixture } = require('./helpers/fixture.cjs');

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
  const current=w.UKUS.currentPeriod();
  assert.equal(w.document.querySelector(`[data-invoice-row="INV-${current}"]`),null,'The running month is not invoiced yet');
  assert.match(q('#invoice-table').closest('.panel').textContent,new RegExp(`${w.UKUS.monthLabel(current)} açık dönem`));
  assert.match(q('#payment-table').textContent,/Başarısız/);
  click('[data-invoice="INV-2026-09"]');
  assert.match(q('[data-invoice-summary]').textContent,/dönem başında geçerli oran/);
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
  assert.equal(Number(q('[name="amount"]').value),Number((total-0.5).toFixed(8)),'Remaining is offered to the 8th decimal, like SQL');
  submit('[data-form="payment"]');
  assert.match(q('[data-invoice-row="INV-2026-09"]').textContent,/Ödendi/);
  assert.equal(w.document.querySelector('[data-pay-invoice="INV-2026-09"]'),null);
  // Other closed months (e.g. October once November starts) may still be open; September no longer counts.
  const others=[...w.document.querySelectorAll('[data-invoice-row]')].filter(r=>r.dataset.invoiceRow!=='INV-2026-09')
    .reduce((s,r)=>s+Number(r.children[5].textContent.slice(1))-Number(r.children[6].textContent.slice(1)),0);
  assert.equal(q('[data-amount-due]').textContent,`Ödenecek $${others.toFixed(2)}`);
  click('[data-page="logs"]');fill('#log-month','2026-09','change');fill('#log-status','success','change');click('[data-log]');
  assert.match(q('#modal').textContent,/INV-2026-09/);
});
