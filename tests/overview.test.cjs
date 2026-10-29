// Genel bakış paneli — sahibi: Yavuz Selim Oktar
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fixture } = require('./helpers/fixture.cjs');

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
