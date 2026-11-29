/* Canlı API ile MCP bağlantıları ekranı (U8) — sahibi: Ural Şenyılmaz.
   Anıl'ın canlı hesap kabuğuna (src/accounts.js, U.accounts.views) ekran olarak eklenir. Kabuk yoksa (statik ön
   izleme, demo, testler) hiçbir şey yapmaz; demo ekranı src/access.js'dir. Görüntüleyici yalnızca listeyi görür. */
(() => {
  const U = window.UKUS;
  if (!U || !U.accounts || !U.api) return;
  const { views, draw, input, back, safe, notice } = U.accounts;
  const api = U.api;

  const customer = user => ['individual', 'organization'].includes(user.kind) && !user.mustChangePassword;
  const form = (op, fields, label) => `<form data-live="mcp" data-op="${op}">${fields}<button class="btn primary">${safe(label)}</button></form>`;
  const hidden = (name, value) => `<input type="hidden" name="${name}" value="${safe(value)}">`;
  /* Sunucu da aynı kuralı uygular; bu yalnızca anlaşılır, erken bir uyarı içindir. */
  const validUrl = url => /^https?:\/\/[^/@?#\s]+(\/\S*)?$/.test(url) && !/[?&](token|api[_-]?key|password|secret)=/i.test(url);
  let editing = null;

  async function screen(user) {
    const items = await api('/api/mcp');
    let projects = null;
    try { projects = await api('/api/projects'); } catch (error) { if (error.status !== 501) throw error; }
    const canWrite = user.role !== 'viewer';
    const list = items.length
      ? `<table data-mcp><thead><tr><th>Ad</th><th>Proje</th><th>Sunucu</th><th>Durum</th><th></th></tr></thead><tbody>${
        items.map(c => `<tr data-connection="${safe(c.id)}"><td>${safe(c.name)}</td><td>${safe(c.projectName)}</td><td class="mono">${safe(c.serverUrl)}</td><td>${c.isEnabled ? 'Açık' : 'Kapalı'}</td><td>${canWrite
          ? form('toggle', hidden('id', c.id) + hidden('isEnabled', c.isEnabled ? 'false' : 'true'), c.isEnabled ? 'Kapat' : 'Aç')
            + form('edit', hidden('id', c.id), 'Düzenle') + form('delete', hidden('id', c.id), 'Sil') : ''}</td></tr>`).join('')}</tbody></table>`
      : '<p class="muted">Bağlantı yok.</p>';
    const current = items.find(c => String(c.id) === String(editing));
    const edit = current && canWrite ? '<h2>Bağlantıyı düzenle</h2>' + form('save', hidden('id', current.id)
      + input('Ad', 'name', 'text', `maxlength="120" value="${safe(current.name)}"`) + input('Sunucu adresi', 'serverUrl', 'url', `value="${safe(current.serverUrl)}"`), 'Kaydet') : '';
    const create = !canWrite ? '<p class="muted">Görüntüleyici rolü bağlantı ekleyemez.</p>'
      : projects === null ? '<p class="muted" data-pending>Proje listesi henüz yazılmadı; bağlantı eklemek için proje gerekir.</p>'
      : '<h2>Yeni bağlantı</h2>' + form('add', `<label class="field">Proje<select name="projectId">${projects.map(p => `<option value="${safe(p.id)}">${safe(p.name)}</option>`).join('')}</select></label>`
        + input('Ad', 'name', 'text', 'maxlength="120"') + input('Sunucu adresi', 'serverUrl', 'url', 'placeholder="https://ornek.com/mcp"'), 'Bağlantı ekle');
    draw('MCP bağlantıları', back + list + edit + create + '<p class="muted small">Adrese kullanıcı adı, parola ya da token eklenmez.</p>');
  }

  views.push({
    id: 'mcp', label: 'MCP bağlantıları', visible: customer, open: user => { editing = null; return screen(user); },
    async submit(values, user, f) {
      const op = f.dataset.op;
      let message = '';
      if ((op === 'add' || op === 'save') && !validUrl(values.serverUrl)) { notice('Adres http(s) olmalı; içinde kullanıcı adı, parola ya da token olamaz.'); return; }
      if (op === 'add') {
        const c = await api('/api/mcp', { method: 'POST', body: { projectId: Number(values.projectId), name: values.name, serverUrl: values.serverUrl } });
        message = `"${c.name}" eklendi.`;
      } else if (op === 'toggle') {
        const c = await api(`/api/mcp/${encodeURIComponent(values.id)}`, { method: 'PATCH', body: { isEnabled: values.isEnabled === 'true' } });
        message = `"${c.name}" ${c.isEnabled ? 'açıldı' : 'kapatıldı'}.`;
      } else if (op === 'edit') {
        editing = values.id;
      } else if (op === 'save') {
        const c = await api(`/api/mcp/${encodeURIComponent(values.id)}`, { method: 'PATCH', body: { name: values.name, serverUrl: values.serverUrl } });
        editing = null;
        message = `"${c.name}" kaydedildi.`;
      } else if (op === 'delete') {
        await api(`/api/mcp/${encodeURIComponent(values.id)}`, { method: 'DELETE' });
        message = 'Bağlantı silindi.';
      }
      await screen(user);
      if (message) notice(message);
    }
  });
})();
