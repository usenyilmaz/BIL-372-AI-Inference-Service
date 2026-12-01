/* Proje erişimi: API anahtarları ve MCP bağlantıları — sahibi: Ural Şenyılmaz.
   Tablolar: APIKey, MCPConnection. Ekranlar: API anahtarları, MCP bağlantıları.
   Uçlar: /api/keys (düz anahtar yalnızca oluşturulduğu cevapta bir kez döner), /api/mcp/connections ve /api/mcp/{id}
   (liste /api/mcp/connections'tan okunur: bazı antivirüsler yolu "/mcp" ile biten cevapları bozar). */
(() => {
  'use strict';
  const U = window.UKUS;
  const { state, escape, money, num, icon, fmtDate, fmtTime, notice, emptyRow, pageHeader, field, actions, confirmModal, openModal, closeModal, toast, navigate, copy, api, act } = U;

  const keyById = id => state.keys.find(k => k.id === id);
  const activeKeys = projectId => state.keys.filter(k => k.project === projectId && !k.revokedAt);
  const keyUsage = id => { const used = state.logs.filter(l => l.key === id); return { count: used.length, cost: used.reduce((s, l) => s + U.cost(l), 0), last: used.reduce((a, l) => !a || l.createdAt > a ? l.createdAt : a, null) }; };
  const sameName = (a, b) => a.toLocaleLowerCase('tr') === b.toLocaleLowerCase('tr');
  const viewer = () => U.user.role === 'viewer';
  // Sunucu adresinde kimlik bilgisi olamaz (sp_mcp_connection_add de denetler); düz HTTP yalnızca yerel geliştirmede.
  const mcpUrlError = raw => {
    let url; try { url = new URL(raw); } catch { return 'Geçerli bir URL gir.'; }
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return 'Yerel geliştirme dışında yalnızca HTTPS kullanılabilir.';
    if (url.username || url.password) return 'URL içinde kullanıcı adı veya parola olamaz.';
    if ([...url.searchParams.keys()].some(k => /token|key|secret|password|passwd|auth|credential|signature/i.test(k))) return 'URL sorgu parametrelerinde token, anahtar veya parola olamaz.';
    return null;
  };

  // ---- API anahtarları --------------------------------------------------------------------------------------------
  function keyRow(k) {
    const u = keyUsage(k.id);
    return [
      `<tr data-key-row="${k.id}"><td><div class="row">${icon('key')} ${escape(k.name)}</div>${k.owner ? `<small class="muted" style="display:block;margin-top:5px">${escape(k.owner)}</small>` : ''}</td><td class="mono">${escape(k.masked)}</td><td>${escape(U.project(k.project)?.name || '—')}</td>`,
      `<td class="muted">${fmtDate(k.createdAt)}</td><td class="muted">${u.last ? `${fmtDate(u.last)} ${fmtTime(u.last).slice(0, 5)}` : 'Hiç kullanılmadı'}</td>`,
      `<td class="mono" data-key-requests>${num(u.count)}</td><td class="mono">${money(u.cost)}</td>`,
      `<td><span class="status ${k.revokedAt ? 'error' : ''}"><span class="dot"></span>${k.revokedAt ? `İptal edildi · ${fmtDate(k.revokedAt)}` : 'Etkin'}</span></td>`,
      `<td>${viewer() ? '' : `<button class="table-action" data-revoke="${k.id}" ${k.revokedAt ? 'disabled' : ''}>İptal et</button>`}</td></tr>`
    ].join('');
  }
  function keys() {
    return [
      pageHeader('BAĞLAN / API ANAHTARLARI', 'API anahtarları', 'Anahtarlarını proje bazında oluştur ve yönet.', viewer() ? '' : `<button class="btn primary" data-action="new-key">${icon('plus')} Anahtar oluştur</button>`),
      notice('Anahtar yalnızca oluşturulduğu anda bir kez gösterilir; veritabanında yalnızca özeti tutulur. İptal edilen anahtarla yeni istek başlatılamaz, geçmiş kayıtları korunur.'),
      '<div class="panel"><div class="table-wrap"><table><thead><tr><th>Anahtar adı</th><th>Anahtar</th><th>Proje</th><th>Oluşturulma</th><th>Son kullanım</th><th>İstek</th><th>Maliyet</th><th>Durum</th><th>İşlem</th></tr></thead>',
      `<tbody>${state.keys.map(keyRow).join('') || emptyRow(9, 'Henüz anahtar oluşturulmadı.')}</tbody></table></div></div>`,
      '<div class="grid-two" style="margin-top:24px">',
      `<section class="panel"><div class="panel-body"><h2>${icon('folder')} Projeye özel erişim</h2><p class="muted small" style="margin:0">Her anahtar bir projeye bağlıdır; inference kullanımı ve maliyeti o projenin altında izlenir.</p></div></section>`,
      `<section class="panel"><div class="panel-body"><h2>${icon('key')} Anahtarını koru</h2><p class="muted small" style="margin:0">Anahtarı sunucu ortam değişkeninde (UKUS_API_KEY) tut; tarayıcı koduna veya depoya ekleme.</p></div></section>`,
      '</div>'
    ].join('');
  }
  function keyModal() {
    openModal('API anahtarı oluştur', [
      '<p>Anahtar seçilen projenin kullanımına yazılır. Oluşturulduktan sonra yalnızca bir kez gösterilir.</p><form data-form="key">',
      field('Anahtar adı', 'name', 'ör. development-key', 'text', 'maxlength="120"'),
      `<div class="form-field"><label for="field-project">Proje</label><select id="field-project" name="project">${U.projectOptions(state.project)}</select></div>`,
      actions('Anahtar oluştur'), '</form>'
    ].join(''));
  }

  // ---- MCP bağlantıları -------------------------------------------------------------------------------------------
  function connectionCard(c) {
    return [
      `<article class="connection-card"><div class="connection-icon">${icon(c.icon)}</div><div class="grow"><h3>${escape(c.name)}</h3><span class="mono">${escape(c.url)}</span></div>`,
      `<div class="row"><span class="status ${c.enabled ? '' : 'error'}">${c.enabled ? 'Etkin' : 'Kapalı'}</span>`,
      viewer() ? '' : `<button class="switch ${c.enabled ? 'on' : ''}" role="switch" aria-checked="${c.enabled}" aria-label="${escape(c.name)} bağlantısını aç/kapat" data-toggle-mcp="${c.id}"><span></span></button><button class="table-action" data-edit-mcp="${c.id}">Düzenle</button><button class="table-action" data-delete-mcp="${c.id}">Sil</button>`,
      '</div></article>'
    ].join('');
  }
  function mcp() {
    const items = state.connections.filter(c => c.project === state.project);
    return [
      pageHeader('ARAÇLAR / Bağlı araçlar', 'MCP bağlantıları', 'Model Context Protocol sunucularını projene tanımla.', viewer() ? '' : `<button class="btn primary" data-action="new-mcp">${icon('plus')} Bağlantı ekle</button>`),
      notice('Bağlantı tanımı projeye kaydedilir; sunucu adresinde kullanıcı adı, parola veya token bulunamaz. Bu sürümde bağlantı testi yapılmaz.'),
      `<div class="filter-bar"><span class="muted small">Proje</span><select id="mcp-project" aria-label="MCP projesi">${U.projectOptions(state.project)}</select><span class="result-count">${items.filter(c => c.enabled).length} etkin bağlantı</span></div>`,
      `<div class="panel">${items.map(connectionCard).join('') || '<div class="empty-results">Bu projede bağlantı yok.</div>'}</div>`,
      `<section class="panel" style="margin-top:25px"><div class="panel-body"><div class="row" style="margin-bottom:15px">${icon('plug')}<h2 style="margin:0">Bir kez bağla. Her oturumda kullan.</h2></div>`,
      '<p class="muted small" style="max-width:670px;margin:0">MCP bağlantıları projeye aittir. Etkin bağlantılar o projenin çalışma alanındaki bağlam panelinde görünür.</p></div></section>'
    ].join('');
  }
  function mcpModal(item) {
    openModal(item ? 'MCP bağlantısını düzenle' : 'MCP bağlantısı ekle', [
      `<form data-form="mcp" ${item ? `data-edit-id="${item.id}"` : ''}>`,
      field('Bağlantı adı', 'name', 'ör. Project docs', 'text', `maxlength="120" ${item ? `value="${escape(item.name)}"` : ''}`),
      field('Sunucu URL', 'url', 'https://docs.example.com/mcp', 'url', item ? `value="${escape(item.url)}"` : ''),
      '<p class="muted small" style="margin-top:-8px">Kimlik bilgilerini URL’ye gömme. Yerel geliştirme dışında yalnızca HTTPS kabul edilir.</p>',
      item ? '' : `<div class="form-field"><label for="field-project">Proje</label><select id="field-project" name="project">${U.projectOptions(state.project)}</select></div>`,
      actions(item ? 'Değişiklikleri kaydet' : 'Bağlantı ekle'), '</form>'
    ].join(''));
  }

  U.provide({ keyById, activeKeys });

  U.register({
    state: { keys: [], connections: [] },
    pages: [
      { id: 'keys', section: 'inference', order: 50, icon: 'key', label: 'API anahtarları', render: keys },
      { id: 'mcp', section: 'inference', order: 60, icon: 'plug', label: 'MCP bağlantıları', render: mcp }
    ],
    actions: { 'new-key': keyModal, 'new-mcp': () => mcpModal() },
    click: {
      editMcp: id => mcpModal(state.connections.find(c => c.id === id)),
      deleteMcp: id => {
        const c = state.connections.find(c => c.id === id);
        confirmModal('MCP bağlantısını sil', `<strong>${escape(c.name)}</strong> bağlantısı <strong>${escape(U.project(c.project)?.name || '')}</strong> projesinden kaldırılacak.`, `data-confirm-delete-mcp="${c.id}"`, 'Bağlantıyı sil');
      },
      confirmDeleteMcp: act(async id => {
        const c = state.connections.find(c => c.id === id);
        await api(`/api/mcp/${id}`, { method: 'DELETE' });
        closeModal(); await U.reload(); toast(`${c.name} bağlantısı silindi.`);
      }),
      toggleMcp: act(async id => {
        const c = state.connections.find(c => c.id === id);
        await api(`/api/mcp/${id}`, { method: 'PATCH', body: { isEnabled: !c.enabled } });
        await U.reload(); toast(`${c.name}: ${c.enabled ? 'kapalı' : 'etkin'}.`);
      }),
      revoke: id => {
        const k = keyById(id);
        confirmModal('API anahtarını iptal et', `<strong>${escape(k.name)}</strong> iptal edilecek. Bu anahtarla yeni istek başlatılamaz; devam eden istekler tamamlanır ve geçmiş kayıtlar korunur. Bu işlem geri alınamaz.`, `data-confirm-revoke="${k.id}"`, 'Anahtarı iptal et');
      },
      confirmRevoke: act(async id => {
        await api(`/api/keys/${id}`, { method: 'DELETE' });
        closeModal(); await U.reload(); toast('Anahtar iptal edildi.');
      })
    },
    forms: {
      key: act(async (f, v) => {
        if (state.keys.some(k => k.project === v.project && !k.revokedAt && sameName(k.name, v.name))) { toast('Bu projede aynı isimde etkin bir anahtar var.'); return; }
        const created = await api('/api/keys', { method: 'POST', body: { projectId: Number(v.project), label: v.name } });
        await U.reload();
        openModal('Anahtarın hazır', `<p>Bu anahtar yalnızca şimdi gösterilir. Kopyala ve güvenli bir yerde sakla; kaybedersen yenisini oluştur.</p><pre class="code-block">${escape(created.key)}</pre><div class="modal-actions"><button class="btn primary" data-copy-text="${escape(created.key)}">${icon('copy')} Anahtarı kopyala</button><button class="btn" data-action="close-modal">Tamam</button></div>`);
      }),
      mcp: act(async (f, v) => {
        const editId = f.dataset.editId, error = mcpUrlError(v.url);
        if (error) { toast(error); return; }
        if (editId) await api(`/api/mcp/${editId}`, { method: 'PATCH', body: { name: v.name, serverUrl: v.url } });
        else { await api('/api/mcp/connections', { method: 'POST', body: { projectId: Number(v.project), name: v.name, serverUrl: v.url } }); U.selectProject(v.project); }
        closeModal(); await U.reload(); navigate('mcp'); toast(editId ? 'Bağlantı güncellendi.' : 'Bağlantı eklendi.');
      })
    },
    change: { '#mcp-project': el => { U.selectProject(el.value); U.render(); } }
  });
})();
