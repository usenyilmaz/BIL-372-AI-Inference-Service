/* Inference istekleri: çalışma alanı, istek yaşam döngüsü, kapasite ve kayıtlar — sahibi: Ural Şenyılmaz.
   Tablo: InferenceRequest. Ekranlar: Çalışma alanı, İstek kayıtları. */
(() => {
  'use strict';
  const U = window.UKUS;
  const { D, state, $, escape, money, num, uid, icon, fmtDate, fmtTime, monthKey, monthLabel,
    notice, emptyRow, pageHeader, openModal, closeModal, toast, render, navigate, copy } = U;
  const { model, providerFor, providerMark, priceAt, priceById, isActiveModel } = U;

  // Demo policy: only successful requests are charged; running, failed and cancelled requests cost 0.
  const cost = log => { if(log.status!=='success')return 0; if(log.realCost!=null)return Number(log.realCost); const m=priceById(log.priceId); return ((Math.max(0,log.input-log.cache)*m.input)+(log.output*m.output)+(log.cache*m.cache))/1e6; };
  const usage = logs => logs.reduce((u,l)=>{u.requests++;u.input+=l.input;u.output+=l.output;u.cache+=l.cache;u.cost+=cost(l);if(l.status==='error')u.errors++;if(l.status==='cancelled')u.cancelled++;return u;},{requests:0,input:0,output:0,cache:0,cost:0,errors:0,cancelled:0});
  const STATUS = {running:['Çalışıyor','warn'],success:['Başarılı',''],error:['Hata','error'],cancelled:['İptal edildi','muted']};
  const statusView = l => `<span class="status ${STATUS[l.status][1]}"><span class="dot"></span>${STATUS[l.status][0]}</span>`;
  const customerLogs = () => { const allowed=new Set(U.visibleProjects().map(p=>p.id)); return state.logs.filter(l=>allowed.has(l.project)); };
  const logMonths = () => [...new Set(customerLogs().map(l=>monthKey(l.createdAt)))].sort().reverse();
  const LOG_PAGE_SIZE = 20;
  const session = () => state.sessions.find(x=>x.id === state.currentSession);
  const sessionPending = () => state.pending.get(state.currentSession);

  // ---- Provider capacity: one running request occupies one instance of its provider ----
  const activeInstances = providerId => [...state.pending.values()].filter(p => p.providerId === providerId).length;
  function capacityChip(m = model()) {
    const p = providerFor(m), active = activeInstances(p.id);
    return `<span class="capacity-chip ${active >= p.maxInstances ? 'full' : ''}" data-capacity-provider="${p.id}" title="${escape(p.name)}: ${active} aktif / ${p.maxInstances} maksimum eşzamanlı instance. Bu sağlayıcının tüm modelleri ortak kapasiteyi kullanır.">${active} / ${p.maxInstances} instance</span>`;
  }
  function releaseInstance(pending) {
    clearInterval(pending.timer);
    if (state.pending.get(pending.sessionId) === pending) state.pending.delete(pending.sessionId);
    pending.assistant.streaming = false;
  }


  // ---- Bu bilgisayardaki sunucu ------------------------------------------------------------------------
  // Statik sitede (GitHub Pages, serve.py) API yoktur ve çalışma alanı demo yanıt gösterir. Aynı bilgisayarda
  // UKUŞ sunucusu çalışıyorsa (python -m backend, varsayılan http://127.0.0.1:3000; .env'de CORS_ORIGINS bu siteyi
  // içermeli) site onu bulur. Kullanıcı "Yerel sunucuya bağlan" derse bir kez kurumsal hesap açılır (aylık fatura:
  // bakiye gerekmez) ve API anahtarı bu tarayıcıda saklanır; mesajlar OpenAI uyumlu /v1/chat/completions'a gider.
  // Oturum çerezi kullanılmaz; anahtar yalnızca bu bilgisayardaki sunucuya gönderilir.
  const LOCAL_KEY = 'ukus.localKey', LOCAL_URL = 'ukus.localServer';
  const store = (() => { try { return window.localStorage; } catch { return null; } })();
  // status: idle (henüz bakılmadı) | probing | ready | unreachable | llm_down | db_down | off (bu sayfada geçerli değil)
  const local = { url:(store?.getItem(LOCAL_URL) || 'http://127.0.0.1:3000').replace(/\/+$/,''), key:store?.getItem(LOCAL_KEY) || null, ready:false, status:'idle', lastProbe:0 };
  const localOn = () => local.ready && Boolean(local.key);
  // Chrome, herkese açık bir sitenin 127.0.0.1'e erişmesi için izin sorabilir; yanıt beklenirken istek açık kalır.
  // Bu yüzden kısa bir zaman aşımı yok: 60 sn içinde izin verilirse yoklama başarılı olur.
  const PROBE_TIMEOUT = 60000, REPROBE_GAP = 10000;
  /* Yoklamayı başlatır ve durumu hemen 'probing' yapar; çizim çağırana kalır (render içinden de çağrılabilir). */
  function startProbe() {
    if (!window.fetch || !/^https?:$/.test(location.protocol) || location.origin === local.url) { local.status = 'off'; return; }
    if (local.status === 'probing') return;
    local.status = 'probing'; local.ready = false; local.lastProbe = Date.now();
    probe();
  }
  async function probe() {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), PROBE_TIMEOUT);
    try {
      const health = await (await fetch(local.url + '/api/health', { signal: ctl.signal })).json();
      local.status = health.llm !== 'ok' ? 'llm_down' : health.database !== 'ok' ? 'db_down' : 'ready';
    } catch { local.status = 'unreachable'; } finally { clearTimeout(timer); }
    local.ready = local.status === 'ready';
    if (state.page === 'playground') render();
  }
  function findLocal() { startProbe(); render(); }
  // Sunucu sonradan açıldıysa ya da izin sonradan verildiyse: sekmeye dönünce yeniden bakılır (en sık 10 sn'de bir).
  window.addEventListener?.('focus', () => {
    if (!local.ready && !['idle', 'off', 'probing'].includes(local.status) && Date.now() - local.lastProbe > REPROBE_GAP) findLocal();
  });
  async function connectLocal() {
    const rnd = (window.crypto?.randomUUID?.() || `${Date.now()}${Math.random()}`).replace(/[^A-Za-z0-9]/g, '');
    try {
      const response = await fetch(local.url + '/api/auth/signup', {
        method:'POST', headers:{ 'Content-Type':'application/json', 'X-UKUS-Request':'1' },
        body:JSON.stringify({ kind:'organization', fullName:'Yerel kullanıcı', organizationName:'Yerel çalışma alanı',
          email:`yerel-${rnd.slice(0, 12).toLowerCase()}@example.test`, password:`${rnd}${rnd}`.slice(0, 64) })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.apiKey) throw new Error(data.message || 'Yerel hesap açılamadı.');
      local.key = data.apiKey;
      store?.setItem(LOCAL_KEY, data.apiKey);
      toast('Yerel sunucuya bağlanıldı. Yanıtlar artık bu bilgisayardaki modelden gelir.');
    } catch (error) {
      if (error instanceof TypeError) { local.status = 'unreachable'; local.ready = false; }
      toast(error instanceof TypeError ? 'Yerel sunucuya ulaşılamadı.' : error.message);
    }
    render();
  }
  function disconnectLocal() { local.key = null; store?.removeItem(LOCAL_KEY); toast('Yerel sunucu bağlantısı kaldırıldı; demo yanıtlara dönüldü.'); render(); }
  const LOCAL_ERRORS = {
    unreachable: 'Yerel sunucuya ulaşılamadı ({url}). Sunucu açık değil ya da tarayıcı yerel ağ erişimine izin vermedi.',
    llm_down: 'Yerel sunucu açık ama model sunucusu (llama-server) çalışmıyor.',
    db_down: 'Yerel sunucu açık ama veritabanına (MySQL) bağlanamıyor.'
  };
  function localCaption() {
    const retry = '<button type="button" class="link-btn" data-action="find-local">Yeniden dene</button>';
    if (localOn()) return `<span>Yanıtlar bu bilgisayardaki sunucudan gelir (${escape(local.url)}). Ücret seçtiğin modelin fiyatıyla hesaplanır. <button type="button" class="link-btn" data-action="disconnect-local">Bağlantıyı kaldır</button></span>`;
    if (local.ready) return `<span>Bu bilgisayarda UKUŞ sunucusu bulundu. <button type="button" class="link-btn" data-action="connect-local">Yerel sunucuya bağlan</button></span>`;
    if (local.status === 'probing') return `<span data-local-status="probing">Bu bilgisayardaki UKUŞ sunucusu aranıyor… Tarayıcı yerel ağ erişimi için izin isterse <strong>İzin ver</strong>'e bas.</span>`;
    if (LOCAL_ERRORS[local.status]) return `<span class="local-error" role="alert" data-local-status="${local.status}">${escape(LOCAL_ERRORS[local.status].replace('{url}', local.url))} Demo yanıtlar gösteriliyor. ${retry}</span>`;
    return '<span>Yanıtlar yerel olarak simüle edilir. Gerçek API çağrısı yapılmaz.</span>';
  }
  /* OpenAI uyumlu akış: data: {...} satırları, data: [DONE] ile biter. */
  async function streamLocal(pending, s) {
    const { assistant, log, start } = pending;
    assistant.local = true;
    const controller = pending.controller = new AbortController();
    const history = s.messages.filter(x => x !== assistant && x.content && !x.failed).map(x => ({ role:x.role, content:x.content }));
    const paint = () => {
      if (state.page === 'playground' && state.tab === 'chat' && state.currentSession === s.id) {
        const list = $('.conversation');
        if (list) { list.innerHTML = s.messages.map(messageView).join(''); scrollChat(); }
      }
    };
    try {
      const response = await fetch(local.url + '/v1/chat/completions', {
        method:'POST', signal:controller.signal,
        headers:{ 'Content-Type':'application/json', Authorization:`Bearer ${local.key}` },
        body:JSON.stringify({ model:model(pending.modelId).name, messages:history, stream:true, stream_options:{ include_usage:true },
          max_tokens:state.maxTokens, temperature:state.temperature })
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw Object.assign(new Error(data.error?.message || 'Yerel sunucu isteği reddetti.'), { status:response.status, code:data.error?.code });
      }
      const reader = response.body.getReader(), decoder = new TextDecoder();
      let buffer = '', usage = null, extra = null, failure = null;
      for (;;) {
        const { value, done } = await reader.read();
        buffer += decoder.decode(value || new Uint8Array(), { stream:!done });
        let at;
        while ((at = buffer.indexOf('\n\n')) >= 0) {
          const line = buffer.slice(0, at).trim(); buffer = buffer.slice(at + 2);
          if (!line.startsWith('data:')) continue;
          const data = line.slice(5).trim();
          if (data === '[DONE]') continue;
          const chunk = JSON.parse(data);
          if (chunk.error) { failure = chunk.error; continue; }
          const delta = chunk.choices?.[0]?.delta;
          if (delta?.content) { assistant.content += delta.content; paint(); }
          if (chunk.ukus) extra = chunk.ukus;
          if (chunk.usage) usage = chunk.usage;
        }
        if (done) break;
      }
      if (failure) throw Object.assign(new Error(failure.message), { code:failure.code });
      releaseInstance(pending);
      Object.assign(log, { id:extra?.request_id ? `req_${extra.request_id}` : log.id, input:usage?.prompt_tokens || 0, output:usage?.completion_tokens || 0,
        cache:usage?.prompt_tokens_details?.cached_tokens || 0, realCost:extra?.cost ?? null, served:extra?.served_model,
        duration:Date.now() - start, finishedAt:new Date().toISOString(), status:'success' });
      assistant.served = extra?.served_model;
      assistant.stats = log;
    } catch (error) {
      if (error.name === 'AbortError') return;          // stop() kaydı kapattı
      releaseInstance(pending);
      Object.assign(log, { status:'error', output:0, duration:Date.now() - start, finishedAt:new Date().toISOString() });
      assistant.failed = true;
      if (error instanceof TypeError) { local.ready = false; local.status = 'unreachable'; assistant.content += '\n\n[Yerel sunucuya ulaşılamadı. Sunucu kapandıysa demo yanıtlara dönüldü.]'; }
      else {
        assistant.content += `\n\n[${error.message}${error.code === 'model_not_found' ? ' Bu model yerel sunucunun kataloğunda yok; başka bir model seç.' : ''}]`;
        if (error.status === 401) { local.key = null; store?.removeItem(LOCAL_KEY); }
      }
    }
    render();
  }

  // ---- Workspace (playground) -----------------------------------------------
  function playground() {
    if (local.status === 'idle') startProbe();
    const tabs=[['chat','terminal','Oturum'],['code','code','API örneği'],['trace','activity','Kayıtlar']];
    return [
      '<section class="center"><div class="tabbar" role="tablist" aria-label="Çalışma alanı sekmeleri">',
      tabs.map(([id,ico,label])=>`<button class="tab ${state.tab===id?'active':''}" role="tab" aria-selected="${state.tab===id}" tabindex="${state.tab===id?0:-1}" data-tab="${id}">${icon(ico)}${label}${id==='trace'?`<span class="tab-count">${session()?.requests?.length || 0}</span>`:''}</button>`).join(''),
      `<button class="icon-btn" data-action="new-chat" aria-label="Yeni sohbet" style="margin-left:auto;align-self:center">${icon('plus')}</button></div>`,
      state.tab==='chat'?chatView():state.tab==='code'?codeView():traceView(),
      '</section>',context()
    ].join('');
  }
  function suggestionsView() {
    return `<div class="suggestions">${[
      ['code','Kod yaz','Bir fikri çalışan koda dönüştür','Bir inference servisi için basit bir Python istemcisi örneği göster.'],
      ['spark','Model karşılaştır','İşine en uygun modeli bul','Kodlama için modelleri nasıl karşılaştırabilirim?'],
      ['book','Metin analiz et','Özetle, düzenle, anlam çıkar','Bir metin analizi uygulaması için nasıl bir akış kurmalıyım?'],
      ['plug','MCP araçlarını keşfet','MCP ile çalışma alanını genişlet','MCP bağlantıları nasıl çalışır?']
    ].map(([ico,heading,desc,prompt])=>`<button class="suggestion" data-prompt="${escape(prompt)}">${icon(ico)}<span><strong>${heading}</strong><small>${desc}</small></span><span class="suggestion-enter" aria-hidden="true">↵</span></button>`).join('')}</div>`;
  }
  function keySelect() {
    const keys = U.activeKeys(state.project);
    return keys.length
      ? `<select id="composer-key" class="composer-key" aria-label="İstekte kullanılacak API anahtarı">${keys.map(k=>`<option value="${k.id}" ${k===U.currentKey()?'selected':''}>${escape(k.name)}</option>`).join('')}</select>`
      : `<button type="button" class="tag composer-key-missing" data-page="keys">Etkin anahtar yok</button>`;
  }
  function chatView() {
    const s = session();
    const hasMessages = Boolean(s?.messages.length);
    const connections = state.connections.filter(c => c.project === state.project && c.enabled).length;
    return `<div class="playground">${hasMessages
      ? `<div class="conversation" aria-label="Sohbet mesajları" aria-live="polite">${s.messages.map(messageView).join('')}</div>`
      : `<div class="empty-state"><h1>Bir fikirle başla.</h1><p>Yazmak, araştırmak ya da birlikte kod geliştirmek için bir model seç.</p><div class="start-context"><span><span class="dot"></span> Çalışmaya hazır</span><span>${model().context} bağlam</span><button type="button" data-page="mcp">${connections} MCP bağlantısı</button></div></div>`}
      <div class="composer-wrap"><form class="composer" id="chat-form" data-form="chat">
        <label class="skip-link" for="prompt">Mesajınız</label>
        <textarea id="prompt" name="prompt" placeholder="Bir soru sor veya fikrini anlat…" ${sessionPending()?'disabled':''} required aria-label="Modele mesaj gönder">${escape(state.draft)}</textarea>
        <div class="composer-toolbar"><div class="row gap-sm"><button class="composer-model" type="button" data-action="select-model">${providerMark(model())}${escape(model().name)}${icon('down')}</button>${keySelect()}${localOn()?'<span class="tag mono" style="font-size:8px" data-local-tag>YEREL MODEL</span>':'<span class="tag mono" style="font-size:8px;color:var(--dim)">DEMO</span>'}${capacityChip()}</div>
          <div class="row gap-sm"><button class="icon-btn" type="button" data-page="mcp" title="MCP bağlantıları" aria-label="MCP bağlantılarını yönet">${icon('plug')}</button>${sessionPending()
            ? `<button type="button" class="send-btn" data-action="stop" aria-label="Yanıtı durdur">${icon('stop')}</button>`
            : `<button type="submit" class="send-btn" aria-label="Mesajı gönder">${icon('arrow')}</button>`}</div>
        </div>
      </form><div class="composer-caption" data-local-caption>${localCaption()}<span><kbd>Enter</kbd> gönder <span style="margin:0 5px">·</span> <kbd>Shift + Enter</kbd> yeni satır</span></div></div>
      ${hasMessages ? '' : suggestionsView()}
    </div>`;
  }
  function messageView(m){
    const assistant = m.role==='assistant';
    return [
      `<article class="message"><div class="message-avatar ${assistant?'assistant':''}">${assistant?icon('terminal'):'DK'}</div>`,
      `<div><div class="message-author">${assistant?escape(model(m.model).name):'Sen'}<small>${assistant?(m.local?`YEREL MODEL${m.served?' · '+escape(m.served):''}`:'YEREL DEMO YANITI'):' '}</small></div>`,
      `<div class="message-content">${escape(m.content)}${m.streaming?'<span class="stream-cursor"></span>':''}</div>`,
      m.stats?`<div class="message-footer"><span>${num(m.stats.input)} giriş</span><span>${num(m.stats.output)} çıkış</span><span>${m.stats.duration} ms</span><span>${money(cost(m.stats),5)}</span><button class="icon-btn" style="width:18px;height:18px" data-copy-message="${m.id}" aria-label="Yanıtı kopyala">${icon('copy')}</button></div>`:'',
      '</div></article>'
    ].join('');
  }
  function context(){
    const m=model(), reqs=session()?.requests||[], input=reqs.reduce((s,l)=>s+l.input,0), output=reqs.reduce((s,l)=>s+l.output,0);
    const conns=state.connections.filter(c=>c.project===state.project&&c.enabled);
    return [
      `<aside class="context" aria-label="Model ve oturum bilgileri"><div class="row between"><h2 class="context-title" style="margin:0">Model ve bağlam</h2>${icon('panel','muted')}</div>`,
      `<div class="context-model">${providerMark(m)}<div><strong>${escape(m.name)}</strong><small>${providerFor(m).name} <span class="muted">/</span> ${m.context} bağlam</small></div><span class="dot" style="margin-left:auto" title="Demo model"></span></div>`,
      `<button class="model-switch" data-action="select-model">Modeli değiştir ${icon('down')}</button>`,
      `<dl class="detail-list"><div class="detail-row"><dt>Bağlam penceresi</dt><dd>${m.context} token</dd></div><div class="detail-row"><dt>Örnek gecikme</dt><dd>${m.latency}</dd></div></dl>`,
      `<div class="context-prices"><div class="eyebrow">Örnek fiyatlar / 1M token</div>${[['Giriş',priceAt(m.id).input],['Çıkış',priceAt(m.id).output],['Cache hit',priceAt(m.id).cache]].map(([l,v])=>`<div class="detail-row"><dt>${l}</dt><dd>${money(v,3)}</dd></div>`).join('')}</div>`,
      `<button class="context-link" data-page="models">Tüm modelleri karşılaştır ${icon('external')}</button>`,
      `\n      <section class="context-section"><div class="row between"><h2 class="context-title" style="margin:0">Bağlı araçlar</h2><button class="icon-btn" data-page="mcp" aria-label="MCP bağlantılarını aç" style="width:20px;height:20px">${icon('plus')}</button></div>`,
      conns.length?conns.map(c=>`<div class="connection-line"><span class="dot"></span>${icon(c.icon)}${escape(c.name)}<small>${c.tools} araç</small></div>`).join(''):'<p class="muted small" style="margin-top:15px">Bu projede etkin bağlantı yok.</p>',
      '<span class="muted" style="font-size:9px">Bağlantı durumları simülasyondur.</span></section>',
      `\n      <section class="context-section"><h2 class="context-title">Oturum kullanımı</h2><div class="mini-usage"><div><strong>${num(input+output)}</strong><small>toplam token</small></div><div><strong>${money(reqs.reduce((s,r)=>s+cost(r),0),4)}</strong><small>tahmini maliyet</small></div></div>`,
      `<dl class="detail-list"><div class="detail-row"><dt>İstek sayısı</dt><dd>${reqs.length}</dd></div><div class="detail-row"><dt>Cache hit token</dt><dd>${num(reqs.reduce((s,r)=>s+r.cache,0))}</dd></div></dl></section>`,
      `\n      <div class="context-note">${icon('bolt')} Bir proje, birden fazla model.<br>Modelini oturum içinde değiştirebilir, aynı bağlamla devam edebilirsin.</div></aside>`
    ].join('');
  }
  function codeView(){
    return [
      `<div class="tab-content"><div class="row between" style="margin-bottom:20px"><h2 style="margin:0">Uygulamana entegre et</h2><button class="btn" data-action="copy-code">${icon('copy')} Kopyala</button></div>`,
      notice('Bu sunucunun OpenAI uyumlu uç noktası. Beta: istek seçtiğin modelin fiyatıyla ücretlenir, yanıtı yerel model üretir. Demo modunda anahtarlar örnektir.'),
      `<pre class="code-block" id="api-code">${escape(apiCode())}</pre>`,
      '<p class="muted small">API anahtarını sunucu ortam değişkenlerinde tut. Tarayıcı koduna gerçek bir anahtar ekleme.</p>',
      `<button class="btn" data-page="keys">${icon('key')} Demo API anahtarlarını yönet</button></div>`
    ].join('');
  }
  function apiCode(){
    return `# UKUŞ AI — OpenAI uyumlu uç nokta (${location.origin}/v1)
from openai import OpenAI
import os

client = OpenAI(
    api_key=os.environ["UKUS_API_KEY"],
    base_url="${location.origin}/v1"
)

response = client.chat.completions.create(
    model="${model().name}",
    messages=[
        {"role": "user", "content": "Merhaba, UKUŞ!"}
    ],
    temperature=${state.temperature},
    max_tokens=${state.maxTokens}
)

print(response.choices[0].message.content)`;
  }
  function traceView(){
    const reqs=session()?.requests||[];
    return `<div class="tab-content"><h2>Oturumun istek geçmişi</h2><p class="muted small">Bu oturumda tamamlanan simüle inference istekleri.</p><div class="panel">${logsTable(reqs)}</div></div>`;
  }
  function chooseModel(){
    openModal('Modelini seç',[
      '<p>Model değiştirirken oturum bağlamın korunur. Fiyatlar örnektir.</p>',
      D.models.filter(isActiveModel).map(m=>`<button class="modal-model ${m.id===state.model?'selected':''}" data-select-model="${m.id}">${providerMark(m)}<div class="grow"><strong>${escape(m.name)}</strong><small>${providerFor(m).name} · ${m.context} bağlam · ${providerFor(m).maxInstances} instance</small></div><small>${money(priceAt(m.id).input,3)} giriş / 1M</small>${m.id===state.model?icon('check'):''}</button>`).join(''),
      `<div class="divider"></div><div class="settings-row"><label for="temperature">Temperature</label><div class="row"><input id="temperature" type="range" min="0" max="2" step="0.1" value="${state.temperature}"><output for="temperature">${state.temperature}</output></div></div>`,
      `<div class="settings-row"><label for="max-tokens">Maksimum çıkış token</label><select id="max-tokens" style="width:110px">${[512,1024,2048,4096].map(t=>`<option ${state.maxTokens===t?'selected':''}>${t}</option>`).join('')}</select></div>`
    ].join(''));
  }
  function scrollChat(){const c=$('.conversation');if(c)c.scrollTop=c.scrollHeight;}
  function openPlayground(){state.tab='chat';navigate('playground');}
  function newChat(){state.currentSession=null;state.draft='';openPlayground();setTimeout(()=>$('#prompt')?.focus(),0);}
  function demoAnswer(prompt){const q=prompt.toLocaleLowerCase('tr');
    if(q.includes('mcp'))return 'MCP, modellerin araçlara ve ek bağlama standart bir arayüzle erişmesini sağlar.\n\n1. Sol menüden MCP bağlantıları ekranını aç.\n2. Projeni seç ve bir bağlantı adı ile sunucu URL’si ekle.\n3. Bağlantıyı etkinleştir; çalışma alanının sağ panelinde görünecektir.\n\nBu demo bağlantıyı yalnızca arayüzde tanımlar. Gerçek bir MCP sunucusuna istek gönderilmez.';
    if(q.includes('karşılaştır')||q.includes('model'))return 'Model seçimini üç ölçüte göre değerlendirebilirsin:\n\n• Kalite: Kendi görevlerini temsil eden aynı istemleri her modelde dene.\n• Gecikme: İlk token süresini ve toplam yanıt süresini ölç.\n• Maliyet: Giriş, çıkış ve cache hit token fiyatlarını birlikte hesapla.\n\nModeller ekranında en fazla üç modeli seçerek bağlam ve örnek fiyatlarını yan yana görebilirsin. Ardından “Dene” ile bu çalışma alanında model değiştirebilirsin.\n\nBu metin hazır bir demo yanıtıdır; model tarafından üretilmemiştir.';
    if(q.includes('python')||q.includes('kod'))return 'Bir inference istemcisi için istek akışını basit tutabilirsin:\n\n  import os\n  from openai import OpenAI\n\n  client = OpenAI(\n      api_key=os.environ["UKUS_API_KEY"],\n      base_url="<sunucu-adresi>/v1"\n  )\n\n  # model: katalogdaki model adı, ör. "Claude Sonnet".\n\n“API örneği” sekmesinde seçtiğin model için daha ayrıntılı bir istek şablonu var. Anahtarları sunucu ortam değişkenlerinde saklayabilir, istekleri proje bazında takip edebilirsin.\n\nBu hazır örnek yanıt yerel olarak gösteriliyor; kod çalıştırılmadı.';
    if(q.includes('metin')||q.includes('analiz'))return 'Metin analizi için şöyle bir akış tasarlayabilirsin:\n\n1. Amaç belirle: özetleme, sınıflandırma veya bilgi çıkarma.\n2. Sisteme çıktı biçimini ve beklentilerini açıkça ver.\n3. Uzun metinleri modelin bağlam sınırına göre parçalara ayır.\n4. Aynı bağlam tekrar kullanılıyorsa cache hit maliyetini izle.\n5. İstek kayıtlarından token sayısını, süreyi ve maliyeti karşılaştır.\n\nBu prototip metnin içeriğini analiz etmez. Görüntülediğin yanıt, arayüz akışını göstermek için hazırlanmış bir demo örneğidir.';
    return 'Mesajını aldım. Bu çalışma alanı, UKUŞ AI inference deneyimini gösteren yerel bir prototip.\n\nBurada bir model seçebilir, proje değiştirebilir ve demo sohbet akışını deneyebilirsin. Token ve maliyet göstergeleri her tamamlanan örnek istekte güncellenir. İstek detayları “İstek kayıtları” ekranına eklenir.\n\nBu yanıt önceden hazırlanmış bir demo metnidir. Mesajın bir AI sağlayıcısına gönderilmedi.';
  }
  function sendMessage(value) {
    const prompt = value.trim();
    if (!prompt || sessionPending()) return;
    const m = {...model()}, p = providerFor(m), key = U.currentKey();
    if (!isActiveModel(m)) {
      toast(`${m.name} sağlayıcı tarafından yayından kaldırıldı. Başka bir model seç.`);
      return;
    }
    if (!key) {
      toast(`${U.project().name} projesinde etkin API anahtarı yok. Önce API anahtarları ekranından bir anahtar oluştur.`);
      return;
    }
    if (activeInstances(p.id) >= p.maxInstances) {
      toast(`${p.name} kapasitesi dolu (${p.maxInstances}/${p.maxInstances} instance). Bir isteğin bitmesini bekle veya başka sağlayıcı seç.`);
      return;
    }
    let s = session();
    if (!s) {
      s = {id:uid(),project:state.project,name:prompt.slice(0,33),messages:[],requests:[]};
      state.sessions.unshift(s);
      state.currentSession = s.id;
    }
    const assistant = {id:uid(),role:'assistant',model:m.id,content:'',streaming:true};
    const full = demoAnswer(prompt), start = Date.now(), maxTokens = state.maxTokens;
    // The request is logged as running as soon as it occupies an instance.
    const log = {id:'req_'+uid().replaceAll('-','').slice(0,8),project:s.project,key:key.id,model:m.id,providerId:p.id,maxInstancesAtRequest:p.maxInstances,
      createdAt:new Date(start).toISOString(),input:Math.ceil(prompt.length/3.5),output:0,cache:0,duration:null,status:'running',
      priceId:priceAt(m.id,new Date(start).toISOString()).id};
    const pending = {sessionId:s.id,providerId:p.id,modelId:m.id,assistant,log,start,timer:null};
    let pos = 0;
    state.pending.set(s.id,pending);
    s.requests.push(log);
    state.logs.unshift(log);
    state.draft = '';
    s.messages.push({id:uid(),role:'user',content:prompt},assistant);
    render();
    if (localOn()) { streamLocal(pending, s); return; }
    pending.timer = setInterval(() => {
      try {
        pos = Math.min(pos+18,full.length);
        assistant.content = full.slice(0,pos);
        if (pos >= full.length) {
          const finishedAt = new Date().toISOString();
          releaseInstance(pending);
          Object.assign(log,{output:Math.min(maxTokens,Math.ceil(full.length/3.5)),duration:Date.now()-start,finishedAt,status:'success'});
          assistant.stats = log;
          render();
        } else if (state.page==='playground' && state.tab==='chat' && state.currentSession===s.id) {
          const list = $('.conversation');
          if (list) { list.innerHTML=s.messages.map(messageView).join(''); scrollChat(); }
        }
      } catch {
        releaseInstance(pending);
        Object.assign(log,{status:'error',output:0,duration:Date.now()-start});
        assistant.content += '\n\n[Demo yanıt tamamlanamadı. Instance serbest bırakıldı; istek “Hata” olarak kaydedildi ve ücretlendirilmedi.]';
        render();
        toast('Demo isteği tamamlanamadı. Yeniden deneyebilirsin.');
      }
    },35);
  }
  function stop() {
    const pending = sessionPending();
    if (!pending) return;
    pending.controller?.abort();                  // yerel sunucu: istek kesilir, kayıt "iptal" olur
    releaseInstance(pending);
    Object.assign(pending.log,{status:'cancelled',duration:Date.now()-pending.start,finishedAt:new Date().toISOString()});
    pending.assistant.content += pending.controller
      ? '\n\n[Yanıt durduruldu. Sunucu isteği “İptal edildi” olarak kaydetti; ücretlendirilmedi.]'
      : '\n\n[Demo yanıt durduruldu. İstek “İptal edildi” olarak kaydedildi ve ücretlendirilmedi.]';
    render();
  }

  // ---- Request logs ---------------------------------------------------------
  function logRow(l){
    return [
      `<tr><td><button class="table-action mono" data-log="${l.id}">${escape(l.id)}</button><div class="muted mono" style="font-size:9px;margin-top:6px">${fmtDate(l.createdAt)} ${fmtTime(l.createdAt)}</div></td>`,
      `<td><div class="row gap-sm">${providerMark(model(l.model))}${escape(model(l.model).name)}</div><small class="muted" style="display:block;margin-top:5px">${escape(U.project(l.project)?.name||'Proje')} · ${escape(U.keyById(l.key)?.name||'Anahtar yok')}</small></td>`,
      `<td class="mono">${num(l.input)} <span class="muted">/</span> ${num(l.output)}</td><td class="mono">${num(l.cache)}</td>`,
      `<td class="mono">${l.duration==null?'—':l.duration+' ms'}</td><td class="mono">${l.status==='running'?'—':money(cost(l),5)}</td><td>${statusView(l)}</td></tr>`
    ].join('');
  }
  function logsTable(items){
    return [
      '<div class="table-wrap"><table><thead><tr><th>İstek / tarih</th><th>Model</th><th>Giriş / çıkış</th><th>Cache hit</th><th>Süre</th><th>Maliyet</th><th>Durum</th></tr></thead>',
      `<tbody>${items.length?items.map(logRow).join(''):emptyRow(7)}</tbody></table></div>`
    ].join('');
  }
  function filteredLogs(){
    const f=state.filters,q=f.logSearch.toLocaleLowerCase('tr');
    return customerLogs().filter(l=>(f.logStatus==='all'||l.status===f.logStatus)
      &&(f.logProject==='all'||l.project===f.logProject)
      &&(f.logModel==='all'||l.model===f.logModel)
      &&(f.logMonth==='all'||monthKey(l.createdAt)===f.logMonth)
      &&`${l.id} ${model(l.model).name} ${U.project(l.project)?.name||''} ${U.keyById(l.key)?.name||''}`.toLocaleLowerCase('tr').includes(q));
  }
  function logs(){
    const f=state.filters;
    return [
      pageHeader('GÖZLEMLE / İSTEK KAYITLARI','Inference kayıtları','Model, token, cache hit, süre ve maliyet detayları.',`<button class="btn" data-action="export-logs">${icon('download')} CSV indir</button>`),
      notice('İlk kayıtlar örnek veridir. Playground’daki demo istekler başladığı anda “Çalışıyor” olarak eklenir; yalnızca başarılı istekler ücretlendirilir.'),
      `<div class="filter-bar"><div class="search">${icon('search')}<input id="log-search" type="text" aria-label="İstek kaydı ara" placeholder="İstek ID veya model ara…" value="${escape(f.logSearch)}"></div>`,
      `<select id="log-project" aria-label="Proje filtresi"><option value="all">Tüm projeler</option>${U.projectOptions(f.logProject)}</select>`,
      `<select id="log-model" aria-label="Model filtresi"><option value="all">Tüm modeller</option>${D.models.map(m=>`<option value="${m.id}" ${f.logModel===m.id?'selected':''}>${escape(m.name)}</option>`).join('')}</select>`,
      `<select id="log-month" aria-label="Dönem filtresi"><option value="all">Tüm dönemler</option>${logMonths().map(k=>`<option value="${k}" ${f.logMonth===k?'selected':''}>${monthLabel(k)}</option>`).join('')}</select>`,
      `<select id="log-status" aria-label="Durum filtresi"><option value="all">Tüm durumlar</option>${Object.entries(STATUS).map(([k,[label]])=>`<option value="${k}" ${f.logStatus===k?'selected':''}>${label}</option>`).join('')}</select></div>`,
      `<section class="panel" id="log-results">${logsResult()}</section>`
    ].join('');
  }
  function logsResult(){
    const list=filteredLogs(),pages=Math.max(1,Math.ceil(list.length/LOG_PAGE_SIZE)),page=Math.min(state.filters.logPage,pages-1),from=page*LOG_PAGE_SIZE;
    state.filters.logPage=page;
    return [
      logsTable(list.slice(from,from+LOG_PAGE_SIZE)),
      `<div class="table-footer" data-log-total="${list.length}"><span>${list.length?`${from+1}–${Math.min(from+LOG_PAGE_SIZE,list.length)} / `:''}${num(list.length)} kayıt</span>`,
      `<div class="row gap-sm"><button class="btn" data-log-page="prev" ${page===0?'disabled':''}>Önceki</button><span class="mono">${page+1} / ${pages}</span><button class="btn" data-log-page="next" ${page>=pages-1?'disabled':''}>Sonraki</button></div></div>`
    ].join('');
  }
  function refreshLogs(){$('#log-results').innerHTML=logsResult();}
  function logDetail(id){
    const l=state.logs.find(l=>l.id===id);if(!l)return;
    const m=model(l.model),price=priceById(l.priceId),key=U.keyById(l.key);
    const rows=[
      ['Proje',escape(U.project(l.project).name)],
      ['API anahtarı',l.key?`${escape(key.name)} <span class="muted mono">${escape(key.masked)}</span>`:'—'],
      ['Model',escape(m.name)],['Sağlayıcı',providerFor(m).name],
      ...(l.maxInstancesAtRequest?[['İstekte eşzamanlı limit',num(l.maxInstancesAtRequest)]]:[]),
      ['Durum',STATUS[l.status][0]],
      ['Başlangıç',`${fmtDate(l.createdAt)} ${fmtTime(l.createdAt)}`],
      ['Bitiş',l.finishedAt?`${fmtDate(l.finishedAt)} ${fmtTime(l.finishedAt)}`:l.status==='running'?'Devam ediyor':'—'],
      ['Giriş token',num(l.input)],['Çıkış token',num(l.output)],['Cache hit token',num(l.cache)],
      ['İşlem süresi',l.duration==null?'—':l.duration+' ms'],
      ['Fiyat dönemi',`${fmtDate(price.validFrom)}’den itibaren <span class="muted mono">${escape(price.id)}</span>`],
      ['Fatura',l.invoice?`<span class="mono">${escape(l.invoice)}</span>`:l.status==='success'?'Henüz faturalanmadı':'Ücretlendirilmez'],
      ['Toplam maliyet',money(cost(l),6)]
    ];
    const statusNote = {
      error:'Örnek hata: sağlayıcı yanıtı zaman aşımına uğradı. Hatalı istekler ücretlendirilmez; maliyet 0.',
      cancelled:'İstek kullanıcı tarafından iptal edildi. İptal edilen istekler ücretlendirilmez; maliyet 0.',
      running:'İstek devam ediyor. Maliyet istek tamamlandığında hesaplanır.'
    }[l.status];
    openModal('Inference isteği',[
      `<p class="mono">${escape(l.id)} · ${fmtDate(l.createdAt)} ${fmtTime(l.createdAt)}</p>`,
      `<dl class="detail-list">${rows.map(([k,v])=>`<div class="detail-row"><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`,
      '<div class="divider"></div><p class="muted small">Giriş token toplamına cache token dahildir. Cache hit token’ları ayrı fiyatlandırılır.</p>',
      `<pre class="code-block">(${l.input} − ${l.cache}) × ${price.input} / 1M\n+ ${l.output} × ${price.output} / 1M\n+ ${l.cache} × ${price.cache} / 1M\n= ${money(cost(l),6)}</pre>`,
      statusNote?notice(statusNote):''
    ].join(''));
  }
  function exportLogs(){
    const rows=[
      ['request_id','project','api_key','model','created_at_utc','input_tokens','output_tokens','cache_hit_tokens','duration_ms','cost_usd','status','invoice_id'],
      ...filteredLogs().map(l=>[l.id,U.project(l.project).name,U.keyById(l.key)?.name||'',model(l.model).name,l.createdAt,l.input,l.output,l.cache,l.duration??'',cost(l).toFixed(6),l.status,l.invoice||''])
    ];
    const csv='﻿'+rows.map(r=>r.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n');
    const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download='ukus-demo-inference-kayitlari.csv';a.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    toast('Filtrelenen demo kayıtları CSV olarak indirildi.');
  }

  U.provide({ cost, usage, customerLogs, logMonths, logsTable, activeInstances, capacityChip, openPlayground });

  U.register({
    state:{
      tab:'chat', draft:'', sessions:[], currentSession:null, pending:new Map(), temperature:0.7, maxTokens:2048,
      logs:D.logs.map(x=>({...x,providerId:D.models.find(m=>m.id===x.model).providerId}))
    },
    filters:{ logSearch:'', logStatus:'all', logProject:'all', logModel:'all', logMonth:'all', logPage:0 },
    pages:[
      {id:'playground', section:'inference', order:10, icon:'terminal', label:'Çalışma alanı', render:playground, workbench:true},
      {id:'logs', section:'inference', order:40, icon:'activity', label:'İstek kayıtları', render:logs}
    ],
    sidebar:[{order:20, render:()=>{
      const sessions=state.sessions.filter(s=>s.project===state.project);
      return `<section class="side-section"><div class="section-label">Oturumlar <button class="icon-btn" data-action="new-chat" aria-label="Yeni oturum">${icon('plus')}</button></div>${sessions.length?sessions.slice(0,4).map(s=>`<button class="session-item" data-session="${s.id}">${icon('chat')}<span>${escape(s.name)}</span></button>`).join(''):`<button class="session-item" data-action="new-chat">${icon('plus')}İlk oturumunu başlat</button>`}</section>`;
    }}],
    actions:{
      'select-model':chooseModel, 'new-chat':newChat, 'stop':stop, 'connect-local':connectLocal, 'disconnect-local':disconnectLocal, 'find-local':findLocal,
      'copy-code':()=>copy(apiCode()), 'export-logs':exportLogs
    },
    click:{
      tab:id=>{state.tab=id;render();},
      session:id=>{const s=state.sessions.find(s=>s.id===id);state.project=s.project;state.currentSession=s.id;openPlayground();},
      prompt:text=>{state.draft=text;$('#prompt').value=text;$('#prompt').focus();},
      selectModel:id=>{state.model=id;closeModal();render();toast(`${model().name} seçildi.`);},
      useModel:id=>{state.model=id;openPlayground();$('#prompt').focus();},
      log:logDetail,
      logPage:dir=>{state.filters.logPage+=dir==='next'?1:-1;refreshLogs();},
      copyMessage:id=>{const m=session()?.messages.find(m=>m.id===id);if(m)copy(m.content);}
    },
    forms:{ chat:()=>sendMessage($('#prompt').value) },
    input:{
      '#prompt':el=>{state.draft=el.value;},
      '#log-search':el=>{state.filters.logSearch=el.value;state.filters.logPage=0;refreshLogs();},
      '#temperature':el=>{state.temperature=Number(el.value);el.nextElementSibling.value=el.value;}
    },
    change:{
      '#log-project, #log-status, #log-model, #log-month':el=>{
        state.filters[{'log-project':'logProject','log-status':'logStatus','log-model':'logModel','log-month':'logMonth'}[el.id]]=el.value;
        state.filters.logPage=0;refreshLogs();
      },
      '#max-tokens':el=>{state.maxTokens=Number(el.value);},
      '#composer-key':el=>{state.selectedKey[state.project]=el.value;toast(`İstekler ${U.keyById(el.value).name} anahtarıyla gönderilecek.`);}
    },
    keydown:e=>{
      if(e.target instanceof Element&&e.target.matches('[role="tab"]')&&['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
        e.preventDefault();const tabs=['chat','code','trace'];let index=tabs.indexOf(state.tab);
        index=e.key==='Home'?0:e.key==='End'?2:(index+(e.key==='ArrowRight'?1:2))%3;
        state.tab=tabs[index];render();$(`[data-tab="${state.tab}"]`).focus();return;
      }
      if((e.ctrlKey||e.metaKey)&&e.shiftKey&&e.key.toLowerCase()==='o'){e.preventDefault();closeModal();newChat();}
      if(e.target.id==='prompt'&&e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();sendMessage(e.target.value);}
    },
    on:{
      render:()=>{ if(state.page==='playground' && state.tab==='chat') scrollChat(); },
      project:()=>{ state.currentSession=null; },
      account:()=>{ state.currentSession=null; Object.assign(state.filters,{logProject:'all',logMonth:'all',logPage:0}); }
    }
  });
})();
