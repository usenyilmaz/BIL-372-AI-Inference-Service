/* Kimlik, organizasyon, takım ve proje yönetimi — sahibi: Anıl Serdar Ünal.
   Tablolar: Customer, IndividualUser, Organization, OrgUser, Team, OrgUserTeam, Project, TeamProject. */
(() => {
  'use strict';
  const U = window.UKUS;
  const { D, state, escape, num, money, uid, icon, notice, pageHeader, field, actions, checkList, confirmModal, openModal, closeModal, toast, render, navigate, emit } = U;

  // The signed-in demo account acts for exactly one customer: an organization or an individual.
  const customer = () => state.customers.find(c=>c.type===state.account);
  const isOrg = () => state.account==='organization';
  const project = id => state.projects.find(x=>x.id === (id || state.project));
  const visibleProjects = () => state.projects.filter(p=>p.customer===customer().id);
  const projectOptions = selected => visibleProjects().map(p=>`<option value="${escape(p.id)}" ${p.id===selected?'selected':''}>${escape(p.name)}</option>`).join('');
  const ROLES = ['Yönetici','Geliştirici','Görüntüleyici'];
  const orgTeams = () => state.teams.filter(t=>t.organization===customer().id);
  const orgMembers = () => state.members.filter(m=>m.organization===customer().id);
  const teamName = id => state.teams.find(t=>t.id===id)?.name||'';
  const initials = name => name.split(/\s+/).slice(0,2).map(s=>s[0]).join('').toLocaleUpperCase('tr');
  const lastAdmin = m => m.role==='Yönetici'&&orgMembers().filter(x=>x.role==='Yönetici').length===1;
  // Other modules switch projects through this so that they can react to the 'project' hook.
  function selectProject(id){ state.project=id; emit('project'); }

  function projectCard(p){
    const pu=U.usage(state.logs.filter(l=>l.project===p.id));
    return [
      `<article class="panel project-card"><div class="row between">${icon('folder')}<span class="tag muted">${!isOrg()?'Bireysel':p.teams.length?p.teams.map(teamName).map(escape).join(', '):'Takım atanmadı'}</span></div>`,
      `<h2>${escape(p.name)}</h2><p>${escape(p.desc)}</p>`,
      `<dl class="detail-list"><div class="detail-row"><dt>Sahip</dt><dd>${escape(customer().name)}</dd></div>`,
      `<div class="detail-row"><dt>Toplam istek</dt><dd>${num(pu.requests)}</dd></div><div class="detail-row"><dt>Toplam maliyet</dt><dd>${money(pu.cost)}</dd></div>`,
      `<div class="detail-row"><dt>Etkin API anahtarı</dt><dd>${U.activeKeys(p.id).length}</dd></div></dl>`,
      `<button class="btn" style="width:100%" data-project="${escape(p.id)}">Çalışma alanını aç ${icon('chevron')}</button></article>`
    ].join('');
  }
  function projects(){
    return [
      pageHeader('Yönetim / Projeler','Projelerin','API anahtarlarını, bağlantılarını ve kullanımını proje bazında düzenle.',`<button class="btn primary" data-action="new-project">${icon('plus')} Yeni proje</button>`),
      notice(`Projeler <strong>${escape(customer().name)}</strong> müşterisine aittir. ${isOrg()?'Kurumsal projeler takımlara atanabilir.':'Bireysel hesapta projeler takımsız, doğrudan hesabına bağlıdır.'}`),
      `<div class="project-grid">${visibleProjects().map(projectCard).join('')}</div>`
    ].join('');
  }

  function organization(){
    const teams=orgTeams(), members=orgMembers(), projects=visibleProjects();
    const summary=[['Üyeler',members.length],['Takımlar',teams.length],['Projeler',projects.length],['Takımsız proje',projects.filter(p=>!p.teams.length).length],['Abonelik',U.activeSub().plan]];
    const teamRow = t => [
      `<div data-team="${t.id}"><div class="row between"><div class="row">${icon('users')}<strong style="font-size:12px;font-weight:500">${escape(t.name)}</strong></div>`,
      `<div class="row gap-sm"><span class="muted small">${members.filter(m=>m.teams.includes(t.id)).length} üye</span><button class="table-action" data-edit-team="${t.id}">Düzenle</button><button class="table-action" data-delete-team="${t.id}">Sil</button></div></div>`,
      `<p class="mono muted" style="font-size:10px;margin:10px 0 0">${projects.filter(p=>p.teams.includes(t.id)).map(p=>escape(p.name)).join(', ')||'Henüz proje yok'}</p></div>`
    ].join('');
    const memberRow = (m,i) => [
      `<tr data-member="${m.id}"><td><div class="row"><div class="member-avatar ${i%2?'violet':'mint'}">${escape(initials(m.name))}</div><div class="member-info">${escape(m.name)}<small>${escape(m.email)}</small></div></div></td>`,
      `<td><div class="row gap-sm" style="flex-wrap:wrap">${m.teams.map(id=>`<span class="tag">${escape(teamName(id))}</span>`).join('')||'<span class="muted small">Takım yok</span>'}</div></td>`,
      `<td><span class="tag muted">${m.role}</span></td>`,
      `<td><div class="row gap-sm"><button class="table-action" data-edit-member="${m.id}">Düzenle</button><button class="table-action" data-remove-member="${m.id}">Çıkar</button></div></td></tr>`
    ].join('');
    return [
      pageHeader('Yönetim / ORGANİZASYON','Organizasyon','Organizasyonunu, takımlarını, projelerini ve üye rollerini yönet.',`<div class="row"><button class="btn" data-action="new-team">${icon('users')} Takım oluştur</button><button class="btn primary" data-action="new-member">${icon('plus')} Demo üye ekle</button></div>`),
      notice('Üyeler ve adresler örnektir. E-posta veya davet gönderilmez.'),
      '\n      <div class="grid-two">',
      `<div class="panel"><div class="panel-head"><h2 data-org-name>${escape(customer().name)}</h2><div class="row gap-sm"><span class="badge">Kurumsal</span><button class="table-action" data-action="edit-org">Adı düzenle</button></div></div>`,
      `<div class="panel-body"><dl class="detail-list">${summary.map(([l,v])=>`<div class="detail-row"><dt>${l}</dt><dd>${v}</dd></div>`).join('')}</dl></div></div>`,
      `\n      <div class="panel"><div class="panel-head"><h2>Takımlar ve projeler</h2><span class="muted small">${teams.length} takım</span></div>`,
      `<div class="panel-body distribution">${teams.map(teamRow).join('')||'<p class="muted small">Henüz takım yok. İlk takımını oluştur.</p>'}</div></div></div>`,
      `\n      <div class="panel"><div class="panel-head"><h2>Çalışma alanı üyeleri</h2><span class="muted small">${members.length} üye</span></div>`,
      `<div class="table-wrap"><table><thead><tr><th>Üye</th><th>Takımlar</th><th>Rol</th><th>İşlem</th></tr></thead><tbody>${members.map(memberRow).join('')}</tbody></table></div></div>`
    ].join('');
  }

  function projectModal(){
    openModal('Yeni proje',[
      '<p>Her proje kendi anahtarlarını, MCP bağlantılarını ve oturumlarını içerir.</p><form data-form="project">',
      field('Proje adı','name','ör. customer-assistant','text','pattern="[a-zA-Z0-9_-]{2,40}" minlength="2"'),
      '<div class="form-field"><label for="field-desc">Açıklama</label><input id="field-desc" name="desc" type="text" maxlength="160" placeholder="Bu projede ne inşa ediyorsun?"></div>',
      isOrg()
        ? checkList('Takımlar (birden fazla seçilebilir)','teams',orgTeams().map(t=>[t.id,t.name]),orgTeams().slice(0,1).map(t=>t.id))
        : `<p class="muted small">Proje, bireysel hesabına (${escape(customer().name)}) takımsız olarak bağlanır.</p>`,
      actions('Proje oluştur'),'</form>'
    ].join(''));
  }
  function memberModal(item){
    openModal(item?'Üyeyi düzenle':'Demo üye ekle',[
      `<p>${item?`${escape(item.name)} · ${escape(item.email)}`:'Organizasyon yönetimini denemek için bir üye tanımı ekle. Davet e-postası gönderilmez.'}</p>`,
      `<form data-form="member" ${item?`data-edit-id="${item.id}"`:''}>`,
      item?'':field('Ad soyad','name','Demo Üye')+field('Demo e-posta','email','member@example.com','email'),
      `<div class="form-field"><label for="field-role">Rol</label><select id="field-role" name="role">${ROLES.map(r=>`<option ${(item?.role||'Geliştirici')===r?'selected':''}>${r}</option>`).join('')}</select></div>`,
      checkList('Takımlar (birden fazla seçilebilir)','teams',orgTeams().map(t=>[t.id,t.name]),item?.teams||[]),
      actions(item?'Değişiklikleri kaydet':'Demo üye ekle'),'</form>'
    ].join(''));
  }
  function teamModal(team){
    openModal(team?'Takımı düzenle':'Takım oluştur',[
      `<p>Bir üye birden fazla takımda, bir takım birden fazla projede olabilir.</p><form data-form="team" ${team?`data-edit-id="${team.id}"`:''}>`,
      field('Takım adı','name','ör. Ürün','text',team?`value="${escape(team.name)}"`:''),
      checkList('Üyeler','members',orgMembers().map(m=>[m.id,m.name]),team?orgMembers().filter(m=>m.teams.includes(team.id)).map(m=>m.id):[]),
      checkList('Projeler','projects',visibleProjects().map(p=>[p.id,p.name]),team?visibleProjects().filter(p=>p.teams.includes(team.id)).map(p=>p.id):[]),
      actions(team?'Değişiklikleri kaydet':'Takım oluştur'),'</form>'
    ].join(''));
  }
  function accountModal(){
    const choices=state.customers.map(c=>c.type==='organization'
      ? [c.type,'users',c.name,`Kurumsal müşteri · ${c.email} · Takımlar, üyeler ve projeler`]
      : [c.type,'folder',c.name,`Bireysel müşteri · ${c.email} · Takımsız projeler ve kendi kullanımın`]);
    openModal('Çalışma alanın',[
      '<p>Hesap türüne göre navigasyonu ve proje görünümünü deneyebilirsin.</p>',
      choices.map(([id,i,t,d])=>`<button class="modal-model ${state.account===id?'selected':''}" data-account="${id}">${icon(i)}<div class="grow"><strong>${escape(t)}</strong><small>${escape(d)}</small></div>${state.account===id?icon('check'):''}</button>`).join(''),
      `<div class="notice" style="margin-top:18px;margin-bottom:0">${icon('info')} Her müşteri ya kurumsal ya bireyseldir; projeler, abonelik ve faturalar seçilen müşteriye aittir. Bu seçim gerçek bir hesap değişikliği yapmaz.</div>`
    ].join(''));
  }

  U.provide({ customer, isOrg, project, visibleProjects, projectOptions, selectProject, teamName });

  U.register({
    state:{
      account:'organization', project:'inference',
      customers:D.customers.map(x=>({...x})), projects:D.projects.map(x=>({...x})),
      teams:D.teams.map(x=>({...x})), members:D.members.map(x=>({...x,teams:[...x.teams]}))
    },
    pages:[
      {id:'projects', section:'management', order:10, icon:'folder', label:'Projeler', render:projects},
      {id:'organization', section:'management', order:20, icon:'users', label:'Organizasyon', render:organization, visible:isOrg, redirect:'projects'}
    ],
    sidebar:[{order:10, render:()=>`<section class="side-section"><div class="section-label">Projeler <button class="icon-btn" data-action="new-project" aria-label="Proje oluştur">${icon('plus')}</button></div>${visibleProjects().map(p=>`<button class="project-item ${p.id===state.project?'selected':''}" data-project="${escape(p.id)}"><span class="project-dot ${p.color}"></span><span class="grow">${escape(p.name)}</span>${p.id===state.project?icon('chevron'):''}</button>`).join('')}</section>`}],
    actions:{
      'account':accountModal,
      'new-project':projectModal,
      'new-team':()=>teamModal(),
      'new-member':()=>memberModal(),
      'edit-org':()=>openModal('Organizasyon adını düzenle',`<form data-form="org">${field('Organizasyon adı','name','','text',`value="${escape(customer().name)}"`)}${actions('Kaydet')}</form>`)
    },
    click:{
      project:id=>{selectProject(id);U.openPlayground();},
      account:type=>{state.account=type;state.project=visibleProjects()[0]?.id;emit('account');closeModal();navigate('playground');},
      editMember:id=>memberModal(state.members.find(m=>m.id===id)),
      removeMember:id=>{
        const m=state.members.find(m=>m.id===id);
        if(lastAdmin(m)){toast('Son yönetici organizasyondan çıkarılamaz.');return;}
        confirmModal('Üyeyi çıkar',`<strong>${escape(m.name)}</strong> organizasyondan ve tüm takımlarından çıkarılacak.`,`data-confirm-remove-member="${m.id}"`,'Üyeyi çıkar');
      },
      confirmRemoveMember:id=>{const m=state.members.find(m=>m.id===id);state.members=state.members.filter(x=>x!==m);closeModal();render();toast(`${m.name} organizasyondan çıkarıldı.`);},
      editTeam:id=>teamModal(state.teams.find(t=>t.id===id)),
      deleteTeam:id=>{
        const t=state.teams.find(t=>t.id===id);
        confirmModal('Takımı sil',`<strong>${escape(t.name)}</strong> silinecek. ${orgMembers().filter(m=>m.teams.includes(t.id)).length} üyelik ve ${visibleProjects().filter(p=>p.teams.includes(t.id)).length} proje bağlantısı kaldırılır; üyeler ve projeler silinmez.`,`data-confirm-delete-team="${t.id}"`,'Takımı sil');
      },
      confirmDeleteTeam:id=>{
        const name=teamName(id);
        for(const m of state.members)m.teams=m.teams.filter(x=>x!==id);
        for(const p of state.projects)p.teams=p.teams.filter(x=>x!==id);
        state.teams=state.teams.filter(t=>t.id!==id);closeModal();render();toast(`${name} takımı silindi.`);
      }
    },
    forms:{
      project:(f,v)=>{
        if(visibleProjects().some(p=>p.name.toLowerCase()===v.name.toLowerCase())){toast('Bu isimde bir proje zaten var.');return;}
        state.projects.push({id:uid(),name:v.name,desc:v.desc||'Yeni çalışma alanı',color:'green',customer:customer().id,teams:isOrg()?new FormData(f).getAll('teams'):[]});
        closeModal();navigate('projects');toast('Proje oluşturuldu.');
      },
      member:(f,v)=>{
        const teams=new FormData(f).getAll('teams'), editId=f.dataset.editId;
        if(!ROLES.includes(v.role)){toast('Geçersiz rol.');return;}
        if(editId){
          const m=state.members.find(m=>m.id===editId);
          if(lastAdmin(m)&&v.role!=='Yönetici'){toast('Organizasyonda en az bir yönetici kalmalı.');return;}
          Object.assign(m,{role:v.role,teams});closeModal();render();toast(`${m.name} güncellendi.`);return;
        }
        if(orgMembers().some(m=>m.email.toLocaleLowerCase('tr')===v.email.toLocaleLowerCase('tr'))){toast('Bu e-posta organizasyonda zaten kayıtlı.');return;}
        state.members.push({id:uid(),organization:customer().id,name:v.name,email:v.email,role:v.role,teams});closeModal();navigate('organization');toast('Demo üye eklendi. Davet gönderilmedi.');
      },
      team:(f,v)=>{
        const editId=f.dataset.editId, members=new FormData(f).getAll('members'), projects=new FormData(f).getAll('projects');
        if(orgTeams().some(t=>t.id!==editId&&t.name.toLocaleLowerCase('tr')===v.name.toLocaleLowerCase('tr'))){toast('Bu isimde bir takım zaten var.');return;}
        const team=editId?state.teams.find(t=>t.id===editId):{id:uid(),organization:customer().id};
        team.name=v.name;if(!editId)state.teams.push(team);
        // Rewrite both sides of the many-to-many links from the checkbox selection.
        for(const m of orgMembers())m.teams=m.teams.filter(id=>id!==team.id).concat(members.includes(m.id)?[team.id]:[]);
        for(const p of visibleProjects())p.teams=p.teams.filter(id=>id!==team.id).concat(projects.includes(p.id)?[team.id]:[]);
        closeModal();render();toast(editId?'Takım güncellendi.':'Takım oluşturuldu.');
      },
      org:(f,v)=>{customer().name=v.name;closeModal();render();toast('Organizasyon adı güncellendi.');}
    }
  });
})();
