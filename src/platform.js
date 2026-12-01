/* Platform yönetimi: sağlayıcı hesapları, parola sıfırlama, indirim kataloğu ve dönem faturaları — sahibi: Yavuz Selim Oktar.
   Yalnızca platform yöneticisi (ADMIN_EMAIL) görür. Uçlar: /api/admin/providers, /api/admin/accounts/{tür}/{id}/password,
   /api/admin/discounts, /api/admin/invoices/generate. */
(() => {
  'use strict';
  const U = window.UKUS;
  const { state, escape, icon, fmtDate, localInput, fromLocalInput, monthLabel, currentPeriod, shiftMonth,
    notice, emptyRow, pageHeader, field, actions, openModal, closeModal, toast, render, api, act } = U;

  const KIND = { individual: 'Bireysel kullanıcı', organization: 'Organizasyon üyesi', provider: 'Sağlayıcı' };
  const OUTCOME = { created: 'Kesildi', existing: 'Zaten vardı', empty: 'Kullanım yok', error: 'Hata' };
  const STATE = { active: ['Geçerli', ''], upcoming: ['Başlamadı', 'warn'], expired: ['Süresi doldu', 'muted'] };
  const panel = (title, aside, body) => `<section class="panel" style="margin-bottom:24px"><div class="panel-head"><h2>${title}</h2>${aside}</div>${body}</section>`;

  const APPLICATION = { pending: ['Bekliyor', 'warn'], approved: ['Onaylandı', ''], rejected: ['Reddedildi', 'muted'] };
  function applicationsPanel() {
    const list = state.applications || [], waiting = list.filter(a => a.status === 'pending').length;
    const row = a => [
      `<tr data-application="${a.id}"><td><div class="member-info">${escape(a.name)}<small>${escape(a.email)}</small></div></td>`,
      `<td class="mono">${a.maxInstances}</td><td class="mono small">${a.endpointUrl ? escape(a.endpointUrl) : '—'}</td><td class="muted small">${a.note ? escape(a.note) : '—'}</td>`,
      `<td class="muted">${fmtDate(a.createdAt)}</td><td><span class="status ${APPLICATION[a.status][1]}"><span class="dot"></span>${APPLICATION[a.status][0]}</span></td>`,
      `<td>${a.status === 'pending' ? `<div class="row gap-sm"><button class="table-action" data-approve-application="${a.id}">Onayla</button><button class="table-action" data-reject-application="${a.id}">Reddet</button></div>` : ''}</td></tr>`
    ].join('');
    return panel('Sağlayıcı başvuruları', `<span class="tag mono ${waiting ? '' : 'muted'}" data-pending-applications>${waiting} bekleyen</span>`, [
      '<div class="table-wrap"><table id="application-table"><thead><tr><th>Sağlayıcı</th><th>Kapasite</th><th>Sunucu</th><th>Not</th><th>Başvuru</th><th>Durum</th><th>İşlem</th></tr></thead>',
      `<tbody>${list.map(row).join('') || emptyRow(7, 'Başvuru yok. Sağlayıcılar kayıt ekranından başvurur.')}</tbody></table></div>`,
      '<div class="table-footer"><span>Onaylanan sağlayıcı, başvuruda seçtiği parolayla girer; parolayı yönetici görmez.</span></div>'
    ].join(''));
  }

  function platform() {
    const closed = Array.from({ length: 12 }, (_, i) => shiftMonth(currentPeriod(), -(i + 1)));
    const results = state.invoiceRun;
    return [
      pageHeader('PLATFORM / YÖNETİM', 'Platform yönetimi', 'Sağlayıcı hesaplarını aç, parolaları sıfırla, indirimleri ve dönem faturalarını yönet.',
        `<div class="row"><button class="btn" data-action="reset-password">${icon('key')} Parola sıfırla</button><button class="btn primary" data-action="new-provider">${icon('plus')} Sağlayıcı ekle</button></div>`),
      notice('Bu hesap sunucu yapılandırmasındaki ADMIN_EMAIL ile girer. Burada yapılan her değişiklik doğrudan veritabanına yazılır.'),
      applicationsPanel(),
      panel('İndirim kataloğu', `<button class="btn" data-action="new-discount">${icon('plus')} İndirim tanımla</button>`, [
        '<div class="table-wrap"><table id="admin-discount-table"><thead><tr><th>İndirim</th><th>Oran</th><th>Geçerlilik</th><th>Durum</th><th>İşlem</th></tr></thead><tbody>',
        state.discounts.map(d => `<tr data-discount="${d.id}"><td>${escape(d.name)}</td><td class="mono">%${d.rate}</td><td class="muted small">${fmtDate(d.validFrom)} – ${d.validTo ? fmtDate(d.validTo) : 'süresiz'}</td><td><span class="status ${STATE[d.state]?.[1] ?? ''}"><span class="dot"></span>${STATE[d.state]?.[0] ?? escape(d.state)}</span></td><td>${d.state === 'expired' ? '' : `<button class="table-action" data-edit-discount="${d.id}">Düzenle</button>`}</td></tr>`).join('') || emptyRow(5, 'Katalogda indirim yok.'),
        '</tbody></table></div><div class="table-footer"><span>Kurum yöneticileri katalogdaki indirimleri kendi aboneliklerine atar.</span></div>'
      ].join('')),
      panel('Dönem faturaları', '<span class="muted small">Kapanmış aylar</span>', [
        '<div class="panel-body"><form data-form="generate-invoices" class="row" style="gap:12px;flex-wrap:wrap;align-items:flex-end">',
        `<div class="form-field" style="margin:0;min-width:200px"><label for="field-period">Dönem</label><select id="field-period" name="period">${closed.map(k => `<option value="${k}">${monthLabel(k)}</option>`).join('')}</select></div>`,
        '<button class="btn primary" type="submit">Faturaları kes</button></form>',
        '<p class="muted small" style="margin:14px 0 0">Seçilen dönem için bütün kurumsal müşterilere kullanım faturası kesilir. Tekrar çalıştırmak güvenlidir: kesilmiş fatura yeniden oluşturulmaz.</p></div>',
        results ? `<div class="table-wrap"><table id="invoice-run-table"><thead><tr><th>Müşteri</th><th>Fatura</th><th>Sonuç</th></tr></thead><tbody>${results.rows.map(r => `<tr><td class="mono">#${escape(r.customerId)}</td><td class="mono">${r.invoiceId ? `#${escape(r.invoiceId)}` : '—'}</td><td>${OUTCOME[r.outcome] || escape(r.outcome)}${r.code ? ` <span class="muted mono">(${r.code})</span>` : ''}</td></tr>`).join('') || emptyRow(3, 'Kurumsal müşteri yok.')}</tbody></table></div><div class="table-footer"><span>${monthLabel(results.period)} dönemi</span></div>` : ''
      ].join(''))
    ].join('');
  }
  function providerModal() {
    openModal('Sağlayıcı ekle', [
      '<p>Sağlayıcı kendi hesabıyla girer; modellerini, fiyatlarını ve kapasitesini kendisi yönetir. Başlangıç parolasını sağlayıcıya güvenli bir yoldan ilet.</p><form data-form="provider-account">',
      field('Sağlayıcı adı', 'name', 'ör. Açık Model Lab', 'text', 'maxlength="120"'),
      field('Giriş e-postası', 'email', 'partner@ornek.com', 'email', 'maxlength="254"'),
      field('Maksimum eşzamanlı instance', 'maxInstances', '', 'number', 'min="1" max="65535" step="1" value="4"'),
      field('Başlangıç parolası (en az 10 karakter)', 'password', '', 'text', 'minlength="10" maxlength="256" autocomplete="off"'),
      actions('Sağlayıcı oluştur'), '</form>'
    ].join(''));
  }
  function resetModal() {
    openModal('Parola sıfırla', [
      '<p>Hesabın türünü ve kimliğini gir. Organizasyon üyesi ilk girişte parolasını yeniden değiştirmek zorunda kalır.</p><form data-form="reset-password">',
      `<div class="form-field"><label for="field-kind">Hesap türü</label><select id="field-kind" name="kind">${Object.entries(KIND).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></div>`,
      field('Hesap kimliği', 'id', 'ör. 12', 'text', 'pattern="[1-9][0-9]*" inputmode="numeric"'),
      field('Yeni parola (en az 10 karakter)', 'newPassword', '', 'text', 'minlength="10" maxlength="256" autocomplete="off"'),
      actions('Parolayı sıfırla'), '</form>'
    ].join(''));
  }
  function discountModal(item) {
    openModal(item ? 'İndirimi düzenle' : 'İndirim tanımla', [
      `<p>${item ? 'Ad ve bitiş tarihi değiştirilebilir; oran ve başlangıç sabittir (kesilmiş faturalar bu değerlere dayanır).' : 'Oran %0 ile %100 arasıdır; bitiş tarihi isteğe bağlıdır ve hariçtir.'}</p>`,
      `<form data-form="discount" ${item ? `data-edit-id="${item.id}"` : ''}>`,
      field('İndirim adı', 'name', 'ör. Hackathon indirimi', 'text', `maxlength="120" ${item ? `value="${escape(item.name)}"` : ''}`),
      item ? '' : field('Oran (%)', 'rate', '', 'number', 'min="0.01" max="100" step="0.01"'),
      item ? '' : field('Başlangıç (İstanbul saati)', 'validFrom', '', 'datetime-local', `value="${localInput(new Date().toISOString())}"`),
      `<div class="form-field"><label for="field-validTo">Bitiş (isteğe bağlı)</label><input id="field-validTo" name="validTo" type="datetime-local" ${item?.validTo ? `value="${localInput(item.validTo)}"` : ''}></div>`,
      actions(item ? 'Kaydet' : 'Tanımla'), '</form>'
    ].join(''));
  }

  U.register({
    state: { invoiceRun: null, applications: [] },
    pages: [{ id: 'platform', section: 'platform', order: 10, icon: 'bolt', label: 'Platform yönetimi', render: platform }],
    actions: { 'new-provider': providerModal, 'reset-password': resetModal, 'new-discount': () => discountModal() },
    click: {
      editDiscount: id => discountModal(state.discounts.find(d => d.id === id)),
      approveApplication: act(async id => {
        const a = state.applications.find(x => String(x.id) === id);
        await api(`/api/admin/provider-applications/${id}/approve`, { method: 'POST' });
        await U.reload(); toast(`${a.name} onaylandı; sağlayıcı artık giriş yapabilir.`);
      }),
      rejectApplication: act(async id => {
        const a = state.applications.find(x => String(x.id) === id);
        await api(`/api/admin/provider-applications/${id}/reject`, { method: 'POST' });
        await U.reload(); toast(`${a.name} başvurusu reddedildi.`);
      })
    },
    forms: {
      'provider-account': act(async (f, v) => {
        const created = await api('/api/admin/providers', { method: 'POST', body: { name: v.name, email: v.email, maxInstances: Number(v.maxInstances), password: f.elements.password.value } });
        closeModal(); await U.reload(); toast(`${v.name} oluşturuldu (sağlayıcı #${created.id}).`);
      }),
      'reset-password': act(async (f, v) => {
        await api(`/api/admin/accounts/${v.kind}/${encodeURIComponent(v.id)}/password`, { method: 'POST', body: { newPassword: f.elements.newPassword.value } });
        closeModal(); toast('Parola sıfırlandı.');
      }),
      discount: act(async (f, v) => {
        const validTo = v.validTo ? fromLocalInput(v.validTo) : null;
        if (f.dataset.editId) {
          const body = { name: v.name };
          if (validTo) body.validTo = validTo;
          await api(`/api/admin/discounts/${f.dataset.editId}`, { method: 'PATCH', body });
        } else {
          const validFrom = fromLocalInput(v.validFrom);
          if (validTo && validTo <= validFrom) { toast('Bitiş başlangıçtan sonra olmalı.'); return; }
          await api('/api/admin/discounts', { method: 'POST', body: { name: v.name, rate: v.rate, validFrom, validTo } });
        }
        closeModal(); await U.reload(); toast(f.dataset.editId ? 'İndirim güncellendi.' : 'İndirim kataloğa eklendi.');
      }),
      'generate-invoices': act(async (f, v) => {
        const rows = await api('/api/admin/invoices/generate', { method: 'POST', body: { period: v.period } });
        state.invoiceRun = { period: v.period, rows };
        render(); toast(`${monthLabel(v.period)}: ${rows.filter(r => r.outcome === 'created').length} fatura kesildi.`);
      })
    }
  });
})();
