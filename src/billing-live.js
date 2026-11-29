/* Canlı API ile bakiye (bireysel) ve faturalandırma (kurumsal) ekranları — sahibi: Yavuz Selim Oktar.
   Anıl'ın canlı hesap kabuğuna (src/accounts.js, U.accounts.views) ekran olarak eklenir. Kabuk yoksa
   (statik ön izleme, demo, testler) hiçbir şey yapmaz; demo ekranı src/billing.js'dir. */
(() => {
  const U = window.UKUS;
  if (!U || !U.accounts || !U.api) return;
  const { views, draw, input, back, safe, notice } = U.accounts;
  const api = U.api;

  const money = (value, digits = 2) => '$' + Number(value).toFixed(digits);
  const date = value => value ? new Date(value).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' }) : '—';
  const newReference = () => (window.crypto && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, '');
  const METHODS = '<option value="saved">Kayıtlı ödeme yöntemi (simülasyon)</option><option value="transfer">Havale (simülasyon)</option><option value="fail">Başarısız ödeme (simülasyon)</option>';
  const STATES = { active: 'Etkin', upcoming: 'Başlamadı', expired: 'Süresi doldu' };
  const INVOICE_STATES = { open: 'Bekliyor', partial: 'Kısmen ödendi', paid: 'Ödendi' };
  const form = (view, op, fields, label, extra = '') =>
    `<form data-live="${view}" data-op="${op}" ${extra}>${fields}<button class="btn primary">${safe(label)}</button></form>`;
  const hidden = (name, value) => `<input type="hidden" name="${name}" value="${safe(value)}">`;

  /* 501 "henüz yazılmadı" yanıtı ekranın geri kalanını durdurmaz; mesaj o bölümde görünür. */
  async function section(path, render) {
    try { return render(await api(path)); }
    catch (error) { if (error.status === 501) return `<p class="muted">${safe(error.message)}</p>`; throw error; }
  }

  // ---- Bireysel: bakiye --------------------------------------------------------------------------------------------
  async function balance(user, message) {
    const current = await api('/api/balance');
    const history = await section('/api/balance/history', rows => rows.length ? `<table><thead><tr><th>Tarih</th><th>Hareket</th><th>Tutar</th></tr></thead><tbody>${
      rows.map(r => `<tr data-balance-row="${safe(r.kind)}"><td>${safe(date(r.at))}</td><td>${r.kind === 'topup' ? 'Yükleme' : `Kullanım (${safe(r.requests)} istek)`}</td><td>${r.kind === 'topup' ? '+' : '−'}${money(Math.abs(r.amount), 4)}</td></tr>`).join('')
    }</tbody></table>` : '<p>Henüz hareket yok.</p>');
    draw('Bakiye', [
      back,
      `<p class="billing-balance" data-balance>Kullanılabilir bakiye: <strong>${money(current.available, 4)}</strong></p>`,
      '<p class="muted">Bireysel hesap ön ödemelidir: önce bakiye yüklenir, her istek bakiyeden düşer. Bakiye yetmezse yeni istek "Yetersiz bakiye" ile reddedilir. Kullanım faturası kesilmez.</p>',
      '<h2>Bakiye yükle</h2>',
      form('balance', 'topup', [
        input('Tutar (USD)', 'amount', 'number', 'min="0.01" max="1000" step="0.01" value="5"'),
        `<label class="field">Ödeme yöntemi<select name="method">${METHODS}</select></label>`,
        hidden('reference', newReference()),
        '<p class="muted">Gerçek ödeme alınmaz; kart bilgisi istenmez.</p>'
      ].join(''), 'Yükle'),
      '<h2>Hareketler</h2>', history
    ].join(''));
    if (message) notice(message);
  }

  views.push({
    id: 'balance', label: 'Bakiye',
    visible: user => user.kind === 'individual' && !user.mustChangePassword,
    open: user => balance(user),
    async submit(values, user) {
      const result = await api('/api/balance/topups', { method: 'POST', body: { amount: values.amount, method: values.method, reference: values.reference } });
      const message = result.paymentStatus === 'success'
        ? (result.replayed ? 'Bu yükleme zaten işlendi; tekrar tahsil edilmedi.' : `${money(values.amount)} yüklendi. Gerçek ödeme yapılmadı.`)
        : 'Ödeme başarısız (simülasyon); bakiye değişmedi.';
      await balance(user, message);
    }
  });

  // ---- Kurumsal: abonelik, indirim, fatura -------------------------------------------------------------------------
  async function billing(user, message) {
    const admin = user.role === 'admin';
    const sub = await api('/api/subscription');
    const catalog = admin ? await api('/api/discounts') : [];
    const attached = new Set(sub.discounts.map(d => d.id));
    const offer = catalog.filter(d => d.state !== 'expired' && !attached.has(d.id));
    const discountRows = sub.discounts.map(d => `<tr data-discount="${safe(d.id)}"><td>${safe(d.name)}</td><td>%${safe(Number(d.rate))}</td><td>${safe(STATES[d.state])}</td><td>${safe(date(d.validTo))}</td><td>${
      admin ? form('billing', 'detach', hidden('discountId', d.id), 'Kaldır') : ''}</td></tr>`).join('');
    const invoices = await section('/api/invoices', rows => rows.length ? `<table><thead><tr><th>Dönem</th><th>Toplam</th><th>Ödenen</th><th>Kalan</th><th>Durum</th><th></th></tr></thead><tbody>${
      rows.map(r => `<tr data-invoice-row="${safe(r.period)}"><td>${safe(r.period)}</td><td>${money(r.total, 4)}</td><td>${money(r.paid, 4)}</td><td>${money(r.remaining, 4)}</td><td>${safe(INVOICE_STATES[r.status] || r.status)}</td><td>${
        admin && r.status !== 'paid' ? form('billing', 'pay', [hidden('invoiceId', r.id), hidden('reference', newReference()),
          input('Tutar', 'amount', 'number', `min="0.00000001" step="any" value="${safe(r.remaining)}"`),
          `<label class="field">Yöntem<select name="method">${METHODS}</select></label>`].join(''), 'Öde') : ''}</td></tr>`).join('')
    }</tbody></table>` : '<p>Henüz fatura yok. Kapanan her ay için fatura kesilir.</p>');
    draw('Faturalandırma', [
      back,
      `<p data-plan>Plan: <strong>${safe(sub.current ? sub.current.plan : 'Yok')}</strong> · uygulanan indirim %${safe(Number(sub.appliedRate))}</p>`,
      admin ? form('billing', 'plan', `<label class="field">Plan<select name="plan">${['Developer', 'Team', 'Enterprise'].map(p =>
        `<option${sub.current && sub.current.plan === p ? ' selected' : ''}>${p}</option>`).join('')}</select></label>`, 'Planı değiştir') : '',
      '<h2>İndirimler</h2>',
      discountRows ? `<table><thead><tr><th>Ad</th><th>Oran</th><th>Durum</th><th>Bitiş</th><th></th></tr></thead><tbody>${discountRows}</tbody></table>` : '<p>Bu abonelikte indirim yok.</p>',
      admin && offer.length ? form('billing', 'attach', `<label class="field">Katalogdan indirim<select name="discountId">${
        offer.map(d => `<option value="${safe(d.id)}">${safe(d.name)} (%${safe(Number(d.rate))})</option>`).join('')}</select></label>`, 'İndirim ekle') : '',
      '<h2>Faturalar</h2>', invoices,
      '<h2>Abonelik geçmişi</h2>',
      `<ul>${sub.history.map(s => `<li>${safe(s.plan)} · ${safe(date(s.startedAt))} – ${s.endedAt ? safe(date(s.endedAt)) : 'Etkin'}</li>`).join('')}</ul>`
    ].join(''));
    if (message) notice(message);
  }

  views.push({
    id: 'billing', label: 'Faturalandırma',
    visible: user => user.kind === 'organization' && !user.mustChangePassword,
    open: user => billing(user),
    async submit(values, user, f) {
      const op = f.dataset.op;
      let message = '';
      if (op === 'plan') {
        const r = await api('/api/subscription', { method: 'POST', body: { plan: values.plan } });
        message = r.changed ? `Plan ${values.plan} oldu; eski abonelik sona erdi.` : 'Plan zaten bu.';
      } else if (op === 'attach') {
        await api('/api/subscription/discounts', { method: 'POST', body: { discountId: Number(values.discountId) } });
        message = 'İndirim eklendi.';
      } else if (op === 'detach') {
        await api(`/api/subscription/discounts/${encodeURIComponent(values.discountId)}`, { method: 'DELETE' });
        message = 'İndirim kaldırıldı.';
      } else if (op === 'pay') {
        const r = await api(`/api/invoices/${encodeURIComponent(values.invoiceId)}/payments`, { method: 'POST',
          body: { amount: values.amount, method: values.method, reference: values.reference } });
        message = r.replayed ? 'Bu ödeme zaten işlendi.' : r.paymentStatus === 'success'
          ? `Ödeme kaydedildi (${INVOICE_STATES[r.invoiceStatus] || r.invoiceStatus}). Gerçek ödeme yapılmadı.` : 'Ödeme başarısız (simülasyon).';
      }
      await billing(user, message);
    }
  });
})();
