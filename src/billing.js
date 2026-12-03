/* Abonelik, indirim, fatura, ödeme ve bakiye — sahibi: Yavuz Selim Oktar.
   Tablolar: Subscription, Discount, SubscriptionDiscount, Invoice, Payment.
   Ekranlar: Faturalandırma (kurumsal, sonradan ödemeli) ve Bakiye (bireysel, ön ödemeli).
   Uçlar: /api/subscription, /api/discounts, /api/invoices, /api/balance (backend/billing/routes.py).
   Tutarları ve fatura durumunu veritabanı hesaplar; bu ekran yalnızca gösterir ve yazmayı API'ye iletir. */
(() => {
  'use strict';
  const U = window.UKUS;
  const { state, escape, money, num, uid, pct, icon, fmtDate, fmtTime, monthKey, MONTHS, monthLabel, currentPeriod, shiftMonth,
    notice, emptyRow, pageHeader, field, actions, openModal, closeModal, toast, api, act } = U;
  const { usage, customerLogs, customer, isOrg } = U;

  const INVOICE_STATUS = { paid: ['Ödendi', ''], partial: ['Kısmen ödendi', 'warn'], open: ['Bekliyor', 'warn'] };
  const invoiceStatusView = inv => `<span class="status ${INVOICE_STATUS[inv.status]?.[1] ?? 'warn'}"><span class="dot"></span>${INVOICE_STATUS[inv.status]?.[0] ?? escape(inv.status)}</span>`;
  const PAYMENT_METHODS = { saved: 'Kayıtlı ödeme yöntemi', transfer: 'Havale / EFT', fail: 'Başarısız ödeme (deneme)' };
  // API'de yöntem (saved | transfer) ile sonuç ayrıdır; listedeki 'Başarısız ödeme' bir simülasyondur: kayıtlı yöntemle başarısız ödeme.
  const paymentOption = key => key === 'fail' ? { method: 'saved', simulateFailure: true } : { method: key, simulateFailure: false };
  const paymentStatusView = p => `<span class="status ${p.status === 'success' ? '' : 'error'}"><span class="dot"></span>${p.status === 'success' ? 'Başarılı' : 'Başarısız'}</span>`;
  const invoicePayments = inv => state.payments.filter(p => p.invoice === inv.id);
  const reference = () => uid().replace(/[^A-Za-z0-9]/g, '').slice(0, 32);
  const isAdmin = () => U.user.role === 'admin';
  // Bir müşterinin en çok bir etkin aboneliği olur; indirimler ona çoktan çoğa bağlanır.
  const activeSub = () => state.subscriptions.find(s => !s.endedAt);
  const subDiscounts = sub => (sub ? state.subscriptionDiscounts.filter(x => x.subscription === sub.id).map(x => state.discounts.find(d => d.id === x.discount)).filter(Boolean) : []);
  const discountState = d => { const t = Date.now(); return Date.parse(d.validFrom) > t ? 'upcoming' : d.validTo && Date.parse(d.validTo) <= t ? 'expired' : 'valid'; };
  const monthSpend = () => usage(customerLogs().filter(l => monthKey(l.createdAt) === currentPeriod())).cost;
  const nextPeriodCaption = () => { const next = shiftMonth(currentPeriod(), 1); return `Yeni dönem 1 ${MONTHS[Number(next.slice(5)) - 1]}`; };
  const methodSelect = () => `<div class="form-field"><label for="field-method">Ödeme yöntemi</label><select id="field-method" name="method">${Object.entries(PAYMENT_METHODS).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></div>`;

  // Kenar çubuğu: kurumsal hesapta bu ayın kullanımı, bireysel hesapta kalan bakiye.
  function sidebarUsage() {
    const spent = monthSpend();
    if (!isOrg()) {
      const available = state.balance?.available ?? 0, total = available + spent;
      return `<div class="usage-title"><span>Bakiye</span><span class="mono" data-sidebar-usage>${money(available)}</span></div><div class="usage-track"><div class="usage-fill" style="width:${total > 0 ? Math.min(100, available / total * 100) : 0}%"></div></div><div class="usage-caption">Bu ay ${money(spent)} kullanıldı</div>`;
    }
    const rate = state.appliedRate || 0;
    return `<div class="usage-title"><span>Bu ayın kullanımı</span><span class="mono" data-sidebar-usage>${money(spent * (1 - rate / 100))}</span></div><div class="usage-caption">${nextPeriodCaption()}${rate ? ` · %${rate} indirim` : ''}</div>`;
  }

  // ---- Harcama raporu (kurumsal): proje bazında harcama, yöneticiye en çok harcayan üyeler ------------------------
  const reportMonths = () => Array.from({ length: 6 }, (_, i) => shiftMonth(currentPeriod(), -i));
  async function spendReport(period) {
    if (state.spend[period]) return state.spend[period];
    const [projects, spenders] = await Promise.all([
      api(`/api/org/billing/projects?period=${period}`),
      isAdmin() ? api(`/api/org/billing/top-spenders?period=${period}&min=0.00000001`) : Promise.resolve(null)
    ]);
    return (state.spend[period] = { projects, spenders });
  }
  function spendPanel() {
    const period = state.filters.spendMonth, report = state.spend[period];
    const projectRows = (report?.projects || []).map(r => `<tr data-project-spend="${escape(r.projectId)}"><td>${escape(r.project)}</td><td class="mono">${num(r.requests)}</td><td class="mono">${money(r.spent, 4)}</td><td><div class="row gap-sm"><div class="usage-track" style="width:90px"><div class="usage-fill" style="width:${Number(r.share)}%"></div></div><span class="mono muted small">%${Number(r.share).toFixed(1)}</span></div></td></tr>`).join('');
    const spenderRows = (report?.spenders || []).map((r, i) => `<tr data-spender="${escape(r.userId)}"><td class="mono muted">${i + 1}</td><td><div class="member-info">${escape(r.fullName)}<small>${escape(r.email)}</small></div></td><td class="mono">${num(r.requests)}</td><td class="mono">${money(r.spent, 4)}</td></tr>`).join('');
    return [
      `<section class="panel" style="margin-bottom:24px"><div class="panel-head"><h2>Harcama raporu</h2><select id="spend-month" aria-label="Rapor dönemi" style="width:auto;flex:0 0 auto">${reportMonths().map(k => `<option value="${k}" ${k === period ? 'selected' : ''}>${monthLabel(k)}</option>`).join('')}</select></div>`,
      `<div class="${isAdmin() ? 'grid-two' : ''}" style="margin:0;gap:0">`,
      '<div><div class="table-wrap"><table id="project-spend-table"><thead><tr><th>Proje</th><th>İstek</th><th>Harcama</th><th>Pay</th></tr></thead>',
      `<tbody>${projectRows || emptyRow(4, 'Bu dönemde harcama yok.')}</tbody></table></div></div>`,
      isAdmin() ? `<div style="border-left:1px solid var(--border)"><div class="table-wrap"><table id="top-spender-table"><thead><tr><th>#</th><th>Üye</th><th>İstek</th><th>Harcama</th></tr></thead><tbody>${spenderRows || emptyRow(4, 'Bu dönemde üye harcaması yok.')}</tbody></table></div></div>` : '',
      `</div><div class="table-footer"><span>${isAdmin() ? 'Üye harcaması, isteği yapan anahtarın sahibine yazılır.' : 'Üye bazında harcamayı yöneticiler görür.'}</span><span class="mono">USD</span></div></section>`
    ].join('');
  }

  // ---- Faturalandırma (kurumsal) -----------------------------------------------------------------------------
  function billing() {
    const sub = activeSub(), attached = subDiscounts(sub), rate = state.appliedRate || 0, period = currentPeriod();
    const spent = monthSpend(), discount = spent * rate / 100, admin = isAdmin();
    const history = state.subscriptions.slice().sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    const due = state.invoices.reduce((s, i) => s + Math.max(0, i.remaining), 0);
    const DISCOUNT_STATUS = { valid: '<span class="status"><span class="dot"></span>Geçerli</span>', expired: '<span class="status muted"><span class="dot"></span>Süresi doldu</span>', upcoming: '<span class="status warn"><span class="dot"></span>Başlamadı</span>' };
    return [
      pageHeader('HESAP / FATURALANDIRMA', 'Abonelik ve faturalar', 'Aboneliğini, indirimlerini ve dönem faturalarını incele.'),
      notice(admin ? 'Kapanan her ay için kullanım faturası kesilir. Ödemeler bu sürümde simülasyondur; kart bilgisi istenmez, gerçek tahsilat yapılmaz.' : 'Faturalandırmayı yalnızca organizasyon yöneticisi değiştirebilir.'),
      sub ? `<div class="panel billing-plan"><div class="row"><div class="plan-icon">${icon('bolt')}</div><div><h2>${escape(sub.plan)} <span class="badge">Etkin abonelik</span></h2><p>${escape(customer().name)} · Kurumsal müşteri · ${fmtDate(sub.startedAt)}’den beri</p></div></div>`
        + `<div><div class="plan-price">$0 <small>/ ay + kullanım</small></div></div>${admin ? `<button class="btn" data-action="plans">Planı değiştir ${icon('chevron')}</button>` : ''}</div>` : notice('Etkin abonelik yok.'),
      `<div class="grid-two"><section class="panel"><div class="panel-head"><h2>Bu dönem</h2><span class="muted small">${monthLabel(period)} · tahmini</span></div>`,
      `<div class="panel-body"><dl class="detail-list" data-period-estimate><div class="detail-row"><dt>Inference kullanımı</dt><dd>${money(spent)}</dd></div>`,
      attached.filter(d => discountState(d) === 'valid').map(d => `<div class="detail-row"><dt>${escape(d.name)} <span class="badge">%${d.rate}</span></dt><dd class="accent">−${money(spent * d.rate / 100)}</dd></div>`).join(''),
      `</dl><div class="divider"></div><div class="row between"><span>Tahmini toplam</span><strong class="mono" style="font-size:24px;font-weight:400" data-period-total>${money(spent - discount)}</strong></div>`,
      '<p class="muted small" style="margin:16px 0 0">Giriş, çıkış ve cache hit ayrı fiyatlandırılır; yalnızca başarılı istekler ücretlenir. Fatura, dönem başında geçerli indirim oranıyla kesilir.</p></div></section>',
      `<section class="panel"><div class="panel-head"><h2>Ödenecek tutar</h2></div><div class="panel-body"><div class="row between" style="margin-bottom:17px"><strong class="mono" style="font-size:24px;font-weight:400" data-amount-due-total>${money(due)}</strong><span class="muted small">${num(state.invoices.filter(i => i.remaining > 0).length)} açık fatura</span></div>`,
      `<p class="muted small" style="margin:0">Sonraki fatura: ${monthLabel(period)} dönemi, 1 ${monthLabel(shiftMonth(period, 1))} tarihinde kesilir.</p></div></section></div>`,
      `<section class="panel" style="margin-bottom:24px"><div class="panel-head"><h2>Abonelik indirimleri</h2><div class="row gap-sm"><span class="tag mono" data-discount-total>Geçerli toplam %${rate}</span>${admin && sub ? `<button class="btn" data-action="attach-discount">${icon('plus')} İndirim ata</button>` : ''}</div></div>`,
      '<div class="table-wrap"><table id="discount-table"><thead><tr><th>İndirim</th><th>Oran</th><th>Geçerlilik</th><th>Durum</th><th>İşlem</th></tr></thead><tbody>',
      attached.map(d => `<tr data-discount="${d.id}"><td>${escape(d.name)}</td><td class="mono">%${d.rate}</td><td class="muted small">${fmtDate(d.validFrom)} – ${d.validTo ? fmtDate(d.validTo) : 'süresiz'}</td><td>${DISCOUNT_STATUS[discountState(d)]}</td><td>${admin ? `<button class="table-action" data-detach-discount="${d.id}">Kaldır</button>` : ''}</td></tr>`).join('') || emptyRow(5, 'Bu aboneliğe tanımlı indirim yok.'),
      `</tbody></table></div><div class="table-footer"><span>Geçerli ve başlamamış indirimlerin toplamı %100’ü geçemez.</span>${sub ? `<span class="mono">Abonelik #${escape(sub.id)}</span>` : ''}</div></section>`,
      '<section class="panel" style="margin-bottom:24px"><div class="panel-head"><h2>Abonelik geçmişi</h2><span class="muted small">Aynı anda tek etkin abonelik</span></div>',
      '<div class="table-wrap"><table id="subscription-table"><thead><tr><th>Plan</th><th>Başlangıç</th><th>Bitiş</th><th>Durum</th></tr></thead><tbody>',
      history.map(s => `<tr><td>${escape(s.plan)}</td><td class="muted">${fmtDate(s.startedAt)}</td><td class="muted">${s.endedAt ? fmtDate(s.endedAt) : '—'}</td><td><span class="status ${s.endedAt ? 'muted' : ''}"><span class="dot"></span>${s.endedAt ? 'Sona erdi' : 'Etkin'}</span></td></tr>`).join('') || emptyRow(4, 'Abonelik yok.'),
      '</tbody></table></div></section>',
      spendPanel(),
      invoicesPanel()
    ].join('');
  }
  function invoiceRow(i) {
    return [
      `<tr data-invoice-row="${i.id}"><td class="mono">${escape(i.number)}</td><td>${monthLabel(i.period)}</td><td class="mono">${num(i.items.reduce((s, x) => s + x.requests, 0))}</td><td class="mono">${money(i.subtotal)}</td>`,
      `<td class="mono">${i.rate ? `−${money(i.discount)} <span class="muted">(%${i.rate})</span>` : '—'}</td><td class="mono">${money(i.total)}</td><td class="mono">${money(i.paid)}</td><td>${invoiceStatusView(i)}</td>`,
      `<td><div class="row gap-sm"><button class="table-action" data-invoice="${i.id}">İncele ${icon('external')}</button>${i.remaining > 0 && isAdmin() ? `<button class="table-action" data-pay-invoice="${i.id}">Öde</button>` : ''}</div></td></tr>`
    ].join('');
  }
  function invoicesPanel() {
    const invoices = state.invoices, payments = state.payments.slice().sort((a, b) => b.at.localeCompare(a.at));
    const due = invoices.reduce((s, i) => s + Math.max(0, i.remaining), 0);
    const open = customerLogs().filter(l => l.status === 'success' && monthKey(l.createdAt) === currentPeriod());
    return [
      `<div class="panel" style="margin-bottom:24px"><div class="panel-head"><h2>Faturalar</h2><span class="tag mono ${due > 0 ? '' : 'muted'}" data-amount-due>Ödenecek ${money(due)}</span></div>`,
      '<div class="table-wrap"><table id="invoice-table"><thead><tr><th>Fatura no</th><th>Dönem</th><th>İstek</th><th>Ara toplam</th><th>İndirim</th><th>Toplam</th><th>Ödenen</th><th>Durum</th><th>İşlem</th></tr></thead>',
      `<tbody>${invoices.map(invoiceRow).join('') || emptyRow(9, 'Henüz kesilmiş fatura yok.')}</tbody></table></div>`,
      `<div class="table-footer"><span>${monthLabel(currentPeriod())} açık dönem: ${num(open.length)} başarılı istek, ${money(usage(open).cost)} · fatura dönem sonunda kesilir.</span><span class="mono">USD</span></div></div>`,
      `<div class="panel"><div class="panel-head"><h2>Ödeme geçmişi</h2><span class="muted small">${payments.length} işlem</span></div>`,
      '<div class="table-wrap"><table id="payment-table"><thead><tr><th>Tarih</th><th>Fatura</th><th>Tutar</th><th>Yöntem</th><th>Referans</th><th>Durum</th></tr></thead>',
      `<tbody>${payments.map(p => `<tr><td class="muted">${fmtDate(p.at)} ${fmtTime(p.at).slice(0, 5)}</td><td class="mono">${escape(state.invoices.find(i => i.id === p.invoice)?.number || p.invoice)}</td><td class="mono">${money(p.amount)}</td><td>${PAYMENT_METHODS[p.method] || escape(p.method)}</td><td class="mono muted">${escape(p.reference)}</td><td>${paymentStatusView(p)}</td></tr>`).join('') || emptyRow(6, 'Henüz ödeme yok.')}</tbody></table></div></div>`
    ].join('');
  }
  function payModal(inv) {
    openModal('Fatura öde', [
      `<p class="mono">${escape(inv.number)} · ${monthLabel(inv.period)}</p>`,
      `<dl class="detail-list"><div class="detail-row"><dt>Fatura toplamı</dt><dd>${money(inv.total)}</dd></div><div class="detail-row"><dt>Ödenen</dt><dd>${money(inv.paid)}</dd></div><div class="detail-row"><dt>Kalan</dt><dd class="accent">${money(inv.remaining)}</dd></div></dl>`,
      `<form data-form="payment" data-invoice-id="${inv.id}" style="margin-top:18px"><input type="hidden" name="reference" value="${reference()}">`,
      field('Tutar (USD)', 'amount', '', 'number', `min="0.00000001" max="${inv.remaining}" step="any" value="${inv.remaining}"`),
      methodSelect(),
      '<p class="muted small">Kısmi ödeme yapılabilir; fazla ödeme reddedilir. Aynı form iki kez gönderilse de tek ödeme kaydedilir.</p>',
      actions('Ödemeyi gönder'), '</form>'
    ].join(''));
  }
  function invoiceDetail(inv) {
    const summary = [['İstek sayısı', num(inv.items.reduce((s, x) => s + x.requests, 0))], ['Ara toplam', money(inv.subtotal)], [`İndirim (%${inv.rate}, dönem başında geçerli oran)`, `−${money(inv.discount)}`], ['Toplam', money(inv.total)], ['Ödenen', money(inv.paid)], ['Kalan', money(inv.remaining)], ['Durum', invoiceStatusView(inv)]];
    openModal(`Fatura ${escape(inv.number)}`, [
      `<p>${escape(customer().name)} · ${monthLabel(inv.period)} · kesim ${fmtDate(inv.issuedAt)}</p>`,
      `<dl class="detail-list" data-invoice-summary>${summary.map(([l, v]) => `<div class="detail-row"><dt>${l}</dt><dd>${v}</dd></div>`).join('')}</dl>`,
      '<div class="divider"></div><h3 class="small">Model bazında</h3><div class="table-wrap"><table><thead><tr><th>Model</th><th>İstek</th><th>Tutar</th></tr></thead>',
      `<tbody>${inv.items.map(x => `<tr><td>${escape(x.model)}</td><td class="mono">${num(x.requests)}</td><td class="mono">${money(x.amount, 4)}</td></tr>`).join('') || emptyRow(3, 'Faturaya bağlı istek yok.')}</tbody></table></div>`,
      '<div class="divider"></div><h3 class="small">Ödemeler</h3><div class="table-wrap"><table><thead><tr><th>Tarih</th><th>Tutar</th><th>Yöntem</th><th>Durum</th></tr></thead>',
      `<tbody>${invoicePayments(inv).map(p => `<tr><td class="muted">${fmtDate(p.at)} ${fmtTime(p.at).slice(0, 5)}</td><td class="mono">${money(p.amount)}</td><td>${PAYMENT_METHODS[p.method] || escape(p.method)}</td><td>${paymentStatusView(p)}</td></tr>`).join('') || emptyRow(4, 'Henüz ödeme yok.')}</tbody></table></div>`,
      notice('İndirim ve tutarlar fatura kesildiği andaki anlık görüntüdür; sonradan değişen indirim veya fiyatlar geçmiş faturayı değiştirmez.'),
      `<div class="modal-actions"><button class="btn" data-action="close-modal">Kapat</button>${inv.remaining > 0 && isAdmin() ? `<button class="btn primary" data-pay-invoice="${inv.id}">Öde</button>` : ''}</div>`
    ].join(''), true);
  }
  function plansModal() {
    const plans = [['Developer', 'code', 'Kişisel geliştirme · Kullanım bazlı'], ['Team', 'users', 'Takımlar ve ortak projeler'], ['Enterprise', 'server', 'Organizasyon yönetimi']];
    const current = activeSub()?.plan;
    openModal('Abonelik planları', [
      '<p>Plan değiştirince mevcut abonelik sona erer ve yeni abonelik başlar; süresi dolmamış indirimler yeni aboneliğe taşınır.</p>',
      plans.map(([p, i, desc]) => `<button class="modal-model ${current === p ? 'selected' : ''}" data-plan="${p}">${icon(i)}<div class="grow"><strong>${p}</strong><small>${desc}</small></div>${current === p ? '<span class="badge">Seçili</span>' : '<span class="muted small">Seç</span>'}</button>`).join('')
    ].join(''));
  }
  function attachDiscountModal() {
    const sub = activeSub(), options = state.discounts.filter(d => discountState(d) !== 'expired' && !subDiscounts(sub).includes(d));
    openModal('İndirim ata', [
      `<p>${escape(sub.plan)} aboneliğine katalogdaki bir indirimi ekle. Geçerli ve başlamamış indirimlerin toplamı %100’ü geçemez.</p>`,
      options.length
        ? `<form data-form="attach-discount"><div class="form-field"><label for="field-discount">İndirim</label><select id="field-discount" name="discount">${options.map(d => `<option value="${d.id}">${escape(d.name)} · %${d.rate} · ${fmtDate(d.validFrom)} – ${d.validTo ? fmtDate(d.validTo) : 'süresiz'}</option>`).join('')}</select></div>${actions('İndirimi ata')}</form>`
        : '<p class="muted small">Atanabilecek indirim yok. Yeni indirimleri platform yöneticisi tanımlar.</p>'
    ].join(''));
  }

  // ---- Bakiye (bireysel) -------------------------------------------------------------------------------------
  function balance() {
    const b = state.balance || { available: 0, history: [] }, spent = monthSpend();
    const topups = b.history.filter(h => h.kind === 'topup');
    return [
      pageHeader('HESAP / BAKİYE', 'Bakiye', 'Bakiye yükle, kullanımını ve hareketlerini izle.', `<button class="btn primary" data-action="topup">${icon('plus')} Bakiye yükle</button>`),
      notice('Bireysel hesap ön ödemelidir: her başarılı istek bakiyeden düşer, bakiye yetmezse yeni istek “Yetersiz bakiye” ile reddedilir. Yükleme bu sürümde simülasyondur; kart bilgisi istenmez.'),
      '<div class="stats">',
      `<div class="stat" data-balance><div class="stat-label">${icon('card')}Kullanılabilir bakiye</div><div class="stat-value">${money(b.available, 4)}</div><div class="stat-foot">USD</div></div>`,
      `<div class="stat"><div class="stat-label">${icon('activity')}Bu ayın kullanımı</div><div class="stat-value">${money(spent)}</div><div class="stat-foot">${monthLabel(currentPeriod())}</div></div>`,
      `<div class="stat"><div class="stat-label">${icon('download')}Toplam yükleme</div><div class="stat-value">${money(topups.reduce((s, h) => s + h.amount, 0))}</div><div class="stat-foot">${num(topups.length)} işlem</div></div>`,
      '</div>',
      '<div class="panel"><div class="panel-head"><h2>Hareketler</h2><span class="muted small">Yüklemeler ve günlük kullanım</span></div>',
      '<div class="table-wrap"><table id="balance-table"><thead><tr><th>Tarih</th><th>Hareket</th><th>Tutar</th></tr></thead>',
      `<tbody>${b.history.map(h => `<tr data-balance-row="${h.kind}"><td class="muted">${fmtDate(h.at)}${h.kind === 'topup' ? ` ${fmtTime(h.at).slice(0, 5)}` : ''}</td><td>${h.kind === 'topup' ? 'Yükleme' : `Kullanım · ${num(h.requests)} istek`}</td><td class="mono ${h.kind === 'topup' ? 'accent' : ''}">${h.kind === 'topup' ? '+' : '−'}${money(Math.abs(h.amount), 4)}</td></tr>`).join('') || emptyRow(3, 'Henüz hareket yok. İlk istekten önce bakiye yükle.')}</tbody></table></div></div>`
    ].join('');
  }
  function topupModal() {
    openModal('Bakiye yükle', [
      `<form data-form="topup"><input type="hidden" name="reference" value="${reference()}">`,
      field('Tutar (USD)', 'amount', '', 'number', 'min="0.01" max="1000" step="0.01" value="10"'),
      methodSelect(),
      '<p class="muted small">Gerçek ödeme alınmaz. Aynı form iki kez gönderilse de tek yükleme kaydedilir.</p>',
      actions('Yükle'), '</form>'
    ].join(''));
  }

  U.provide({ activeSub, sidebarUsage, spendReport });

  U.register({
    state: { subscriptions: [], discounts: [], subscriptionDiscounts: [], appliedRate: 0, invoices: [], payments: [], balance: null, spend: {} },
    filters: { spendMonth: currentPeriod() },
    pages: [
      { id: 'billing', section: 'management', order: 30, icon: 'card', label: 'Faturalandırma', render: billing, visible: isOrg },
      { id: 'balance', section: 'management', order: 30, icon: 'card', label: 'Bakiye', render: balance, visible: () => !isOrg() }
    ],
    actions: { 'plans': plansModal, 'attach-discount': attachDiscountModal, 'topup': topupModal },
    change: { '#spend-month': act(async el => { state.filters.spendMonth = el.value; await spendReport(el.value); U.render(); }) },
    click: {
      plan: act(async plan => {
        if (activeSub()?.plan === plan) { closeModal(); return; }
        await api('/api/subscription', { method: 'POST', body: { plan } });
        closeModal(); await U.reload(); toast(`${plan} planı başladı.`);
      }),
      detachDiscount: act(async id => {
        const disc = state.discounts.find(x => x.id === id);
        await api(`/api/subscription/discounts/${id}`, { method: 'DELETE' });
        await U.reload(); toast(`${disc.name} abonelikten kaldırıldı.`);
      }),
      invoice: id => invoiceDetail(state.invoices.find(i => i.id === id)),
      payInvoice: id => payModal(state.invoices.find(i => i.id === id))
    },
    forms: {
      payment: act(async (f, v) => {
        const inv = state.invoices.find(i => i.id === f.dataset.invoiceId), amount = Number(v.amount);
        if (!Number.isFinite(amount) || amount <= 0) { toast('Pozitif bir tutar gir.'); return; }
        const result = await api(`/api/invoices/${inv.id}/payments`, { method: 'POST', body: { amount: v.amount, ...paymentOption(v.method), reference: v.reference } });
        closeModal(); await U.reload();
        toast(result.replayed ? 'Bu ödeme zaten işlenmişti; ikinci kayıt oluşturulmadı.'
          : result.paymentStatus === 'success' ? `${money(amount)} ödeme kaydedildi; fatura ${INVOICE_STATUS[result.invoiceStatus]?.[0].toLocaleLowerCase('tr') || result.invoiceStatus}.`
          : 'Ödeme başarısız oldu; fatura tutarı değişmedi.');
      }),
      'attach-discount': act(async (f, v) => {
        const disc = state.discounts.find(x => x.id === v.discount);
        await api('/api/subscription/discounts', { method: 'POST', body: { discountId: Number(v.discount) } });
        closeModal(); await U.reload(); toast(`${disc.name} aboneliğe atandı.`);
      }),
      topup: act(async (f, v) => {
        const result = await api('/api/balance/topups', { method: 'POST', body: { amount: Number(v.amount).toFixed(2), ...paymentOption(v.method), reference: v.reference } });
        closeModal(); await U.reload();
        toast(result.replayed ? 'Bu yükleme zaten işlenmişti; tekrar tahsil edilmedi.' : result.paymentStatus === 'success' ? `${money(v.amount)} yüklendi.` : 'Ödeme başarısız oldu; bakiye değişmedi.');
      })
    }
  });
})();
