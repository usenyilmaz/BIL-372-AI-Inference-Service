/* Canlı API ile Modeller, API anahtarları ve İstek kayıtları ekranları (U5) — sahibi: Ural Şenyılmaz.
   Anıl'ın canlı hesap kabuğuna (src/accounts.js, U.accounts.views) ekran olarak eklenir. Kabuk yoksa (statik ön
   izleme, demo, testler) hiçbir şey yapmaz; demo ekranları src/models.js, src/access.js ve src/inference.js'dir.
   Düz API anahtarı yalnızca oluşturulduğu cevapta bir kez gösterilir; sunucu onu saklamaz. */
(() => {
  const U = window.UKUS;
  if (!U || !U.accounts || !U.api) return;
  const { views, draw, input, back, safe, notice } = U.accounts;
  const api = U.api;

  const customer = user => ['individual', 'organization'].includes(user.kind) && !user.mustChangePassword;
  const price = v => v == null ? '—' : '$' + Number(v).toFixed(3);
  const money = v => '$' + Number(v).toFixed(6);
  const when = v => v ? new Date(v).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' }) : '—';
  const STATUS = { running: 'Çalışıyor', success: 'Başarılı', error: 'Hata', cancelled: 'İptal edildi' };
  const form = (view, op, fields, label, extra = '') =>
    `<form data-live="${view}" data-op="${op}" ${extra}>${fields}<button class="btn primary">${safe(label)}</button></form>`;
  const hidden = (name, value) => `<input type="hidden" name="${name}" value="${safe(value)}">`;

  /* 501 "henüz yazılmadı" yanıtı ekranın geri kalanını durdurmaz; mesaj o bölümde görünür. */
  async function section(path, render) {
    try { return render(await api(path)); }
    catch (error) { if (error.status === 501) return `<p class="muted" data-pending>${safe(error.message)}</p>`; throw error; }
  }
  async function projectsOf() {
    try { return await api('/api/projects'); } catch (error) { if (error.status === 501) return null; throw error; }
  }

  // ---- Modeller --------------------------------------------------------------------------------------------------
  async function models() {
    const table = await section('/api/models', items => items.length
      ? `<table data-models><thead><tr><th>Model</th><th>Sağlayıcı</th><th>Giriş / 1M</th><th>Çıkış / 1M</th><th>Cache hit / 1M</th><th>Sonraki fiyat</th></tr></thead><tbody>${
        items.map(m => `<tr data-model="${safe(m.id)}"><td>${safe(m.name)}</td><td>${safe(m.providerName)}</td><td>${price(m.inputPrice)}</td><td>${price(m.outputPrice)}</td><td>${price(m.cacheHitPrice)}</td><td>${
          m.nextValidFrom ? `${price(m.nextInputPrice)} / ${price(m.nextOutputPrice)} · ${safe(when(m.nextValidFrom))}` : '—'}</td></tr>`).join('')}</tbody></table>`
      : '<p class="muted">Yayında model yok.</p>');
    draw('Modeller', back + '<p class="tag">Beta: bütün modeller tek bir yerel modele yönlendirilir; ücret seçilen modelin fiyatıyla hesaplanır.</p>' + table);
  }
  views.push({ id: 'models', label: 'Modeller', visible: customer, open: models });

  // ---- API anahtarları -----------------------------------------------------------------------------------------
  let shownKey = null;     // yalnızca oluşturma cevabından sonraki tek çizim için
  async function keyList(user) {
    const projects = await projectsOf();
    const list = await section('/api/keys', items => items.length
      ? `<table data-keys><thead><tr><th>Ad</th><th>Proje</th><th>Sahip</th><th>Anahtar</th><th>Oluşturma</th><th>Durum</th><th></th></tr></thead><tbody>${
        items.map(k => `<tr data-key="${safe(k.id)}"><td>${safe(k.label)}</td><td>${safe(k.projectName)}</td><td>${safe(k.ownerName || '—')}</td><td class="mono">uk_…${safe(k.hint)}</td><td>${safe(when(k.createdAt))}</td><td>${k.revokedAt ? `İptal edildi (${safe(when(k.revokedAt))})` : 'Etkin'}</td><td>${
          !k.revokedAt && user.role !== 'viewer' && (user.kind === 'individual' || user.role === 'admin' || String(k.ownerUserId) === String(user.id))
            ? form('keys', 'revoke', hidden('keyId', k.id), 'İptal et') : ''}</td></tr>`).join('')}</tbody></table>`
      : '<p class="muted">Anahtar yok.</p>');
    const create = user.role === 'viewer' ? '<p class="muted">Görüntüleyici rolü anahtar oluşturamaz.</p>'
      : projects === null ? '<p class="muted" data-pending>Proje listesi henüz yazılmadı; anahtar oluşturmak için proje gerekir.</p>'
      : form('keys', 'create', `<label class="field">Proje<select name="projectId">${projects.map(p => `<option value="${safe(p.id)}">${safe(p.name)}</option>`).join('')}</select></label>${input('Anahtar adı', 'label', 'text', 'maxlength="120"')}`, 'Anahtar oluştur');
    const fresh = shownKey ? `<div class="panel" data-new-key><p><strong>Yeni anahtarını şimdi kopyala.</strong> Bu anahtar bir daha gösterilmez; sunucu yalnızca özetini saklar.</p><code>${safe(shownKey)}</code></div>` : '';
    shownKey = null;
    draw('API anahtarları', back + fresh + list + create);
  }
  views.push({
    id: 'keys', label: 'API anahtarları', visible: customer, open: keyList,
    async submit(values, user, f) {
      if (f.dataset.op === 'create') {
        const created = await api('/api/keys', { method: 'POST', body: { projectId: Number(values.projectId), label: values.label } });
        shownKey = created.key;
        await keyList(user);
        notice(`"${created.label}" oluşturuldu.`);
      } else if (f.dataset.op === 'revoke') {
        await api(`/api/keys/${encodeURIComponent(values.keyId)}`, { method: 'DELETE' });
        await keyList(user);
        notice('Anahtar iptal edildi. Bu anahtarla yeni istek yapılamaz; geçmiş kayıtlar durur.');
      }
    }
  });

  // ---- İstek kayıtları ----------------------------------------------------------------------------------------
  let filters = { page: 1 };
  let lastPage = null;
  const query = () => '?' + new URLSearchParams(Object.entries(filters).filter(([, v]) => v !== '' && v != null).map(([k, v]) => [k, String(v)])).toString();
  async function logs(user) {
    const [projects, catalog] = await Promise.all([projectsOf(), api('/api/models').catch(e => { if (e.status === 501) return null; throw e; })]);
    const select = (name, label, items) => `<label class="field">${label}<select name="${name}"><option value="">Tümü</option>${
      (items || []).map(([v, t]) => `<option value="${safe(v)}" ${String(filters[name] ?? '') === String(v) ? 'selected' : ''}>${safe(t)}</option>`).join('')}</select></label>`;
    const date = (name, label) => `<label class="field">${label}<input type="date" name="${name}" value="${safe(filters[name] || '')}"></label>`;
    const filterForm = form('requests', 'filter', select('projectId', 'Proje', projects && projects.map(p => [p.id, p.name]))
      + select('modelId', 'Model', catalog && catalog.map(m => [m.id, m.name])) + select('status', 'Durum', Object.entries(STATUS))
      + date('from', 'Başlangıç') + date('to', 'Bitiş'), 'Filtrele');
    lastPage = null;
    const table = await section('/api/requests' + query(), result => {
      lastPage = result;
      const pages = Math.max(1, Math.ceil(result.total / result.pageSize));
      return (result.items.length
        ? `<table data-requests><thead><tr><th>İstek</th><th>Proje / anahtar</th><th>Model</th><th>Giriş / çıkış</th><th>Cache hit</th><th>Süre</th><th>Maliyet</th><th>Durum</th></tr></thead><tbody>${
          result.items.map(r => `<tr data-request="${safe(r.id)}"><td class="mono">${safe(r.id)}<br><small>${safe(when(r.createdAt))}</small></td><td>${safe(r.projectName)} · ${safe(r.keyLabel)}</td><td>${safe(r.modelName)}<br><small>${safe(r.providerName)}${r.servedModel ? ` · yanıtlayan: ${safe(r.servedModel)}` : ''}</small></td><td>${safe(r.inputTokens)} / ${safe(r.outputTokens)}</td><td>${safe(r.cacheHitTokens)}</td><td>${r.durationMs == null ? '—' : safe(r.durationMs) + ' ms'}</td><td>${r.status === 'running' ? '—' : money(r.cost)}</td><td>${safe(STATUS[r.status] || r.status)}${r.errorCode ? ` <small>(${safe(r.errorCode)})</small>` : ''}</td></tr>`).join('')}</tbody></table>`
        : '<p class="muted">Filtreye uyan kayıt yok.</p>')
        + `<p data-pager>Toplam ${safe(result.total)} kayıt · sayfa ${safe(result.page)} / ${pages} `
        + (result.page > 1 ? form('requests', 'page', hidden('page', result.page - 1), 'Önceki') : '')
        + (result.page < pages ? form('requests', 'page', hidden('page', result.page + 1), 'Sonraki') : '')
        + (result.items.length ? '<button class="btn" type="button" data-export-requests>Bu sayfayı CSV indir</button>' : '') + '</p>';
    });
    draw('İstek kayıtları', back + filterForm + table);
    const exportButton = document.querySelector('[data-export-requests]');
    if (exportButton) exportButton.addEventListener('click', () => download(lastPage.items));
  }
  function csv(items) {
    const cols = ['id', 'createdAt', 'projectName', 'keyLabel', 'modelName', 'providerName', 'servedModel', 'status', 'errorCode', 'inputTokens', 'outputTokens', 'cacheHitTokens', 'durationMs', 'cost'];
    const cell = v => { const s = v == null ? '' : String(v); return /[",\n;]/.test(s) || /^[=+\-@]/.test(s) ? `"${(/^[=+\-@]/.test(s) ? "'" : '') + s.replace(/"/g, '""')}"` : s; };
    return [cols.join(','), ...items.map(r => cols.map(c => cell(r[c])).join(','))].join('\n');
  }
  function download(items) {
    const url = URL.createObjectURL(new Blob(['﻿' + csv(items)], { type: 'text/csv;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: 'istek-kayitlari.csv' });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  views.push({
    id: 'requests', label: 'İstek kayıtları', visible: customer, open: user => { filters = { page: 1 }; return logs(user); },
    async submit(values, user, f) {
      if (f.dataset.op === 'filter') filters = { ...values, page: 1 };
      else if (f.dataset.op === 'page') filters = { ...filters, page: Number(values.page) };
      await logs(user);
    }
  });

  U.catalogLive = { csv };
})();
