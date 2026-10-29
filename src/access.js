/* Proje erişimi: API anahtarları ve MCP bağlantıları — sahibi: Ural Şenyılmaz.
   Tablolar: APIKey, MCPConnection. Ekranlar: API anahtarları, MCP bağlantıları. */
(() => {
  'use strict';
  const U = window.UKUS;
  const { D, state, $, escape, money, num, uid, icon, fmtDate, fmtTime, notice, emptyRow, pageHeader, field, actions, confirmModal, openModal, closeModal, toast, render, navigate, copy } = U;

  const keyById = id => state.keys.find(k=>k.id===id);
  const activeKeys = projectId => state.keys.filter(k=>k.project===projectId&&!k.revokedAt);
  // The composer uses the selected key while it is active, otherwise the project's first active key.
  const currentKey = () => { const keys=activeKeys(state.project); return keys.find(k=>k.id===state.selectedKey[state.project])||keys[0]; };
  const keyUsage = id => { const used=state.logs.filter(l=>l.key===id); return {count:used.length,cost:used.reduce((s,l)=>s+U.cost(l),0),last:used.reduce((a,l)=>!a||l.createdAt>a?l.createdAt:a,null)}; };
  const sameName = (a, b) => a.toLocaleLowerCase('tr')===b.toLocaleLowerCase('tr');
  // MCPConnection.server_url must not carry credentials; plain HTTP is only for local development.
  const mcpUrlError = (raw, projectId, exceptId) => {
    let url; try { url=new URL(raw); } catch { return 'Geçerli bir URL gir.'; }
    const local=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
    if(url.protocol!=='https:'&&!(url.protocol==='http:'&&local))return 'Yerel geliştirme dışında yalnızca HTTPS kullanılabilir.';
    if(url.username||url.password)return 'URL içinde kullanıcı adı veya parola olamaz. Kimlik bilgilerini URL’ye gömme.';
    if([...url.searchParams.keys()].some(k=>/token|key|secret|password|passwd|auth|credential|signature/i.test(k)))return 'URL sorgu parametrelerinde token, anahtar veya parola olamaz.';
    if(state.connections.some(c=>c.id!==exceptId&&c.project===projectId&&c.url===raw))return 'Bu sunucu adresi projede zaten tanımlı.';
    return null;
  };

  // ---- API keys -------------------------------------------------------------
  function keyRow(k){
    const u=keyUsage(k.id);
    return [
      `<tr data-key-row="${k.id}"><td><div class="row">${icon('key')} ${escape(k.name)}</div></td><td class="mono">${escape(k.masked)}</td><td>${escape(U.project(k.project).name)}</td>`,
      `<td class="muted">${fmtDate(k.createdAt)}</td><td class="muted">${u.last?`${fmtDate(u.last)} ${fmtTime(u.last).slice(0,5)}`:'Hiç kullanılmadı'}</td>`,
      `<td class="mono" data-key-requests>${num(u.count)}</td><td class="mono">${money(u.cost)}</td>`,
      `<td><span class="status ${k.revokedAt?'error':''}"><span class="dot"></span>${k.revokedAt?`İptal edildi · ${fmtDate(k.revokedAt)}`:'Etkin'}</span></td>`,
      `<td><button class="table-action" data-revoke="${k.id}" ${k.revokedAt?'disabled':''}>İptal et</button></td></tr>`
    ].join('');
  }
  function keys(){
    const visible=state.keys.filter(k=>U.visibleProjects().some(p=>p.id===k.project));
    return [
      pageHeader('BAĞLAN / API ANAHTARLARI','API anahtarları','Anahtarlarını proje bazında oluştur ve yönet.',`<button class="btn primary" data-action="new-key">${icon('plus')} Anahtar oluştur</button>`),
      notice('Bu ekrandaki anahtarlar yalnızca demo kimlikleridir; hiçbir servise erişim sağlamaz. Çalışma alanındaki her istek seçili anahtarla kaydedilir; iptal edilen anahtarla yeni istek başlatılamaz.'),
      '<div class="panel"><div class="table-wrap"><table><thead><tr><th>Anahtar adı</th><th>Anahtar</th><th>Proje</th><th>Oluşturulma</th><th>Son kullanım</th><th>İstek</th><th>Maliyet</th><th>Durum</th><th>İşlem</th></tr></thead>',
      `<tbody>${visible.map(keyRow).join('')||emptyRow(9,'Henüz anahtar oluşturulmadı.')}</tbody></table></div></div>`,
      '<div class="grid-two" style="margin-top:24px">',
      `<section class="panel"><div class="panel-body"><h2>${icon('folder')} Projeye özel erişim</h2><p class="muted small" style="margin:0">Her anahtar bir projeye bağlıdır. Böylece inference kullanımını ve maliyetini doğru proje altında takip edebilirsin.</p></div></section>`,
      `<section class="panel"><div class="panel-body"><h2>${icon('key')} Anahtarını koru</h2><p class="muted small" style="margin:0">Gerçek entegrasyonda anahtarlar yalnızca oluşturulduğunda gösterilmeli ve sunucu tarafında kullanılmalıdır.</p></div></section>`,
      '</div>'
    ].join('');
  }
  function keyModal(){
    openModal('Demo API anahtarı oluştur',[
      '<p>Oluşturulan anahtar yalnızca arayüz demosu içindir ve erişim yetkisi sağlamaz.</p><form data-form="key">',
      field('Anahtar adı','name','ör. development-key'),
      `<div class="form-field"><label for="field-project">Proje</label><select id="field-project" name="project">${U.projectOptions(state.project)}</select></div>`,
      actions('Demo anahtar oluştur'),'</form>'
    ].join(''));
  }

  // ---- MCP connections ------------------------------------------------------
  function connectionCard(c){
    return [
      `<article class="connection-card"><div class="connection-icon">${icon(c.icon)}</div><div class="grow"><h3>${escape(c.name)}</h3><p>${escape(c.desc)}</p><span class="mono">${escape(c.url)}</span></div>`,
      `<span class="tag muted mono">${c.tools} araç</span>`,
      `<div class="row"><span class="status ${c.enabled?'':'error'}">${c.enabled?'Demo etkin':'Kapalı'}</span>`,
      `<button class="switch ${c.enabled?'on':''}" role="switch" aria-checked="${c.enabled}" aria-label="${escape(c.name)} bağlantısını aç/kapat" data-toggle-mcp="${c.id}"><span></span></button>`,
      `<button class="table-action" data-edit-mcp="${c.id}">Düzenle</button><button class="table-action" data-delete-mcp="${c.id}">Sil</button></div></article>`
    ].join('');
  }
  function mcp(){
    const items=state.connections.filter(c=>c.project===state.project);
    return [
      pageHeader('ARAÇLAR / Bağlı araçlar','MCP bağlantıları','Model Context Protocol ile projene araçlar ve bağlam ekle.',`<button class="btn primary" data-action="new-mcp">${icon('plus')} Bağlantı ekle</button>`),
      notice('Bağlantı ekleme ve açma/kapatma yerel simülasyondur. Uzak sunuculara bağlanılmaz.'),
      `<div class="filter-bar"><span class="muted small">Proje</span><select id="mcp-project" aria-label="MCP projesi">${U.projectOptions(state.project)}</select><span class="result-count">${items.filter(c=>c.enabled).length} etkin bağlantı</span></div>`,
      `<div class="panel">${items.map(connectionCard).join('')||'<div class="empty-results">Bu projede bağlantı yok. İlk demo bağlantını ekle.</div>'}</div>`,
      `<section class="panel" style="margin-top:25px"><div class="panel-body"><div class="row" style="margin-bottom:15px">${icon('plug')}<h2 style="margin:0">Bir kez bağla. Her oturumda kullan.</h2></div>`,
      '<p class="muted small" style="max-width:670px;margin:0">MCP bağlantıları projeye aittir. Etkin araçlar, o projenin çalışma alanındaki bağlam panelinde görünür. Dokümantasyon, dosyalar ve kendi araçlarını aynı yerden yönetebilirsin.</p></div></section>'
    ].join('');
  }
  function mcpModal(item){
    openModal(item?'MCP bağlantısını düzenle':'MCP bağlantısı ekle',[
      `<p>${item?'Bağlantının adını, sunucu adresini veya projesini değiştir.':'Bir sunucu tanımı ekle.'} Bu prototipte bağlantı testi ve uzak erişim yapılmaz.</p>`,
      `<form data-form="mcp" ${item?`data-edit-id="${item.id}"`:''}>`,
      field('Bağlantı adı','name','ör. Project docs','text',item?`value="${escape(item.name)}"`:''),
      field('Sunucu URL','url','https://docs.example.com/mcp','url',item?`value="${escape(item.url)}"`:''),
      '<p class="muted small" style="margin-top:-8px">Kullanıcı adı, parola, token veya API anahtarı URL’ye gömülemez; kimlik bilgileri ayrı ve gizli tutulmalıdır. Yerel geliştirme dışında yalnızca HTTPS kabul edilir.</p>',
      `<div class="form-field"><label for="field-project">Proje</label><select id="field-project" name="project">${U.projectOptions(item?.project||state.project)}</select></div>`,
      actions(item?'Değişiklikleri kaydet':'Demo bağlantı ekle'),'</form>'
    ].join(''));
  }

  U.provide({ keyById, activeKeys, currentKey });

  U.register({
    state:{ keys:D.keys.map(x=>({...x})), selectedKey:{}, connections:D.connections.map(x=>({...x})) },
    pages:[
      {id:'keys', section:'inference', order:50, icon:'key', label:'API anahtarları', render:keys},
      {id:'mcp', section:'inference', order:60, icon:'plug', label:'MCP bağlantıları', render:mcp}
    ],
    actions:{ 'new-key':keyModal, 'new-mcp':()=>mcpModal() },
    click:{
      editMcp:id=>mcpModal(state.connections.find(c=>c.id===id)),
      deleteMcp:id=>{
        const c=state.connections.find(c=>c.id===id);
        confirmModal('MCP bağlantısını sil',`<strong>${escape(c.name)}</strong> bağlantısı <strong>${escape(U.project(c.project).name)}</strong> projesinden kaldırılacak. Bu projedeki oturumlar bu araçları artık göremez.`,`data-confirm-delete-mcp="${c.id}"`,'Bağlantıyı sil');
      },
      confirmDeleteMcp:id=>{const c=state.connections.find(c=>c.id===id);state.connections=state.connections.filter(x=>x!==c);closeModal();render();toast(`${c.name} bağlantısı silindi.`);},
      toggleMcp:id=>{const c=state.connections.find(c=>c.id===id);c.enabled=!c.enabled;render();toast(`${c.name}: ${c.enabled?'demo etkin':'kapalı'}.`);},
      revoke:id=>{
        const k=keyById(id);
        confirmModal('Demo anahtarı iptal et',`<strong>${escape(k.name)}</strong> için demo durumu “İptal edildi” olacak. Bu anahtarla yeni inference isteği başlatılamaz; devam eden istekler tamamlanır ve geçmiş kullanım kayıtları korunur.`,`data-confirm-revoke="${k.id}"`,'Demo anahtarı iptal et');
      },
      confirmRevoke:id=>{keyById(id).revokedAt=new Date().toISOString();closeModal();render();toast('Demo anahtar iptal edildi.');}
    },
    forms:{
      key:(f,v)=>{
        const raw='uk_demo_'+uid().replaceAll('-','');
        if(state.keys.some(k=>k.project===v.project&&sameName(k.name,v.name))){toast('Bu projede aynı isimde bir anahtar zaten var.');return;}
        const key={id:uid(),name:v.name,project:v.project,masked:'uk_demo_••••••••'+raw.slice(-4),createdAt:new Date().toISOString(),revokedAt:null};
        state.keys.unshift(key);state.selectedKey[v.project]=key.id;render();
        openModal('Demo anahtarın hazır',`<p>Bu kimlik gerçek erişim sağlamaz. Yalnızca bu pencerede tam olarak gösterilir.</p><pre class="code-block">${raw}</pre><div class="modal-actions"><button class="btn primary" id="copy-new-key">${icon('copy')} Demo anahtarı kopyala</button><button class="btn" data-action="close-modal">Tamam</button></div>`);
        $('#copy-new-key').addEventListener('click',()=>copy(raw));
      },
      mcp:(f,v)=>{
        const editId=f.dataset.editId, error=mcpUrlError(v.url,v.project,editId);
        if(error){toast(error);return;}
        if(state.connections.some(c=>c.id!==editId&&c.project===v.project&&sameName(c.name,v.name))){toast('Bu projede aynı isimde bir bağlantı zaten var.');return;}
        if(editId)Object.assign(state.connections.find(c=>c.id===editId),{name:v.name,url:v.url,project:v.project});
        else state.connections.push({id:uid(),name:v.name,desc:'Özel MCP bağlantısı · Yerel demo',url:v.url,project:v.project,icon:'plug',enabled:true,tools:0});
        state.project=v.project;closeModal();navigate('mcp');toast(editId?'Bağlantı güncellendi. Uzak sunucuya bağlanılmadı.':'Demo bağlantı eklendi. Uzak sunucuya bağlanılmadı.');
      }
    },
    change:{ '#mcp-project':el=>{U.selectProject(el.value);render();} }
  });
})();
