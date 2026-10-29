/* Sağlayıcı, model ve fiyatlandırma — sahibi: Ural Şenyılmaz.
   Tablolar: Provider, AIModel, ModelPrice. Ekranlar: Modeller, Sağlayıcı paneli. */
(() => {
  'use strict';
  const U = window.UKUS;
  const { D, state, $, escape, money, num, uid, pct, compact, icon, fmtDate, localInput, fromLocalInput, monthKey, monthLabel, currentPeriod,
    notice, emptyRow, pageHeader, field, actions, openModal, closeModal, toast, render } = U;

  const model = id => D.models.find(x=>x.id === (id || state.model));
  const getProvider = id => state.providers.find(p => p.id === id);
  const providerFor = m => getProvider(m.providerId);
  // A model taken off sale keeps its provider and history but cannot serve new requests.
  const isActiveModel = m => m.active!==false;
  const providerMark = m => `<span class="provider-dot ${m.color}">${escape(m.letter)}</span>`;
  // ModelPrice periods: the latest period whose validFrom is not after the given time applies.
  const pricePeriods = modelId => D.prices.filter(p=>p.model===modelId).sort((a,b)=>a.validFrom.localeCompare(b.validFrom));
  const priceAt = (modelId, at) => { const t=at?Date.parse(at):Date.now(); return pricePeriods(modelId).filter(p=>Date.parse(p.validFrom)<=t).at(-1); };
  const priceById = id => D.prices.find(p=>p.id===id);
  const nextPrice = modelId => pricePeriods(modelId).find(p=>Date.parse(p.validFrom)>Date.now());
  const sameName = (a, b) => a.toLocaleLowerCase('tr')===b.toLocaleLowerCase('tr');

  // ---- Model catalog --------------------------------------------------------
  function filteredModels(){
    const q=state.filters.modelSearch.toLocaleLowerCase('tr');
    return D.models.filter(m=>isActiveModel(m)
      &&(state.filters.provider==='all'||providerFor(m).name===state.filters.provider)
      &&[m.name,providerFor(m).name,...m.tags].join(' ').toLocaleLowerCase('tr').includes(q));
  }
  function modelCard(m){
    const pr=priceAt(m.id), next=nextPrice(m.id);
    return [
      `<article class="model-card"><div class="row">${providerMark(m)}<div><h2>${escape(m.name)}</h2><span class="muted small">${providerFor(m).name}</span></div><span class="tag mono muted" style="margin-left:auto">${m.context}</span></div>`,
      `<p class="desc">${m.desc}</p><div class="tags">${m.tags.map(t=>`<span class="tag">${t}</span>`).join('')}</div>`,
      '<dl class="detail-list">',
      [['Giriş / 1M token',pr.input],['Çıkış / 1M token',pr.output],['Cache hit / 1M token',pr.cache]].map(([l,p])=>`<div class="detail-row"><dt>${l}</dt><dd>${money(p,3)}</dd></div>`).join(''),
      `<div class="detail-row"><dt>Fiyat dönemi</dt><dd><button class="table-action" data-price-history="${m.id}">${fmtDate(pr.validFrom)}’den beri</button></dd></div>`,
      next?`<div class="detail-row"><dt>Planlanan fiyat</dt><dd class="accent">${fmtDate(next.validFrom)} · ${money(next.input,3)} giriş</dd></div>`:'',
      `<div class="detail-row"><dt>Sağlayıcı instance limiti</dt><dd>${num(providerFor(m).maxInstances)}</dd></div></dl>`,
      `<div class="model-card-footer"><label class="compare-check"><input type="checkbox" data-compare="${m.id}" ${state.compare.has(m.id)?'checked':''}> Karşılaştır</label><button class="btn" data-use-model="${m.id}">Dene ${icon('chevron')}</button></div></article>`
    ].join('');
  }
  function modelCards(){
    const items=filteredModels();
    return items.length?items.map(modelCard).join(''):'<div class="panel empty-results" style="grid-column:1/-1">Aramanızla eşleşen model bulunamadı.</div>';
  }
  function compareTray(){
    return state.compare.size?`<div class="compare-footer"><span>${state.compare.size} model seçildi <span class="muted">/ en fazla 3</span></span><div class="row"><button class="context-link" data-action="clear-compare">Temizle</button><button class="btn primary" data-action="compare" ${state.compare.size<2?'disabled':''}>Modelleri karşılaştır ${icon('chevron')}</button></div></div>`:'';
  }
  function updateModelCount(){const el=$('#model-count');if(el)el.textContent=`${filteredModels().length} model`;}
  function refreshModels(){$('#model-results').innerHTML=modelCards();updateModelCount();}
  function models(){
    return [
      pageHeader('KEŞFET / MODELLER','Model kataloğu','Sağlayıcıları keşfet, fiyatları karşılaştır ve denemeye başla.'),
      `<div class="notice">${icon('info')} Fiyatlar tasarım amaçlı örnektir; güncel sağlayıcı tarifelerini temsil etmez.</div>`,
      `<div class="filter-bar"><div class="search">${icon('search')}<input type="text" id="model-search" placeholder="Model veya özellik ara…" aria-label="Model ara" value="${escape(state.filters.modelSearch)}"></div>`,
      `<select id="provider-filter" aria-label="Sağlayıcı filtresi"><option value="all">Tüm sağlayıcılar</option>${[...new Set(D.models.map(m=>providerFor(m).name))].map(p=>`<option ${p===state.filters.provider?'selected':''}>${p}</option>`).join('')}</select>`,
      '<span class="result-count" id="model-count"></span></div>',
      `<div class="model-grid" id="model-results">${modelCards()}</div><div id="compare-tray">${compareTray()}</div>`
    ].join('');
  }
  function compareModal(){
    const ms=[...state.compare].map(id=>model(id));
    const rows=[
      ['Sağlayıcı',m=>providerFor(m).name],['Maks. eşzamanlı instance',m=>providerFor(m).maxInstances],['Bağlam',m=>m.context],
      ['Giriş / 1M',m=>money(priceAt(m.id).input,3)],['Çıkış / 1M',m=>money(priceAt(m.id).output,3)],['Cache hit / 1M',m=>money(priceAt(m.id).cache,3)],
      ['Fiyat dönemi',m=>`${fmtDate(priceAt(m.id).validFrom)}’den beri`],['Örnek gecikme',m=>m.latency],['Özellikler',m=>m.tags.join(', ')]
    ];
    openModal('Modelleri yan yana karşılaştır',[
      '<p>Fiyatlar örnektir. Gecikmeler ölçülmüş servis sonuçları değildir.</p>',
      `<div class="table-wrap"><table class="comparison-table"><thead><tr><th>Özellik</th>${ms.map(m=>`<th>${escape(m.name)}</th>`).join('')}</tr></thead>`,
      `<tbody>${rows.map(([l,f])=>`<tr><td>${l}</td>${ms.map(m=>`<td class="mono">${f(m)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
    ].join(''),true);
  }
  function priceHistoryModal(id){
    const m=model(id),current=priceAt(m.id),periods=pricePeriods(m.id);
    const row=(pr,i)=>{
      const label=pr===current?'Güncel':pr.validFrom>current.validFrom?'Planlandı':'Geçmiş', cls=pr===current?'':pr.validFrom>current.validFrom?'warn':'muted';
      return [
        `<tr data-price-period="${pr.id}"><td class="mono">${fmtDate(pr.validFrom)} – ${periods[i+1]?fmtDate(periods[i+1].validFrom):'…'}</td>`,
        `<td class="mono">${money(pr.input,3)}</td><td class="mono">${money(pr.output,3)}</td><td class="mono">${money(pr.cache,3)}</td>`,
        `<td class="mono">${num(state.logs.filter(l=>l.priceId===pr.id).length)}</td><td><span class="status ${cls}"><span class="dot"></span>${label}</span></td></tr>`
      ].join('');
    };
    openModal(`${escape(m.name)} fiyat geçmişi`,[
      `<p>${escape(providerFor(m).name)} · USD / 1M token. Her istek, başladığı anda geçerli olan dönemin fiyatıyla kaydedilir.</p>`,
      '<div class="table-wrap"><table><thead><tr><th>Dönem</th><th>Giriş</th><th>Çıkış</th><th>Cache hit</th><th>İstek</th><th>Durum</th></tr></thead>',
      `<tbody>${periods.map(row).reverse().join('')}</tbody></table></div>`
    ].join(''),true);
  }

  // ---- Provider panel -------------------------------------------------------
  function provider() {
    const p = getProvider(state.managedProvider);
    const supplied = D.models.filter(m => m.providerId === p.id);
    const active = U.activeInstances(p.id), available = p.maxInstances - active;
    // Providers see aggregate usage of their models across all customers, without customer or project details.
    const f = state.filters, months = [...new Set([currentPeriod(),...state.logs.map(l=>monthKey(l.createdAt))])].sort().reverse();
    const logs = state.logs.filter(l=>supplied.some(m=>m.id===l.model)&&(f.providerMonth==='all'||monthKey(l.createdAt)===f.providerMonth));
    const total = U.usage(logs), success = logs.filter(l=>l.status==='success').length, finished = logs.filter(l=>l.status!=='running').length;
    const successRate = list => { const done=list.filter(l=>l.status!=='running'); return done.length?pct(done.filter(l=>l.status==='success').length/done.length*100):'—'; };
    const stat = (attr, key, label, value, caption) => `<div class="stat" ${attr}="${key}"><div class="stat-label">${label}</div><div class="stat-value">${value}</div><div class="stat-foot">${caption}</div></div>`;
    const usageRow = m => { const ml=logs.filter(l=>l.model===m.id),u=U.usage(ml); return [
      `<tr data-model-usage="${m.id}"><td><div class="row">${providerMark(m)}${escape(m.name)}</div></td><td class="mono">${num(u.requests)}</td><td class="mono">${successRate(ml)}</td>`,
      `<td class="mono">${compact(u.input)} <span class="muted">/</span> ${compact(u.output)}</td><td class="mono">${compact(u.cache)}</td><td class="mono">${money(u.cost)}</td></tr>`
    ].join(''); };
    const priceRow = m => { const pr=priceAt(m.id),next=nextPrice(m.id); return [
      `<tr><td><div class="row">${providerMark(m)}<div>${escape(m.name)}<div class="muted small" style="margin-top:4px">${isActiveModel(m)?escape(p.name):'<span class="status muted"><span class="dot"></span>Yayında değil</span>'}</div></div></div></td>`,
      `<td class="mono">${money(pr.input,3)}</td><td class="mono">${money(pr.output,3)}</td><td class="mono">${money(pr.cache,3)}</td>`,
      `<td class="muted small">${fmtDate(pr.validFrom)}’den beri${next?`<div class="accent" style="margin-top:4px">Planlandı: ${fmtDate(next.validFrom)}</div>`:''}</td><td>${U.capacityChip(m)}</td>`,
      `<td><div class="row gap-sm"><button class="table-action" data-edit-price="${m.id}">Yeni fiyat dönemi</button><button class="table-action" data-price-history="${m.id}">Geçmiş (${pricePeriods(m.id).length})</button><button class="table-action" data-toggle-model="${m.id}">${isActiveModel(m)?'Yayından kaldır':'Yayına al'}</button></div></td></tr>`
    ].join(''); };
    return [
      pageHeader('Sağlayıcı / Yönetim','Sağlayıcı paneli','Modellerini, fiyat dönemlerini, kullanım istatistiklerini ve ortak instance kapasiteni yönet.',
        `<div class="provider-controls"><label class="muted small" for="managed-provider">Sağlayıcı</label><select id="managed-provider" aria-label="Yönetilen sağlayıcı">${state.providers.map(item=>`<option value="${item.id}" ${item.id===p.id?'selected':''}>${escape(item.name)}</option>`).join('')}</select><button class="btn" data-action="new-provider">${icon('plus')} Sağlayıcı ekle</button><button class="btn primary" data-action="provider-add">${icon('plus')} Model ekle</button></div>`),
      '\n      ',notice('Bu panel model sağlayıcısının görünümüdür: kullanım tüm müşterilerin toplamıdır, müşteri veya proje bilgisi gösterilmez. Kapasiteler demo hizmetine aittir; gerçek sağlayıcıların limitlerini temsil etmez.'),
      `\n      <section class="panel" style="margin-bottom:24px"><div class="panel-head"><h2 data-provider-name>${escape(p.name)}</h2><div class="row gap-sm"><span class="muted small mono" data-provider-email>${escape(p.email)}</span><button class="table-action" data-action="edit-provider">Bilgileri düzenle</button></div></div></section>`,
      '\n      <div class="stats">',
      stat('data-provider-stat','models','Model sayısı',num(supplied.length),`${supplied.filter(isActiveModel).length} yayında · bu sağlayıcıya bağlı`),
      stat('data-provider-stat','max','Maks. eşzamanlı instance',num(p.maxInstances),'Tüm modellerin ortak üst sınırı'),
      stat('data-provider-stat','active','Aktif instance',num(active),'Devam eden demo istekleri'),
      stat('data-provider-stat','available','Kullanılabilir instance',num(available),'Yeni istekler için boş kapasite'),
      '</div>',
      `\n      <section class="panel provider-capacity"><div class="panel-head"><h2>${escape(p.name)} kapasitesi</h2><button class="btn" data-edit-capacity="${p.id}">${icon('settings')} Kapasiteyi düzenle</button></div>`,
      `<div class="panel-body"><div class="row between"><span class="muted small">1 aktif istek = 1 instance. Bu sağlayıcıya bağlı tüm modeller ortak kapasiteyi kullanır.</span><strong class="mono" data-provider-usage>${active} / ${p.maxInstances}</strong></div>`,
      `<div class="usage-track" role="progressbar" aria-label="Sağlayıcı instance kullanımı" aria-valuemin="0" aria-valuemax="${p.maxInstances}" aria-valuenow="${active}"><div class="usage-fill" style="width:${100*active/p.maxInstances}%"></div></div></div></section>`,
      `\n      <section class="panel" style="margin-bottom:24px"><div class="panel-head"><h2>Kullanım istatistikleri</h2><select id="provider-month" aria-label="İstatistik dönemi" style="width:auto;flex:0 0 auto">${months.map(k=>`<option value="${k}" ${f.providerMonth===k?'selected':''}>${monthLabel(k)}</option>`).join('')}<option value="all" ${f.providerMonth==='all'?'selected':''}>Tüm dönemler</option></select></div>`,
      '\n        <div class="stats" style="margin:0;border:0;border-radius:0;border-bottom:1px solid var(--border)">',
      stat('data-provider-usage-stat','requests','İstek',num(total.requests),`${num(total.errors)} hata · ${num(total.cancelled)} iptal`),
      stat('data-provider-usage-stat','success','Başarı oranı',finished?pct(success/finished*100):'—','tamamlanan istekler'),
      stat('data-provider-usage-stat','tokens','Token',compact(total.input+total.output),`${compact(total.cache)} cache hit`),
      stat('data-provider-usage-stat','revenue','Gelir',money(total.cost),'yalnızca başarılı istekler'),
      '</div>',
      '\n        <div class="table-wrap"><table id="provider-usage-table"><thead><tr><th>Model</th><th>İstek</th><th>Başarı</th><th>Giriş / çıkış</th><th>Cache hit</th><th>Gelir</th></tr></thead>',
      `<tbody>${supplied.map(usageRow).join('')||emptyRow(6,'Bu sağlayıcıya henüz model eklenmedi.')}</tbody></table></div></section>`,
      '\n      <section class="panel"><div class="panel-head"><h2>Model fiyatlandırmaları</h2><span class="muted small">USD / 1M token</span></div>',
      '<div class="table-wrap"><table id="price-table"><thead><tr><th>Model</th><th>Giriş</th><th>Çıkış</th><th>Cache hit</th><th>Geçerlilik</th><th>Ortak instance limiti</th><th>İşlem</th></tr></thead>',
      `<tbody>${supplied.map(priceRow).join('')||emptyRow(7,'Bu sağlayıcıya henüz model eklenmedi.')}</tbody></table></div></section>`,
      `\n      <section class="panel" style="margin-top:24px"><div class="panel-body"><h2>${icon('clock')} İstek ve kapasite ilişkisi</h2><p class="muted small" style="margin:0">Her demo istek, modelin sağlayıcısından bir instance kullanır. Kapasite doluyken yeni istek başlatılmaz; mevcut istek tamamlandığında veya durdurulduğunda instance serbest kalır. Farklı oturumlar ve projeler aynı sağlayıcının kapasitesini paylaşır. Diğer sağlayıcıların kapasitesi bağımsızdır. Yayından kaldırılan model yeni isteklerde kullanılamaz; geçmiş kayıtları ve sağlayıcısı değişmez.</p></div></section>`
    ].join('');
  }
  function providerModal(p){
    openModal(p?'Sağlayıcı bilgileri':'Sağlayıcı ekle',[
      `<p>${p?'Sağlayıcının adı ve iletişim e-postası.':'Yeni sağlayıcı kendi bağımsız instance kapasitesiyle eklenir.'}</p><form data-form="provider" ${p?`data-edit-id="${p.id}"`:''}>`,
      field('Sağlayıcı adı','name','ör. Cohere','text',p?`value="${escape(p.name)}"`:''),
      field('İletişim e-postası','email','provider@example.com','email',p?`value="${escape(p.email)}"`:''),
      p?'':field('Maksimum eşzamanlı instance','maxInstances','','number','min="1" step="1" value="2"'),
      actions(p?'Kaydet':'Sağlayıcı ekle'),'</form>'
    ].join(''));
  }
  function addProviderModel() {
    const p = getProvider(state.managedProvider);
    openModal('Sağlayıcıya model ekle',`<p>${escape(p.name)} için bir demo model oluştur. Yeni model, sağlayıcının ${p.maxInstances} instance limitini diğer modellerle paylaşır.</p><form data-form="provider-model" data-provider-id="${p.id}">
      ${field('Model adı','name','Ör. Özel model')}
      ${field('Bağlam penceresi (token)','context','','number','min="1" step="1" value="128000"')}
      ${field('Giriş fiyatı / 1M token (USD)','input','','number','min="0" step="0.001" value="1"')}
      ${field('Çıkış fiyatı / 1M token (USD)','output','','number','min="0" step="0.001" value="3"')}
      ${field('Cache hit fiyatı / 1M token (USD)','cache','','number','min="0" step="0.001" value="0.1"')}
      ${actions('Model ekle')}</form>`);
  }
  function capacityModal(id){
    const p=getProvider(id), active=U.activeInstances(p.id);
    openModal('Eşzamanlı instance kapasitesi',[
      `<p>${escape(p.name)} için tüm modellerin paylaşacağı üst sınır. Şu anda ${active} instance kullanımda.</p><form data-form="capacity" data-provider-id="${p.id}">`,
      field('Maksimum eşzamanlı instance','maxInstances','','number',`min="1" step="1" max="${Number.MAX_SAFE_INTEGER}" value="${p.maxInstances}"`),
      '<p class="muted small">Pozitif bir tam sayı gir. Limit, aktif instance sayısının altına indirilemez.</p>',
      actions('Kapasiteyi kaydet'),'</form>'
    ].join(''));
  }
  function priceModal(id){
    const m=model(id),pr=priceAt(m.id),now=localInput(new Date().toISOString());
    openModal('Yeni fiyat dönemi',[
      `<p>${escape(m.name)} · USD / 1M token. Kullanılmış fiyat kaydı değiştirilmez; yeni fiyat, seçilen tarihten itibaren yeni istekler için geçerli olan yeni bir dönem açar.</p><form data-form="price" data-model="${m.id}">`,
      field('Giriş token fiyatı','input','','number',`min="0" step="0.001" value="${pr.input}"`),
      field('Çıkış token fiyatı','output','','number',`min="0" step="0.001" value="${pr.output}"`),
      field('Cache hit fiyatı','cache','','number',`min="0" step="0.001" value="${pr.cache}"`),
      field('Geçerlilik başlangıcı (İstanbul saati)','validFrom','','datetime-local',`min="${now}" value="${now}"`),
      actions('Fiyat dönemi aç'),'</form>'
    ].join(''));
  }

  U.provide({ model, getProvider, providerFor, isActiveModel, providerMark, pricePeriods, priceAt, priceById });

  U.register({
    state:{ model:'claude-sonnet', providers:D.providers.map(x=>({...x})), compare:new Set(), managedProvider:'anthropic' },
    filters:{ modelSearch:'', provider:'all', providerMonth:currentPeriod() },
    pages:[
      {id:'models', section:'inference', order:30, icon:'cube', label:'Modeller', render:models, badge:()=>D.models.filter(isActiveModel).length},
      {id:'provider', section:'provider', order:10, icon:'server', label:'Sağlayıcı paneli', render:provider}
    ],
    actions:{
      'clear-compare':()=>{state.compare.clear();render();},
      'compare':compareModal,
      'provider-add':addProviderModel,
      'new-provider':()=>providerModal(),
      'edit-provider':()=>providerModal(getProvider(state.managedProvider))
    },
    click:{
      priceHistory:priceHistoryModal,
      editPrice:priceModal,
      editCapacity:capacityModal,
      toggleModel:id=>{
        const m=model(id);m.active=!isActiveModel(m);state.compare.delete(m.id);
        if(!m.active&&state.model===m.id)state.model=D.models.find(isActiveModel)?.id;
        render();toast(m.active?`${m.name} yeniden yayında.`:`${m.name} yayından kaldırıldı; yeni isteklerde kullanılamaz, geçmiş kayıtlar korunur.`);
      }
    },
    forms:{
      capacity:(f,v)=>{
        const p=getProvider(f.dataset.providerId), limit=Number(v.maxInstances);
        if(!p || !Number.isSafeInteger(limit) || limit<1){toast('Instance limiti pozitif bir tam sayı olmalı.');return;}
        if(limit<U.activeInstances(p.id)){toast('Limit aktif instance sayısının altına indirilemez. Önce isteklerin bitmesini bekle veya durdur.');return;}
        p.maxInstances=limit;
        closeModal();render();toast(`${p.name} kapasitesi ${limit} instance olarak güncellendi.`);
      },
      'provider-model':(f,v)=>{
        const p=getProvider(f.dataset.providerId), contextTokens=Number(v.context);
        const prices=['input','output','cache'].map(key=>Number(v[key]));
        if(!p || !Number.isSafeInteger(contextTokens) || contextTokens<1 || prices.some(n=>!Number.isFinite(n)||n<0)){toast('Geçerli bağlam uzunluğu ve sıfır veya pozitif fiyatlar gir.');return;}
        if(prices[2]>prices[0]){toast('Cache hit fiyatı giriş fiyatından yüksek olamaz.');return;}
        if(D.models.some(m=>m.providerId===p.id&&sameName(m.name,v.name))){toast('Bu sağlayıcıda aynı isimde bir model zaten var.');return;}
        const id='custom_'+uid().replaceAll('-',''), exemplar=D.models.find(m=>m.providerId===p.id);
        const context=contextTokens%1000000===0?(contextTokens/1000000)+'M':contextTokens%1000===0?(contextTokens/1000)+'K':String(contextTokens);
        D.models.push({id,name:v.name,version:id+'-demo',providerId:p.id,letter:exemplar?.letter||p.name[0],color:exemplar?.color||'violet',desc:'Sağlayıcıya eklenen özel demo model.',context,latency:'Demo',tags:['Özel model']});
        D.prices.push({id:`price_${id}_1`,model:id,input:prices[0],output:prices[1],cache:prices[2],validFrom:new Date().toISOString()});
        state.managedProvider=p.id;closeModal();render();toast(`${p.name} sağlayıcısına model eklendi; ortak kapasiteye bağlandı.`);
      },
      provider:(f,v)=>{
        const editId=f.dataset.editId;
        if(state.providers.some(p=>p.id!==editId&&sameName(p.name,v.name))){toast('Bu isimde bir sağlayıcı zaten var.');return;}
        if(editId){Object.assign(getProvider(editId),{name:v.name,email:v.email});closeModal();render();toast('Sağlayıcı bilgileri güncellendi.');return;}
        const limit=Number(v.maxInstances);
        if(!Number.isSafeInteger(limit)||limit<1){toast('Instance limiti pozitif bir tam sayı olmalı.');return;}
        const p={id:'prov_'+uid().replaceAll('-','').slice(0,8),name:v.name,email:v.email,maxInstances:limit};
        state.providers.push(p);state.managedProvider=p.id;closeModal();render();toast(`${p.name} eklendi. Şimdi model ekleyebilirsin.`);
      },
      price:(f,v)=>{
        const m=model(f.dataset.model),values=['input','output','cache'].map(k=>Number(v[k]));
        if(values.some(n=>!Number.isFinite(n)||n<0)){toast('Geçerli, sıfır veya pozitif fiyatlar gir.');return;}
        if(values[2]>values[0]){toast('Cache hit fiyatı giriş fiyatından yüksek olamaz.');return;}
        // Backdating is not allowed: a start in the current minute takes effect immediately.
        const now=new Date().toISOString(),chosen=fromLocalInput(v.validFrom);
        if(!chosen||chosen<fromLocalInput(localInput(now))){toast('Geçerlilik başlangıcı geçmişte olamaz.');return;}
        const validFrom=chosen>now?chosen:now;
        if(pricePeriods(m.id).some(p=>p.validFrom>=validFrom)){toast('Bu tarihte veya sonrasında başlayan bir fiyat dönemi zaten var.');return;}
        D.prices.push({id:`price_${m.id}_${pricePeriods(m.id).length+1}_${uid().slice(0,4)}`,model:m.id,input:values[0],output:values[1],cache:values[2],validFrom});
        closeModal();render();toast(validFrom===now?'Yeni fiyat dönemi başladı. Geçmiş istekler eski fiyatlarıyla korundu.':`Yeni fiyat dönemi ${fmtDate(validFrom)} tarihinde başlayacak.`);
      }
    },
    input:{ '#model-search':el=>{state.filters.modelSearch=el.value;refreshModels();} },
    change:{
      '#managed-provider':el=>{state.managedProvider=el.value;render();},
      '#provider-month':el=>{state.filters.providerMonth=el.value;render();},
      '#provider-filter':el=>{state.filters.provider=el.value;refreshModels();},
      '[data-compare]':el=>{
        if(el.checked&&state.compare.size===3){el.checked=false;toast('En fazla 3 model karşılaştırabilirsin.');return;}
        if(el.checked)state.compare.add(el.dataset.compare);else state.compare.delete(el.dataset.compare);
        $('#compare-tray').innerHTML=compareTray();
      }
    },
    on:{ render:updateModelCount }
  });
})();
