/* Canlı API ile sağlayıcı paneli (U6) — sahibi: Ural Şenyılmaz.
   Anıl'ın canlı hesap kabuğuna (src/accounts.js, U.accounts.views) ekran olarak eklenir; yalnızca sağlayıcı
   hesabında görünür. Kabuk yoksa (statik ön izleme, demo, testler) hiçbir şey yapmaz; demo paneli src/models.js'dir.
   Sağlayıcı yalnızca kendi modellerini, fiyatlarını ve toplu istatistiklerini görür; müşteri bilgisi gösterilmez. */
(() => {
  const U = window.UKUS;
  if (!U || !U.accounts || !U.api) return;
  const { views, draw, input, back, safe, notice } = U.accounts;
  const api = U.api;

  const price = v => '$' + Number(v).toFixed(3);
  const money = v => '$' + Number(v).toFixed(4);
  const when = v => v ? new Date(v).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' }) : '—';
  const form = (op, fields, label) => `<form data-live="provider" data-op="${op}">${fields}<button class="btn primary">${safe(label)}</button></form>`;
  const hidden = (name, value) => `<input type="hidden" name="${name}" value="${safe(value)}">`;
  const number = (label, name, attrs = 'min="0" step="0.00000001"') => input(label, name, 'number', attrs);
  const thisMonth = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit' }).format(new Date()).slice(0, 7);
  let period = null, openModel = null;

  async function section(path, render) {
    try { return render(await api(path)); }
    catch (error) { if (error.status === 501) return `<p class="muted" data-pending>${safe(error.message)}</p>`; throw error; }
  }

  /* API zamanları UTC'dir ve saat dilimi işareti taşımaz ("2026-09-30T21:00:00"). */
  const utc = v => new Date(/(Z|[+-]\d\d:\d\d)$/.test(v) ? v : v + 'Z');
  /* Fiyat dönemleri eskiden yeniye gelir; şimdi geçerli olan, başlangıcı geçmişte kalan en yeni dönemdir. */
  function priceTable(periods) {
    const now = Date.now();
    const current = [...periods].reverse().find(p => utc(p.validFrom).getTime() <= now);
    const label = p => p === current ? 'Geçerli' : utc(p.validFrom).getTime() > now ? 'Planlandı' : 'Geçmiş';
    return `<table data-prices><thead><tr><th>Başlangıç</th><th>Giriş / 1M</th><th>Çıkış / 1M</th><th>Cache hit / 1M</th><th></th></tr></thead><tbody>${
      periods.map(p => `<tr data-price="${safe(p.id)}"><td>${safe(when(utc(p.validFrom)))}</td><td>${price(p.inputPrice)}</td><td>${price(p.outputPrice)}</td><td>${price(p.cacheHitPrice)}</td><td>${label(p)}</td></tr>`).join('')}</tbody></table>`;
  }

  async function panel(user) {
    period = period || thisMonth();
    const [me, models] = await Promise.all([api('/api/provider'), api('/api/provider/models')]);
    const prices = openModel ? await api(`/api/provider/models/${encodeURIComponent(openModel)}/prices`) : null;
    const stats = await section(`/api/provider/stats?period=${encodeURIComponent(period)}`, items => items.length
      ? `<table data-stats><thead><tr><th>Model</th><th>İstek</th><th>Başarı</th><th>Hata / iptal</th><th>Giriş / çıkış token</th><th>Cache hit</th><th>Gelir</th></tr></thead><tbody>${
        items.map(s => `<tr data-stat="${safe(s.modelId)}"><td>${safe(s.modelName)}${s.isActive ? '' : ' <small>(yayında değil)</small>'}</td><td>${safe(s.requests)}</td><td>${s.successRate == null ? '—' : (Number(s.successRate) * 100).toFixed(1) + '%'}</td><td>${safe(s.errors)} / ${safe(s.cancelled)}</td><td>${safe(s.inputTokens)} / ${safe(s.outputTokens)}</td><td>${safe(s.cacheHitTokens)}</td><td>${money(s.revenue)}</td></tr>`).join('')}</tbody></table>`
      : '<p class="muted">Model yok.</p>');
    const chosen = models.find(m => String(m.id) === String(openModel));
    draw(`Sağlayıcı paneli · ${me.name}`, back
      + `<p data-capacity>Kapasite: ${safe(me.running)} çalışan / ${safe(me.maxInstances)} eşzamanlı instance. Bütün modellerin ortak havuzu.</p>`
      + form('capacity', input('Eşzamanlı instance', 'maxInstances', 'number', `min="1" value="${safe(me.maxInstances)}"`), 'Kapasiteyi kaydet')
      + `<h2>Modeller</h2><table data-models><thead><tr><th>Model</th><th>Durum</th><th>Çalışan</th><th></th></tr></thead><tbody>${
        models.map(m => `<tr data-model="${safe(m.id)}"><td>${safe(m.name)}</td><td>${m.isActive ? 'Yayında' : 'Yayında değil'}</td><td>${safe(m.running)}</td><td>${
          form('toggle', hidden('modelId', m.id) + hidden('isActive', m.isActive ? 'false' : 'true'), m.isActive ? 'Yayından kaldır' : 'Yayına al')}${
          form('prices', hidden('modelId', m.id), 'Fiyatlar')}</td></tr>`).join('')}</tbody></table>`
      + (chosen ? `<h2>${safe(chosen.name)} fiyat dönemleri</h2>${priceTable(prices)}`
        + form('price', hidden('modelId', chosen.id) + number('Giriş / 1M', 'inputPrice') + number('Çıkış / 1M', 'outputPrice') + number('Cache hit / 1M', 'cacheHitPrice')
          + input('Başlangıç (gelecekte)', 'validFrom', 'datetime-local'), 'Yeni fiyat dönemi aç') : '')
      + '<h2>Yeni model</h2>' + form('model', input('Model adı', 'name', 'text', 'maxlength="120"') + number('Giriş / 1M', 'inputPrice') + number('Çıkış / 1M', 'outputPrice') + number('Cache hit / 1M', 'cacheHitPrice'), 'Model ekle')
      + `<h2>Kullanım</h2>${form('period', input('Dönem', 'period', 'month', `value="${safe(period)}"`), 'Göster')}${stats}`
      + '<p class="muted small">İstatistikler toplu hesaplanır; müşteri, proje ya da anahtar bilgisi gösterilmez.</p>');
  }

  /* datetime-local tarayıcının saatindedir; sunucuya UTC olarak gönderilir. */
  const toUtc = local => new Date(local).toISOString();

  views.push({
    id: 'provider', label: 'Sağlayıcı paneli',
    visible: user => user.kind === 'provider' && !user.mustChangePassword,
    open: user => { openModel = null; return panel(user); },
    async submit(values, user, f) {
      const op = f.dataset.op;
      let message = '';
      if (op === 'capacity') {
        await api('/api/provider', { method: 'PATCH', body: { maxInstances: Number(values.maxInstances) } });
        message = 'Kapasite kaydedildi.';
      } else if (op === 'toggle') {
        const r = await api(`/api/provider/models/${encodeURIComponent(values.modelId)}`, { method: 'PATCH', body: { isActive: values.isActive === 'true' } });
        message = r.isActive ? `${r.name} yayında.` : `${r.name} yayından kaldırıldı. Geçmiş istekler değişmez; yeni istek açılamaz.`;
      } else if (op === 'prices') {
        openModel = values.modelId;
      } else if (op === 'price') {
        await api(`/api/provider/models/${encodeURIComponent(values.modelId)}/prices`, { method: 'POST',
          body: { inputPrice: values.inputPrice, outputPrice: values.outputPrice, cacheHitPrice: values.cacheHitPrice, validFrom: toUtc(values.validFrom) } });
        openModel = values.modelId;
        message = 'Yeni fiyat dönemi açıldı. Önceki dönemdeki istekler eski fiyatla kalır.';
      } else if (op === 'model') {
        const r = await api('/api/provider/models', { method: 'POST',
          body: { name: values.name, inputPrice: values.inputPrice, outputPrice: values.outputPrice, cacheHitPrice: values.cacheHitPrice } });
        openModel = r.id;
        message = `${r.name} eklendi ve yayında.`;
      } else if (op === 'period') {
        period = values.period || thisMonth();
      }
      await panel(user);
      if (message) notice(message);
    }
  });
})();
