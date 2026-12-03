/* Sağlayıcı, model ve fiyatlandırma — sahibi: Ural Şenyılmaz.
   Tablolar: Provider, AIModel, ModelPrice. Ekranlar: Modeller, Sağlayıcı paneli.
   Uçlar: /api/models (katalog), /api/provider/* (sağlayıcı hesabı; backend/catalog/provider.py). */
(() => {
  'use strict';
  const U = window.UKUS;
  const { D, state, $, escape, money, num, pct, compact, icon, fmtDate, localInput, fromLocalInput, monthLabel, currentPeriod, shiftMonth,
    notice, emptyRow, pageHeader, field, actions, openModal, closeModal, toast, render, api, act } = U;

  const model = id => D.models.find(x => x.id === (id || state.model));
  const getProvider = id => state.providers.find(p => p.id === id);
  const providerFor = m => getProvider(m.providerId) || { id: m.providerId, name: '—' };
  // Yayından kaldırılan model sağlayıcısını ve geçmişini korur ama yeni istek alamaz.
  const isActiveModel = m => m.active !== false;
  const providerMark = m => `<span class="provider-dot ${m.color}">${escape(m.letter)}</span>`;
  // ModelPrice dönemleri: başlangıcı verilen andan sonra olmayan son dönem geçerlidir.
  const pricePeriods = modelId => D.prices.filter(p => p.model === modelId).sort((a, b) => a.validFrom.localeCompare(b.validFrom));
  const priceAt = (modelId, at) => { const t = at ? Date.parse(at) : Date.now(); return pricePeriods(modelId).filter(p => Date.parse(p.validFrom) <= t).at(-1); };
  const priceById = id => D.prices.find(p => p.id === id);
  const nextPrice = modelId => pricePeriods(modelId).find(p => Date.parse(p.validFrom) > Date.now());
  // Kim yanıt verir: sağlayıcının kendi sunucusu (cevap vermezse yerel yedek) ya da doğrudan yerel llama.cpp.
  const servedTag = m => m.servedBy === 'provider'
    ? `<span class="tag" title="İstekler sağlayıcının kendi sunucusuna gider; sunucu cevap vermezse yerel model yedek olarak yanıtlar.">${icon('server')} Sağlayıcı sunucusu</span>`
    : `<span class="tag muted" title="Sağlayıcının kendi sunucusu yok; istekleri platformun yerel modeli (llama.cpp) yanıtlar.">${icon('bolt')} Yerel model</span>`;
  const priced = (modelId, key, digits = 3) => { const p = priceAt(modelId); return p ? money(p[key], digits) : '—'; };
  // Bağlam penceresi (#52): modelin sınırı; yerel model yanıtlıyorsa yerel sunucunun bağlamıyla (n_ctx) küçük olanı.
  const localContext = () => state.inference?.contextLength || null;
  const contextWindow = m => {
    if (!m?.contextLength) return null;
    return m.servedBy === 'provider' || !localContext() ? m.contextLength : Math.min(m.contextLength, localContext());
  };
  const tokens = n => n == null ? '—' : `${compact(n)} token`;
  const contextText = m => {
    if (!m?.contextLength) return '—';
    const local = localContext();
    if (m.servedBy === 'provider') return local && local < m.contextLength ? `${tokens(m.contextLength)} (yerel yedek: ${compact(local)})` : tokens(m.contextLength);
    return local && local < m.contextLength ? `${tokens(local)} (model: ${compact(m.contextLength)}, yerel sunucu sınırı)` : tokens(m.contextLength);
  };

  // ---- Model kataloğu ---------------------------------------------------------------------------------------------
  function filteredModels() {
    const q = state.filters.modelSearch.toLocaleLowerCase('tr');
    return D.models.filter(m => isActiveModel(m)
      && (state.filters.provider === 'all' || providerFor(m).name === state.filters.provider)
      && [m.name, providerFor(m).name].join(' ').toLocaleLowerCase('tr').includes(q));
  }
  function modelCard(m) {
    const pr = priceAt(m.id), next = nextPrice(m.id), customer = Boolean(U.user.customerId);
    return [
      `<article class="model-card"><div class="row">${providerMark(m)}<div><h2>${escape(m.name)}</h2><span class="muted small">${escape(providerFor(m).name)}</span></div></div>`,
      `<div class="tags" data-served-by="${m.servedBy}">${servedTag(m)}</div>`,
      '<dl class="detail-list">',
      [['Giriş / 1M token', 'input'], ['Çıkış / 1M token', 'output'], ['Cache hit / 1M token', 'cache']].map(([l, k]) => `<div class="detail-row"><dt>${l}</dt><dd>${priced(m.id, k)}</dd></div>`).join(''),
      pr ? `<div class="detail-row"><dt>Fiyat dönemi</dt><dd><button class="table-action" data-price-history="${m.id}">${fmtDate(pr.validFrom)}’den beri</button></dd></div>` : '',
      `<div class="detail-row"><dt>Bağlam penceresi</dt><dd data-context-length>${contextText(m)}</dd></div>`,
      next ? `<div class="detail-row"><dt>Planlanan fiyat</dt><dd class="accent">${fmtDate(next.validFrom)} · ${money(next.input, 3)} giriş</dd></div>` : '',
      '</dl>',
      `<div class="model-card-footer"><label class="compare-check"><input type="checkbox" data-compare="${m.id}" ${state.compare.has(m.id) ? 'checked' : ''}> Karşılaştır</label>${customer ? `<button class="btn" data-use-model="${m.id}">Dene ${icon('chevron')}</button>` : ''}</div></article>`
    ].join('');
  }
  function modelCards() {
    const items = filteredModels();
    return items.length ? items.map(modelCard).join('') : '<div class="panel empty-results" style="grid-column:1/-1">Aramanızla eşleşen model bulunamadı.</div>';
  }
  function compareTray() {
    return state.compare.size ? `<div class="compare-footer"><span>${state.compare.size} model seçildi <span class="muted">/ en fazla 3</span></span><div class="row"><button class="context-link" data-action="clear-compare">Temizle</button><button class="btn primary" data-action="compare" ${state.compare.size < 2 ? 'disabled' : ''}>Modelleri karşılaştır ${icon('chevron')}</button></div></div>` : '';
  }
  function updateModelCount() { const el = $('#model-count'); if (el) el.textContent = `${filteredModels().length} model`; }
  function refreshModels() { $('#model-results').innerHTML = modelCards(); updateModelCount(); }
  function models() {
    return [
      pageHeader('KEŞFET / MODELLER', 'Model kataloğu', 'Sağlayıcıları keşfet, fiyatları karşılaştır ve denemeye başla.'),
      notice(`Fiyatlar USD / 1M token. <strong>Sağlayıcı sunucusu</strong> etiketli modellerin istekleri sağlayıcının kendi sunucusuna gider; o sunucu cevap vermezse ya da sağlayıcının sunucusu yoksa platformun yerel modeli${state.inference?.servedModel ? ` (<strong>${escape(state.inference.servedModel)}</strong>)` : ''} yedek olarak yanıtlar. Ücret her zaman seçilen modelin fiyatıyladır.`),
      `<div class="filter-bar"><div class="search">${icon('search')}<input type="text" id="model-search" placeholder="Model veya sağlayıcı ara…" aria-label="Model ara" value="${escape(state.filters.modelSearch)}"></div>`,
      `<select id="provider-filter" aria-label="Sağlayıcı filtresi"><option value="all">Tüm sağlayıcılar</option>${[...new Set(D.models.filter(isActiveModel).map(m => providerFor(m).name))].map(p => `<option ${p === state.filters.provider ? 'selected' : ''}>${escape(p)}</option>`).join('')}</select>`,
      '<span class="result-count" id="model-count"></span></div>',
      `<div class="model-grid" id="model-results">${modelCards()}</div><div id="compare-tray">${compareTray()}</div>`
    ].join('');
  }
  function compareModal() {
    const ms = [...state.compare].map(id => model(id)).filter(Boolean);
    const rows = [
      ['Sağlayıcı', m => escape(providerFor(m).name)],
      ['Yanıtlayan', m => (m.servedBy === 'provider' ? 'Sağlayıcı sunucusu (yedek: yerel)' : `Yerel model${state.inference?.servedModel ? ` · ${escape(state.inference.servedModel)}` : ''}`)],
      ['Bağlam penceresi', m => contextText(m)],
      ['Giriş / 1M', m => priced(m.id, 'input')], ['Çıkış / 1M', m => priced(m.id, 'output')], ['Cache hit / 1M', m => priced(m.id, 'cache')],
      ['Fiyat dönemi', m => priceAt(m.id) ? `${fmtDate(priceAt(m.id).validFrom)}’den beri` : '—'],
      ['Kullanımın', m => `${num(state.logs?.filter(l => l.model === m.id).length || 0)} istek`]
    ];
    openModal('Modelleri yan yana karşılaştır', [
      '<p>Fiyatlar USD / 1M token.</p>',
      `<div class="table-wrap"><table class="comparison-table"><thead><tr><th>Özellik</th>${ms.map(m => `<th>${escape(m.name)}</th>`).join('')}</tr></thead>`,
      `<tbody>${rows.map(([l, f]) => `<tr><td>${l}</td>${ms.map(m => `<td class="mono">${f(m)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
    ].join(''), true);
  }
  function priceHistoryModal(id) {
    const m = model(id), current = priceAt(m.id), periods = pricePeriods(m.id);
    const row = (pr, i) => {
      const upcoming = !current || pr.validFrom > current.validFrom;
      const label = pr === current ? 'Güncel' : upcoming ? 'Planlandı' : 'Geçmiş', cls = pr === current ? '' : upcoming ? 'warn' : 'muted';
      return [
        `<tr data-price-period="${pr.id}"><td class="mono">${fmtDate(pr.validFrom)} – ${periods[i + 1] ? fmtDate(periods[i + 1].validFrom) : '…'}</td>`,
        `<td class="mono">${money(pr.input, 3)}</td><td class="mono">${money(pr.output, 3)}</td><td class="mono">${money(pr.cache, 3)}</td>`,
        `<td><span class="status ${cls}"><span class="dot"></span>${label}</span></td></tr>`
      ].join('');
    };
    openModal(`${escape(m.name)} fiyat geçmişi`, [
      `<p>${escape(providerFor(m).name)} · USD / 1M token. Her istek, başladığı anda geçerli olan dönemin fiyatıyla kaydedilir; kullanılmış dönem değiştirilmez.</p>`,
      '<div class="table-wrap"><table><thead><tr><th>Dönem</th><th>Giriş</th><th>Çıkış</th><th>Cache hit</th><th>Durum</th></tr></thead>',
      `<tbody>${periods.map(row).reverse().join('') || emptyRow(5, 'Fiyat dönemi yok.')}</tbody></table></div>`
    ].join(''), true);
  }

  // ---- Sağlayıcı paneli (sağlayıcı hesabı) ------------------------------------------------------------------------
  // Model bazında toplu kullanım /api/provider/stats'tan dönem dönem okunur; müşteri ya da proje bilgisi içermez.
  const statMonths = () => Array.from({ length: 12 }, (_, i) => shiftMonth(currentPeriod(), -i));
  async function providerStats(period) {
    if (!state.providerStats[period]) state.providerStats[period] = await api(`/api/provider/stats?period=${period}`);
    return state.providerStats[period];
  }
  function provider() {
    const p = getProvider(state.managedProvider);
    const supplied = D.models.filter(m => m.providerId === p.id);
    const active = p.running || 0, available = Math.max(0, p.maxInstances - active);
    const stats = state.providerStats[state.filters.providerMonth] || [];
    const total = stats.reduce((t, s) => ({
      requests: t.requests + s.requests, success: t.success + s.success, errors: t.errors + s.errors, cancelled: t.cancelled + s.cancelled,
      finished: t.finished + s.requests - s.running, tokens: t.tokens + s.inputTokens + s.outputTokens, cache: t.cache + s.cacheHitTokens, revenue: t.revenue + Number(s.revenue)
    }), { requests: 0, success: 0, errors: 0, cancelled: 0, finished: 0, tokens: 0, cache: 0, revenue: 0 });
    const stat = (attr, key, label, value, caption) => `<div class="stat" ${attr}="${key}"><div class="stat-label">${label}</div><div class="stat-value">${value}</div><div class="stat-foot">${caption}</div></div>`;
    const usageRow = s => { const m = model(String(s.modelId)) || { color: 'violet', letter: '?', name: s.modelName }; return [
      `<tr data-model-usage="${s.modelId}"><td><div class="row">${providerMark(m)}${escape(s.modelName)}</div></td><td class="mono">${num(s.requests)}</td><td class="mono">${s.successRate == null ? '—' : pct(Number(s.successRate))}</td>`,
      `<td class="mono">${compact(s.inputTokens)} <span class="muted">/</span> ${compact(s.outputTokens)}</td><td class="mono">${compact(s.cacheHitTokens)}</td><td class="mono">${money(s.revenue)}</td></tr>`
    ].join(''); };
    const priceRow = m => { const pr = priceAt(m.id), next = nextPrice(m.id); return [
      `<tr><td><div class="row">${providerMark(m)}<div>${escape(m.name)}<div class="muted small" style="margin-top:4px">${isActiveModel(m) ? `${num(m.running || 0)} çalışan istek` : '<span class="status muted"><span class="dot"></span>Yayında değil</span>'}</div></div></div></td>`,
      `<td class="mono">${priced(m.id, 'input')}</td><td class="mono">${priced(m.id, 'output')}</td><td class="mono">${priced(m.id, 'cache')}</td>`,
      `<td class="muted small">${pr ? `${fmtDate(pr.validFrom)}’den beri` : '—'}${next ? `<div class="accent" style="margin-top:4px">Planlandı: ${fmtDate(next.validFrom)}</div>` : ''}</td>`,
      `<td><div class="row gap-sm"><button class="table-action" data-edit-price="${m.id}">Yeni fiyat dönemi</button><button class="table-action" data-price-history="${m.id}">Geçmiş (${pricePeriods(m.id).length})</button><button class="table-action" data-toggle-model="${m.id}">${isActiveModel(m) ? 'Yayından kaldır' : 'Yayına al'}</button></div></td></tr>`
    ].join(''); };
    return [
      pageHeader('Sağlayıcı / Yönetim', 'Sağlayıcı paneli', 'Modellerini, fiyat dönemlerini, kullanım istatistiklerini ve ortak instance kapasiteni yönet.',
        `<div class="provider-controls"><button class="btn primary" data-action="provider-add">${icon('plus')} Model ekle</button></div>`),
      notice('Kullanım bütün müşterilerin toplamıdır; müşteri veya proje bilgisi gösterilmez. Fiyat değişikliği yeni bir dönem açar, geçmiş istekler eski fiyatlarıyla kalır.'),
      `<section class="panel" style="margin-bottom:24px"><div class="panel-head"><h2 data-provider-name>${escape(p.name)}</h2><div class="row gap-sm"><span class="muted small mono" data-provider-email>${escape(p.email)}</span><button class="table-action" data-action="account">Bilgileri düzenle</button></div></div></section>`,
      gettingStarted(p, supplied),
      endpointPanel(p),
      '<div class="stats">',
      stat('data-provider-stat', 'models', 'Model sayısı', num(supplied.length), `${supplied.filter(isActiveModel).length} yayında`),
      stat('data-provider-stat', 'max', 'Maks. eşzamanlı instance', num(p.maxInstances), 'Tüm modellerin ortak üst sınırı'),
      stat('data-provider-stat', 'active', 'Aktif instance', num(active), 'Şu an çalışan istekler'),
      stat('data-provider-stat', 'available', 'Kullanılabilir instance', num(available), 'Yeni istekler için boş kapasite'),
      '</div>',
      `<section class="panel provider-capacity"><div class="panel-head"><h2>${escape(p.name)} kapasitesi</h2><button class="btn" data-edit-capacity="${p.id}">${icon('settings')} Kapasiteyi düzenle</button></div>`,
      `<div class="panel-body"><div class="row between"><span class="muted small">1 çalışan istek = 1 instance. Bütün modellerin ortak kapasitesidir; doluyken yeni istek reddedilir.</span><strong class="mono" data-provider-usage>${active} / ${p.maxInstances}</strong></div>`,
      `<div class="usage-track" role="progressbar" aria-label="Sağlayıcı instance kullanımı" aria-valuemin="0" aria-valuemax="${p.maxInstances}" aria-valuenow="${active}"><div class="usage-fill" style="width:${Math.min(100, 100 * active / p.maxInstances)}%"></div></div></div></section>`,
      `<section class="panel" style="margin-bottom:24px"><div class="panel-head"><h2>Kullanım istatistikleri</h2><select id="provider-month" aria-label="İstatistik dönemi" style="width:auto;flex:0 0 auto">${statMonths().map(k => `<option value="${k}" ${state.filters.providerMonth === k ? 'selected' : ''}>${monthLabel(k)}</option>`).join('')}</select></div>`,
      '<div class="stats" style="margin:0;border:0;border-radius:0;border-bottom:1px solid var(--border)">',
      stat('data-provider-usage-stat', 'requests', 'İstek', num(total.requests), `${num(total.errors)} hata · ${num(total.cancelled)} iptal`),
      stat('data-provider-usage-stat', 'success', 'Başarı oranı', total.finished ? pct(total.success / total.finished * 100) : '—', 'tamamlanan istekler'),
      stat('data-provider-usage-stat', 'tokens', 'Token', compact(total.tokens), `${compact(total.cache)} cache hit`),
      stat('data-provider-usage-stat', 'revenue', 'Gelir', money(total.revenue), 'yalnızca başarılı istekler'),
      '</div>',
      '<div class="table-wrap"><table id="provider-usage-table"><thead><tr><th>Model</th><th>İstek</th><th>Başarı</th><th>Giriş / çıkış</th><th>Cache hit</th><th>Gelir</th></tr></thead>',
      `<tbody>${stats.map(usageRow).join('') || emptyRow(6, 'Bu dönemde kullanım yok.')}</tbody></table></div></section>`,
      '<section class="panel"><div class="panel-head"><h2>Model fiyatlandırmaları</h2><span class="muted small">USD / 1M token</span></div>',
      '<div class="table-wrap"><table id="price-table"><thead><tr><th>Model</th><th>Giriş</th><th>Çıkış</th><th>Cache hit</th><th>Geçerlilik</th><th>İşlem</th></tr></thead>',
      `<tbody>${supplied.map(priceRow).join('') || emptyRow(6, 'Henüz model eklenmedi.')}</tbody></table></div></section>`
    ].join('');
  }
  // İlk girişte ne yapılacağı: sunucu bağla, model ekle, fiyat ve kapasiteyi kontrol et. Hepsi bitince görünmez.
  function gettingStarted(p, supplied) {
    const steps = [
      [Boolean(p.endpointUrl), 'Model sunucunu bağla', 'İstekler önce senin sunucuna gelir; bağlamazsan platformun yerel modeli yanıtlar.', 'edit-endpoint', 'Sunucu bağla'],
      [supplied.length > 0, 'İlk modelini ekle', 'Model adı ve ilk fiyat dönemi; müşteriler katalogda hemen görür.', 'provider-add', 'Model ekle'],
      [supplied.length > 0 && Boolean(p.endpointUrl), 'Fiyat ve kapasiteni kontrol et', `Şu an ${p.maxInstances} eşzamanlı istek. Fiyat değişikliği ileri tarihli yeni bir dönem açar.`, null, null]
    ];
    if (steps.every(([done]) => done)) return '';
    return `<section class="panel" style="margin-bottom:24px" data-getting-started><div class="panel-head"><h2>Başlarken</h2><span class="muted small">${steps.filter(([d]) => d).length} / ${steps.length}</span></div><div class="panel-body distribution">${
      steps.map(([done, title, text, action, label], i) => `<div class="row between" data-step="${i + 1}"><div class="row">${done ? `<span class="status"><span class="dot"></span></span>` : `<span class="tag mono muted">${i + 1}</span>`}<div><strong style="font-size:12px;font-weight:500">${title}</strong><p class="muted small" style="margin:4px 0 0">${text}</p></div></div>${!done && action ? `<button class="btn" data-action="${action}">${label}</button>` : done ? '<span class="muted small">Tamam</span>' : ''}</div>`).join('')
    }</div></section>`;
  }

  // Sağlayıcının kendi model sunucusu: OpenAI uyumlu taban adres (…/v1) ve isteğe bağlı anahtar.
  function endpointPanel(p) {
    const check = state.endpointCheck;
    const status = !p.endpointUrl
      ? '<span class="status muted"><span class="dot"></span>Bağlı değil · istekleri yerel model yanıtlıyor</span>'
      : check === undefined ? '<span class="status"><span class="dot"></span>Bağlı</span>'
        : check ? '<span class="status"><span class="dot"></span>Bağlı · sunucu cevap veriyor</span>'
          : '<span class="status error"><span class="dot"></span>Sunucu cevap vermiyor · istekler yerel yedeğe gidiyor</span>';
    return [
      `<section class="panel" style="margin-bottom:24px" data-endpoint><div class="panel-head"><h2>Model sunucun</h2><div class="row gap-sm">`,
      p.endpointUrl ? `<button class="btn" data-action="test-endpoint">${icon('activity')} Bağlantıyı dene</button><button class="table-action" data-action="remove-endpoint">Kaldır</button>` : '',
      `<button class="btn primary" data-action="edit-endpoint">${p.endpointUrl ? 'Düzenle' : `${icon('plus')} Sunucu bağla`}</button></div></div>`,
      `<div class="panel-body"><dl class="detail-list" style="margin-top:0"><div class="detail-row"><dt>Durum</dt><dd data-endpoint-status>${status}</dd></div>`,
      `<div class="detail-row"><dt>Adres</dt><dd class="mono">${p.endpointUrl ? escape(p.endpointUrl) : '—'}</dd></div>`,
      `<div class="detail-row"><dt>Anahtar</dt><dd>${p.hasEndpointKey ? 'Tanımlı (gösterilmez)' : 'Yok'}</dd></div></dl>`,
      '<p class="muted small" style="margin:0">Sunucun OpenAI uyumlu olmalı (<span class="mono">POST …/chat/completions</span>, akışlı yanıt). İstek, modelin katalogdaki adıyla gönderilir. Sunucu kısa bir yoklamaya cevap vermezse istek kaybolmaz: platformun yerel modeli yedek olarak yanıtlar ve bu, istek kaydında görünür.</p></div></section>'
    ].join('');
  }
  function endpointModal() {
    const p = getProvider(state.managedProvider);
    openModal('Model sunucun', [
      '<p>OpenAI uyumlu sunucunun taban adresi. Anahtar yalnızca sunucuna gönderilir; bu ekranda bir daha gösterilmez.</p><form data-form="endpoint">',
      field('Sunucu adresi', 'endpointUrl', 'https://api.ornek.com/v1', 'url', `maxlength="2048" ${p.endpointUrl ? `value="${escape(p.endpointUrl)}"` : ''}`),
      `<div class="form-field"><label for="field-apiKey">API anahtarı ${p.hasEndpointKey ? '(boş bırakırsan mevcut anahtar kalır)' : '(isteğe bağlı)'}</label><input id="field-apiKey" name="apiKey" type="password" maxlength="512" autocomplete="off"></div>`,
      p.hasEndpointKey ? '<label class="compare-check"><input type="checkbox" name="clearKey" value="1"> Mevcut anahtarı sil</label>' : '',
      actions('Kaydet'), '</form>'
    ].join(''));
  }

  function addProviderModel() {
    const p = getProvider(state.managedProvider);
    openModal('Model ekle', `<p>${escape(p.name)} için yeni model. İlk fiyat dönemi hemen başlar; model ortak ${p.maxInstances} instance kapasitesini paylaşır.</p><form data-form="provider-model">
      ${field('Model adı', 'name', 'ör. Özel model', 'text', 'maxlength="120"')}
      ${field('Giriş fiyatı / 1M token (USD)', 'input', '', 'number', 'min="0" step="0.00000001" value="1"')}
      ${field('Çıkış fiyatı / 1M token (USD)', 'output', '', 'number', 'min="0" step="0.00000001" value="3"')}
      ${field('Cache hit fiyatı / 1M token (USD)', 'cache', '', 'number', 'min="0" step="0.00000001" value="0.1"')}
      ${field('Bağlam penceresi (token)', 'context', '', 'number', 'min="512" step="1" value="8192"')}
      ${actions('Model ekle')}</form>`);
  }
  function capacityModal(id) {
    const p = getProvider(id);
    openModal('Eşzamanlı instance kapasitesi', [
      `<p>${escape(p.name)} için bütün modellerin paylaşacağı üst sınır. Şu anda ${p.running || 0} instance kullanımda.</p><form data-form="capacity">`,
      field('Maksimum eşzamanlı instance', 'maxInstances', '', 'number', `min="1" max="100000" step="1" value="${p.maxInstances}"`),
      '<p class="muted small">Limit, çalışan istek sayısının altına indirilemez.</p>',
      actions('Kapasiteyi kaydet'), '</form>'
    ].join(''));
  }
  function priceModal(id) {
    const m = model(id), pr = priceAt(m.id) || { input: 0, output: 0, cache: 0 }, soon = localInput(new Date(Date.now() + 5 * 60e3).toISOString());
    openModal('Yeni fiyat dönemi', [
      `<p>${escape(m.name)} · USD / 1M token. Kullanılmış fiyat değiştirilmez; yeni fiyat seçilen andan itibaren yeni istekler için geçerli olur.</p><form data-form="price" data-model="${m.id}">`,
      field('Giriş token fiyatı', 'input', '', 'number', `min="0" step="0.00000001" value="${pr.input}"`),
      field('Çıkış token fiyatı', 'output', '', 'number', `min="0" step="0.00000001" value="${pr.output}"`),
      field('Cache hit fiyatı', 'cache', '', 'number', `min="0" step="0.00000001" value="${pr.cache}"`),
      field('Geçerlilik başlangıcı (İstanbul saati)', 'validFrom', '', 'datetime-local', `min="${soon}" value="${soon}"`),
      actions('Fiyat dönemi aç'), '</form>'
    ].join(''));
  }
  const prices = v => ['input', 'output', 'cache'].map(k => Number(v[k]));
  const validPrices = list => list.every(n => Number.isFinite(n) && n >= 0) && list[2] <= list[0];

  U.provide({ model, getProvider, providerFor, isActiveModel, providerMark, pricePeriods, priceAt, priceById, providerStats, servedTag, contextWindow });

  U.register({
    state: { model: null, providers: [], compare: new Set(), managedProvider: null, providerStats: {}, endpointCheck: undefined },
    filters: { modelSearch: '', provider: 'all', providerMonth: currentPeriod() },
    pages: [
      { id: 'models', section: 'inference', order: 30, icon: 'cube', label: 'Modeller', render: models, badge: () => D.models.filter(isActiveModel).length },
      { id: 'provider', section: 'provider', order: 10, icon: 'server', label: 'Sağlayıcı paneli', render: provider }
    ],
    actions: {
      'clear-compare': () => { state.compare.clear(); render(); },
      'compare': compareModal,
      'provider-add': addProviderModel,
      'edit-endpoint': endpointModal,
      'test-endpoint': act(async () => {
        const result = await api('/api/provider/endpoint/test', { method: 'POST' });
        state.endpointCheck = result.reachable; render();
        toast(result.reachable ? 'Sunucun cevap veriyor; istekler oraya gidecek.' : 'Sunucuna ulaşılamadı; istekler yerel yedeğe gidecek.');
      }),
      'remove-endpoint': act(async () => {
        await api('/api/provider/endpoint', { method: 'PUT', body: { endpointUrl: null } });
        state.endpointCheck = undefined; await U.reload(); toast('Sunucu bağlantısı kaldırıldı; istekleri yerel model yanıtlayacak.');
      })
    },
    click: {
      priceHistory: priceHistoryModal,
      editPrice: priceModal,
      editCapacity: capacityModal,
      toggleModel: act(async id => {
        const m = model(id);
        await api(`/api/provider/models/${id}`, { method: 'PATCH', body: { isActive: !isActiveModel(m) } });
        await U.reload();
        toast(isActiveModel(model(id)) ? `${m.name} yeniden yayında.` : `${m.name} yayından kaldırıldı; yeni isteklerde kullanılamaz, geçmiş kayıtlar korunur.`);
      })
    },
    forms: {
      endpoint: act(async (f, v) => {
        const key = f.elements.apiKey.value.trim(), clear = f.elements.clearKey?.checked;
        const body = { endpointUrl: v.endpointUrl };
        if (key) body.apiKey = key; else if (clear) body.apiKey = '';
        await api('/api/provider/endpoint', { method: 'PUT', body });
        const result = await api('/api/provider/endpoint/test', { method: 'POST' });
        state.endpointCheck = result.reachable;
        closeModal(); await U.reload();
        toast(result.reachable ? 'Sunucun bağlandı ve cevap veriyor.' : 'Kaydedildi, ama sunucun şu an cevap vermiyor; istekler yerel yedeğe gidecek.');
      }),
      capacity: act(async (f, v) => {
        const limit = Number(v.maxInstances);
        if (!Number.isSafeInteger(limit) || limit < 1) { toast('Instance limiti pozitif bir tam sayı olmalı.'); return; }
        await api('/api/provider', { method: 'PATCH', body: { maxInstances: limit } });
        closeModal(); await U.reload(); toast(`Kapasite ${limit} instance olarak güncellendi.`);
      }),
      'provider-model': act(async (f, v) => {
        const list = prices(v);
        if (!validPrices(list)) { toast('Fiyatlar sıfır ya da pozitif olmalı; cache hit fiyatı giriş fiyatını geçemez.'); return; }
        await api('/api/provider/models', { method: 'POST', body: { name: v.name, inputPrice: v.input, outputPrice: v.output, cacheHitPrice: v.cache, contextLength: Number(v.context) || 8192 } });
        closeModal(); await U.reload(); toast(`${v.name} eklendi; ortak kapasiteye bağlandı.`);
      }),
      price: act(async (f, v) => {
        const list = prices(v), chosen = fromLocalInput(v.validFrom);
        if (!validPrices(list)) { toast('Fiyatlar sıfır ya da pozitif olmalı; cache hit fiyatı giriş fiyatını geçemez.'); return; }
        if (!chosen || Date.parse(chosen) <= Date.now()) { toast('Geçerlilik başlangıcı gelecekte olmalı.'); return; }
        await api(`/api/provider/models/${f.dataset.model}/prices`, { method: 'POST', body: { inputPrice: v.input, outputPrice: v.output, cacheHitPrice: v.cache, validFrom: chosen } });
        closeModal(); await U.reload(); toast(`Yeni fiyat dönemi ${fmtDate(chosen)} tarihinde başlayacak. Geçmiş istekler eski fiyatlarıyla kalır.`);
      })
    },
    input: { '#model-search': el => { state.filters.modelSearch = el.value; refreshModels(); } },
    change: {
      '#provider-month': act(async el => { state.filters.providerMonth = el.value; await providerStats(el.value); render(); }),
      '#provider-filter': el => { state.filters.provider = el.value; refreshModels(); },
      '[data-compare]': el => {
        if (el.checked && state.compare.size === 3) { el.checked = false; toast('En fazla 3 model karşılaştırabilirsin.'); return; }
        if (el.checked) state.compare.add(el.dataset.compare); else state.compare.delete(el.dataset.compare);
        $('#compare-tray').innerHTML = compareTray();
      }
    },
    on: { render: updateModelCount }
  });
})();
