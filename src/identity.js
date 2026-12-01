/* Kimlik, organizasyon, takım ve proje yönetimi — sahibi: Anıl Serdar Ünal.
   Tablolar: Customer, IndividualUser, Organization, OrgUser, Team, OrgUserTeam, Project, TeamProject.
   Uçlar: /api/projects, /api/org, /api/org/teams, /api/org/members (backend/identity/org.py). */
(() => {
  'use strict';
  const U = window.UKUS;
  const { state, escape, num, money, icon, notice, pageHeader, field, actions, checkList, confirmModal, openModal, closeModal, toast, navigate, emit, api, act } = U;

  // Oturumdaki hesap tek bir müşteri adına çalışır: bir organizasyon ya da bireysel kullanıcı.
  const customer = () => state.customers[0];
  const isOrg = () => state.account === 'organization';
  const project = id => state.projects.find(x => x.id === (id || state.project));
  const visibleProjects = () => state.projects;
  const projectOptions = selected => visibleProjects().map(p => `<option value="${escape(p.id)}" ${p.id === selected ? 'selected' : ''}>${escape(p.name)}</option>`).join('');
  const ROLES = [['admin', 'Yönetici'], ['developer', 'Geliştirici'], ['viewer', 'Görüntüleyici']];
  const teamName = id => state.teams.find(t => t.id === id)?.name || '';
  const lastAdmin = m => m.roleKey === 'admin' && state.members.filter(x => x.roleKey === 'admin').length === 1;
  const isAdmin = () => U.user.role === 'admin';
  // Diğer modüller proje değişimine 'project' kancasıyla tepki verir.
  function selectProject(id) { state.project = id; emit('project'); }

  function projectCard(p) {
    const pu = U.usage(state.logs.filter(l => l.project === p.id));
    return [
      `<article class="panel project-card"><div class="row between">${icon('folder')}<span class="tag muted">${!isOrg() ? 'Bireysel' : p.teams.length ? p.teams.map(teamName).map(escape).join(', ') : 'Takım atanmadı'}</span></div>`,
      `<h2>${escape(p.name)}</h2>`,
      `<dl class="detail-list"><div class="detail-row"><dt>Sahip</dt><dd>${escape(customer().name)}</dd></div>`,
      `<div class="detail-row"><dt>Toplam istek</dt><dd>${num(pu.requests)}</dd></div><div class="detail-row"><dt>Toplam maliyet</dt><dd>${money(pu.cost)}</dd></div>`,
      `<div class="detail-row"><dt>Etkin API anahtarı</dt><dd>${U.activeKeys(p.id).length}</dd></div></dl>`,
      `<button class="btn" style="width:100%" data-project="${escape(p.id)}">Çalışma alanını aç ${icon('chevron')}</button></article>`
    ].join('');
  }
  function projects() {
    return [
      pageHeader('Yönetim / Projeler', 'Projelerin', 'API anahtarlarını, bağlantılarını ve kullanımını proje bazında düzenle.', U.user.role === 'viewer' ? '' : `<button class="btn primary" data-action="new-project">${icon('plus')} Yeni proje</button>`),
      notice(`Projeler <strong>${escape(customer().name)}</strong> hesabına aittir. ${isOrg() ? (isAdmin() ? 'Kurumsal projeler takımlara atanır; takım üyeleri projenin anahtarlarını ve kayıtlarını görür.' : 'Yalnızca takımlarının projelerini görürsün.') : 'Bireysel hesapta projeler takımsızdır.'}`),
      `<div class="project-grid">${visibleProjects().map(projectCard).join('') || '<div class="panel empty-results" style="grid-column:1/-1">Henüz proje yok.</div>'}</div>`
    ].join('');
  }

  function organization() {
    const teams = state.teams, members = state.members, projects = visibleProjects(), admin = isAdmin();
    const summary = [['Üyeler', members.length], ['Takımlar', teams.length], ['Projeler', projects.length], ['Takımsız proje', projects.filter(p => !p.teams.length).length], ['Abonelik', U.activeSub()?.plan || '—']];
    const teamRow = t => [
      `<div data-team="${t.id}"><div class="row between"><div class="row">${icon('users')}<strong style="font-size:12px;font-weight:500">${escape(t.name)}</strong></div>`,
      `<div class="row gap-sm"><span class="muted small">${members.filter(m => m.teams.includes(t.id)).length} üye</span>${admin ? `<button class="table-action" data-edit-team="${t.id}">Düzenle</button><button class="table-action" data-delete-team="${t.id}">Sil</button>` : ''}</div></div>`,
      `<p class="mono muted" style="font-size:10px;margin:10px 0 0">${projects.filter(p => p.teams.includes(t.id)).map(p => escape(p.name)).join(', ') || 'Henüz proje yok'}</p></div>`
    ].join('');
    const memberRow = (m, i) => [
      `<tr data-member="${m.id}"><td><div class="row"><div class="member-avatar ${i % 2 ? 'violet' : 'mint'}">${escape(U.initials(m.name))}</div><div class="member-info">${escape(m.name)}<small>${escape(m.email)}</small></div></div></td>`,
      `<td><div class="row gap-sm" style="flex-wrap:wrap">${m.teams.map(id => `<span class="tag">${escape(teamName(id))}</span>`).join('') || '<span class="muted small">Takım yok</span>'}</div></td>`,
      `<td><span class="tag muted">${m.role}</span></td>`,
      `<td>${admin ? `<div class="row gap-sm"><button class="table-action" data-edit-member="${m.id}">Düzenle</button><button class="table-action" data-remove-member="${m.id}">Çıkar</button></div>` : ''}</td></tr>`
    ].join('');
    return [
      pageHeader('Yönetim / ORGANİZASYON', 'Organizasyon', 'Organizasyonunu, takımlarını, projelerini ve üye rollerini yönet.', admin ? `<div class="row"><button class="btn" data-action="new-team">${icon('users')} Takım oluştur</button><button class="btn primary" data-action="new-member">${icon('plus')} Üye ekle</button></div>` : ''),
      notice(admin ? 'Yeni üye geçici parolayla eklenir ve ilk girişte parolasını değiştirir. Davet e-postası gönderilmez; geçici parolayı üyeye sen ilet.' : 'Organizasyonu yalnızca yöneticiler düzenleyebilir.'),
      '\n      <div class="grid-two">',
      `<div class="panel"><div class="panel-head"><h2 data-org-name>${escape(customer().name)}</h2><div class="row gap-sm"><span class="badge">Kurumsal</span>${admin ? '<button class="table-action" data-action="edit-org">Adı düzenle</button>' : ''}</div></div>`,
      `<div class="panel-body"><dl class="detail-list">${summary.map(([l, v]) => `<div class="detail-row"><dt>${l}</dt><dd>${escape(v)}</dd></div>`).join('')}</dl></div></div>`,
      `\n      <div class="panel"><div class="panel-head"><h2>Takımlar ve projeler</h2><span class="muted small">${teams.length} takım</span></div>`,
      `<div class="panel-body distribution">${teams.map(teamRow).join('') || '<p class="muted small">Henüz takım yok.</p>'}</div></div></div>`,
      `\n      <div class="panel"><div class="panel-head"><h2>Çalışma alanı üyeleri</h2><span class="muted small">${members.length} üye</span></div>`,
      `<div class="table-wrap"><table><thead><tr><th>Üye</th><th>Takımlar</th><th>Rol</th><th>İşlem</th></tr></thead><tbody>${members.map(memberRow).join('')}</tbody></table></div></div>`
    ].join('');
  }

  // Bir onay kutusu listesi; zaten bağlı olanlar işaretli ve kilitli (API bağlantı ekler, kaldırmaz).
  const lockedList = (legend, name, items, linked) => checkList(legend, name, items, linked)
    .replace(/<input type="checkbox" name="([^"]+)" value="([^"]+)" checked>/g, '<input type="checkbox" name="$1" value="$2" checked disabled>');

  function projectModal() {
    const teams = isAdmin() ? state.teams : state.teams.filter(t => state.members.find(m => m.id === U.user.id)?.teams.includes(t.id));
    openModal('Yeni proje', [
      '<p>Her proje kendi anahtarlarını, MCP bağlantılarını ve kullanım kayıtlarını içerir.</p><form data-form="project">',
      field('Proje adı', 'name', 'ör. customer-assistant', 'text', 'pattern="[a-zA-Z0-9_-]{2,40}" minlength="2"'),
      isOrg()
        ? checkList('Takımlar (birden fazla seçilebilir)', 'teams', teams.map(t => [t.id, t.name]), teams.slice(0, 1).map(t => t.id))
        : `<p class="muted small">Proje bireysel hesabına (${escape(customer().name)}) bağlanır.</p>`,
      actions('Proje oluştur'), '</form>'
    ].join(''));
  }
  function memberModal(item) {
    openModal(item ? 'Üyeyi düzenle' : 'Üye ekle', [
      `<p>${item ? `${escape(item.name)} · ${escape(item.email)}` : 'Üye geçici parolayla eklenir; ilk girişte kendi parolasını belirler.'}</p>`,
      `<form data-form="member" ${item ? `data-edit-id="${item.id}"` : ''}>`,
      item ? '' : field('Ad soyad', 'fullName', 'Ad Soyad', 'text', 'maxlength="160"') + field('E-posta', 'email', 'uye@ornek.com', 'email', 'maxlength="254"') + field('Geçici parola (en az 10 karakter)', 'password', '', 'text', 'minlength="10" maxlength="256" autocomplete="off"'),
      `<div class="form-field"><label for="field-role">Rol</label><select id="field-role" name="role">${ROLES.map(([k, l]) => `<option value="${k}" ${(item?.roleKey || 'developer') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`,
      lockedList('Takımlar', 'teams', state.teams.map(t => [t.id, t.name]), item?.teams || []),
      actions(item ? 'Değişiklikleri kaydet' : 'Üye ekle'), '</form>'
    ].join(''));
  }
  function teamModal(team) {
    const linked = team ? state.members.filter(m => m.teams.includes(team.id)).map(m => m.id) : [];
    const teamProjects = team ? visibleProjects().filter(p => p.teams.includes(team.id)).map(p => p.name) : [];
    openModal(team ? 'Takımı düzenle' : 'Takım oluştur', [
      `<p>Bir üye birden fazla takımda olabilir. Projeler takımlara proje oluşturulurken bağlanır.</p><form data-form="team" ${team ? `data-edit-id="${team.id}"` : ''}>`,
      field('Takım adı', 'name', 'ör. Ürün', 'text', team ? `value="${escape(team.name)}"` : ''),
      lockedList('Üyeler', 'members', state.members.map(m => [m.id, m.name]), linked),
      team ? `<p class="muted small">Projeler: ${teamProjects.map(escape).join(', ') || 'yok'}</p>` : '',
      actions(team ? 'Değişiklikleri kaydet' : 'Takım oluştur'), '</form>'
    ].join(''));
  }
  const addToTeams = (memberId, teamIds) => Promise.all(teamIds.map(tid => api(`/api/org/teams/${tid}/members`, { method: 'POST', body: { userId: Number(memberId) } })));

  U.provide({ customer, isOrg, project, visibleProjects, projectOptions, selectProject, teamName });

  U.register({
    state: { account: null, project: null, customers: [], projects: [], teams: [], members: [] },
    pages: [
      { id: 'projects', section: 'management', order: 10, icon: 'folder', label: 'Projeler', render: projects },
      { id: 'organization', section: 'management', order: 20, icon: 'users', label: 'Organizasyon', render: organization, visible: isOrg, redirect: 'projects' }
    ],
    sidebar: [{ order: 10, render: () => `<section class="side-section"><div class="section-label">Projeler ${U.user.role === 'viewer' ? '' : `<button class="icon-btn" data-action="new-project" aria-label="Proje oluştur">${icon('plus')}</button>`}</div>${visibleProjects().map(p => `<button class="project-item ${p.id === state.project ? 'selected' : ''}" data-project="${escape(p.id)}"><span class="project-dot ${p.color}"></span><span class="grow">${escape(p.name)}</span>${p.id === state.project ? icon('chevron') : ''}</button>`).join('')}</section>` }],
    actions: {
      'new-project': projectModal,
      'new-team': () => teamModal(),
      'new-member': () => memberModal(),
      'edit-org': () => openModal('Organizasyon adını düzenle', `<form data-form="org">${field('Organizasyon adı', 'name', '', 'text', `value="${escape(customer().name)}" maxlength="120"`)}${actions('Kaydet')}</form>`)
    },
    click: {
      project: id => { selectProject(id); U.openPlayground(); },
      editMember: id => memberModal(state.members.find(m => m.id === id)),
      removeMember: id => {
        const m = state.members.find(m => m.id === id);
        if (lastAdmin(m)) { toast('Son yönetici organizasyondan çıkarılamaz.'); return; }
        confirmModal('Üyeyi çıkar', `<strong>${escape(m.name)}</strong> organizasyondan ve tüm takımlarından çıkarılacak; hesabı kapatılır, geçmiş kayıtları kalır.`, `data-confirm-remove-member="${m.id}"`, 'Üyeyi çıkar');
      },
      confirmRemoveMember: act(async id => {
        const m = state.members.find(m => m.id === id);
        await api(`/api/org/members/${id}`, { method: 'DELETE' });
        closeModal(); await U.reload(); toast(`${m.name} organizasyondan çıkarıldı.`);
      }),
      editTeam: id => teamModal(state.teams.find(t => t.id === id)),
      deleteTeam: id => {
        const t = state.teams.find(t => t.id === id);
        confirmModal('Takımı sil', `<strong>${escape(t.name)}</strong> silinecek. ${state.members.filter(m => m.teams.includes(t.id)).length} üyelik ve ${visibleProjects().filter(p => p.teams.includes(t.id)).length} proje bağlantısı kaldırılır; üyeler ve projeler silinmez.`, `data-confirm-delete-team="${t.id}"`, 'Takımı sil');
      },
      confirmDeleteTeam: act(async id => {
        const name = teamName(id);
        await api(`/api/org/teams/${id}`, { method: 'DELETE' });
        closeModal(); await U.reload(); toast(`${name} takımı silindi.`);
      })
    },
    forms: {
      project: act(async (f, v) => {
        const created = await api('/api/projects', { method: 'POST', body: { name: v.name, teamIds: isOrg() ? new FormData(f).getAll('teams').map(Number) : [] } });
        closeModal(); await U.reload(); selectProject(String(created.id)); navigate('projects'); toast('Proje oluşturuldu.');
      }),
      member: act(async (f, v) => {
        const teams = new FormData(f).getAll('teams'), editId = f.dataset.editId;
        if (editId) {
          const m = state.members.find(m => m.id === editId);
          if (v.role !== m.roleKey) await api(`/api/org/members/${editId}`, { method: 'PATCH', body: { role: v.role } });
          await addToTeams(editId, teams.filter(t => !m.teams.includes(t)));
          closeModal(); await U.reload(); toast(`${m.name} güncellendi.`); return;
        }
        const created = await api('/api/org/members', { method: 'POST', body: { fullName: v.fullName, email: v.email, role: v.role, password: f.elements.password.value } });
        await addToTeams(created.id, teams);
        closeModal(); await U.reload(); navigate('organization'); toast('Üye eklendi. Geçici parolayı üyeye ilet.');
      }),
      team: act(async (f, v) => {
        const editId = f.dataset.editId, members = new FormData(f).getAll('members');
        const tid = editId || (await api('/api/org/teams', { method: 'POST', body: { name: v.name } })).id;
        if (editId && v.name !== teamName(editId)) await api(`/api/org/teams/${editId}`, { method: 'PATCH', body: { name: v.name } });
        await Promise.all(members.filter(m => !state.members.find(x => x.id === m)?.teams.includes(String(tid))).map(m => addToTeams(m, [tid])));
        closeModal(); await U.reload(); toast(editId ? 'Takım güncellendi.' : 'Takım oluşturuldu.');
      }),
      org: act(async (f, v) => {
        await api('/api/org', { method: 'PATCH', body: { name: v.name } });
        closeModal(); await U.reload(); toast('Organizasyon adı güncellendi.');
      })
    }
  });
})();
