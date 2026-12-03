/* Inference istekleri: çalışma alanı, istek yaşam döngüsü ve kayıtlar — sahibi: Ural Şenyılmaz.
   Tablo: InferenceRequest. Ekranlar: Çalışma alanı, İstek kayıtları.

   Çalışma alanı mesajı POST /api/inference'a gönderir ve yanıtı text/event-stream olarak okur:
     event: start  {requestId, servedModel}   event: delta {text}
     event: done   {requestId, inputTokens, outputTokens, cacheHitTokens, cost}   event: error {message}
   Durdurma isteği keser; sunucu kaydı "İptal edildi" olarak kapatır ve ücretlendirmez. İçerik varsayılan olarak bu sekmede kalır.
   Hesap açıkça kaydı açarsa başarılı yeni mesaj çiftleri şifrelenerek saklanır. */
(() => {
  'use strict';
  const U = window.UKUS;
  const { D, state, $, escape, money, num, uid, compact, icon, fmtDate, fmtTime, monthKey, monthLabel,
    notice, emptyRow, pageHeader, openModal, closeModal, toast, render, navigate, copy } = U;
  const { model, providerFor, providerMark, priceAt, priceById, isActiveModel, contextWindow } = U;
  // Bağlam penceresi (#52): konuşmanın kullandığı token, son başarılı yanıtın gerçek giriş + çıkış sayısıdır (o ana kadarki
  // bütün konuşma modele gönderildi). Yeni mesaj için ~4 karakter = 1 token tahmini eklenir.
  const usedContext = s => { const last = [...(s?.requests || [])].reverse().find(l => l.status === 'success'); return last ? last.input + last.output : 0; };
  const estimate = text => Math.ceil((text || '').length / 4);
  function contextMeter(m, s) {
    const limit = contextWindow(m);
    if (!limit) return '';
    const used = usedContext(s), ratio = Math.min(1, used / limit), level = ratio >= 1 ? 'full' : ratio >= 0.8 ? 'warn' : 'ok';
    const note = level === 'full' ? 'Konuşma bağlam penceresini doldurdu; yeni bir oturum başlat.' : level === 'warn' ? 'Bağlam penceresinin en az yüzde 80’i doldu; yakında yeni oturum gerekecek.' : 'Her istekte konuşmanın tamamı modele gönderilir.';
    return `<section class="context-section" data-context-meter="${level}"><h2 class="context-title">Bağlam penceresi</h2><div class="meter-head"><strong>${compact(used)} / ${compact(limit)}</strong><small>token</small></div><div class="meter meter-${level}" role="meter" aria-valuemin="0" aria-valuemax="${limit}" aria-valuenow="${Math.min(used, limit)}" aria-label="Bağlam penceresi kullanımı"><span style="width:${(ratio * 100).toFixed(1)}%"></span></div><p class="muted small" style="margin:10px 0 0">${note}</p></section>`;
  }

  // Yalnızca başarılı istekler ücretlenir; tutar veritabanının hesapladığı maliyettir (realCost).
  const cost = log => (log.status === 'success' ? Number(log.realCost || 0) : 0);
  const usage = logs => logs.reduce((u, l) => { u.requests++; u.input += l.input; u.output += l.output; u.cache += l.cache; u.cost += cost(l); if (l.status === 'error') u.errors++; if (l.status === 'cancelled') u.cancelled++; return u; }, { requests: 0, input: 0, output: 0, cache: 0, cost: 0, errors: 0, cancelled: 0 });
  const STATUS = { running: ['Çalışıyor', 'warn'], success: ['Başarılı', ''], error: ['Hata', 'error'], cancelled: ['İptal edildi', 'muted'] };
  const statusView = l => `<span class="status ${STATUS[l.status][1]}"><span class="dot"></span>${STATUS[l.status][0]}</span>`;
  const customerLogs = () => state.logs;   // yalnızca bu sekmede akan istekler; sunucu kayıtları sayfa sayfa gelir (#66)
  // Kullanım özeti (/api/requests/summary): dönem × anahtar × model satırları. filter alanları 'all' ya da kimliktir.
  const usageRows = ({ month = 'all', project = 'all', model: modelId = 'all', key = 'all' } = {}) => (state.usage || []).filter(r =>
    (month === 'all' || r.period === month) && (project === 'all' || r.project === project)
    && (modelId === 'all' || r.model === modelId) && (key === 'all' || r.key === key));
  const usageOf = filter => usageRows(filter).reduce((u, r) => {
    u.requests += r.requests; u.success += r.success; u.errors += r.errors; u.cancelled += r.cancelled;
    u.input += r.input; u.output += r.output; u.cache += r.cache; u.cost += r.cost;
    if (!u.lastAt || r.lastAt > u.lastAt) u.lastAt = r.lastAt;
    return u;
  }, { requests: 0, success: 0, errors: 0, cancelled: 0, input: 0, output: 0, cache: 0, cost: 0, lastAt: null });
  const logMonths = () => [...new Set((state.usage || []).map(r => r.period))].sort().reverse();
  const LOG_PAGE_SIZE = 20;
  let searchTimer = null;
  const session = () => state.sessions.find(x => x.id === state.currentSession);
  const sessionPending = () => state.pending.get(state.currentSession);
  const served = () => state.inference?.servedModel;
  // Seçili modelin isteğini kim yanıtlar (gönderilmeden önce): sağlayıcının kendi sunucusu ya da yerel model.
  const routeCaption = m => m?.servedBy === 'provider'
    ? `İstek <strong>${escape(providerFor(m).name)}</strong> sunucusuna gider; sunucu cevap vermezse yerel model${served() ? ` (${escape(served())})` : ''} yedek olarak yanıtlar.`
    : `${escape(providerFor(m).name)} henüz kendi sunucusunu bağlamadı; yanıtı yerel model${served() ? ` <strong>${escape(served())}</strong>` : ''} üretir. Ücret seçtiğin modelin fiyatıyla hesaplanır.`;
  // Gönderilen bir yanıtı kimin verdiği (start olayından).
  const answeredBy = m => m.by === 'provider'
    ? `SAĞLAYICI SUNUCUSU · ${escape(m.provider || '')}`
    : m.broke ? `YEREL YEDEK · ${escape(m.served || '')} · sağlayıcı sunucusu yanıt sırasında koptu`
    : m.fallback ? `YEREL YEDEK · ${escape(m.served || '')} · sağlayıcı sunucusu cevap vermedi`
      : m.served ? `YEREL MODEL · ${escape(m.served)}` : ' ';
  const newKey = () => (crypto.randomUUID?.() || `${Date.now()}${Math.random()}`).replace(/[^A-Za-z0-9_-]/g, '');

  // ---- Çalışma alanı -------------------------------------------------------------------------------------------
  function playground() {
    const tabs = [['chat', 'terminal', 'Oturum'], ['code', 'code', 'API örneği'], ['trace', 'activity', 'Kayıtlar']];
    return [
      '<section class="center"><div class="tabbar" role="tablist" aria-label="Çalışma alanı sekmeleri">',
      tabs.map(([id, ico, label]) => `<button class="tab ${state.tab === id ? 'active' : ''}" role="tab" aria-selected="${state.tab === id}" tabindex="${state.tab === id ? 0 : -1}" data-tab="${id}">${icon(ico)}${label}${id === 'trace' ? `<span class="tab-count">${session()?.requests?.length || 0}</span>` : ''}</button>`).join(''),
      `<button class="icon-btn" data-action="new-chat" aria-label="Yeni sohbet" style="margin-left:auto;align-self:center">${icon('plus')}</button></div>`,
      state.tab === 'chat' ? chatView() : state.tab === 'code' ? codeView() : traceView(),
      '</section>', context()
    ].join('');
  }
  function suggestionsView() {
    return `<div class="suggestions">${[
      ['code', 'Kod yaz', 'Bir fikri çalışan koda dönüştür', 'Bir inference servisi için basit bir Python istemcisi örneği göster.'],
      ['spark', 'Model karşılaştır', 'İşine en uygun modeli bul', 'Kodlama için modelleri nasıl karşılaştırabilirim?'],
      ['book', 'Metin analiz et', 'Özetle, düzenle, anlam çıkar', 'Bir metin analizi uygulaması için nasıl bir akış kurmalıyım?'],
      ['plug', 'MCP araçlarını keşfet', 'MCP ile çalışma alanını genişlet', 'MCP bağlantıları nasıl çalışır?']
    ].map(([ico, heading, desc, prompt]) => `<button class="suggestion" data-prompt="${escape(prompt)}">${icon(ico)}<span><strong>${heading}</strong><small>${desc}</small></span><span class="suggestion-enter" aria-hidden="true">↵</span></button>`).join('')}</div>`;
  }
  function chatView() {
    const s = session(), m = model();
    const hasMessages = Boolean(s?.messages.length);
    const connections = state.connections.filter(c => c.project === state.project && c.enabled).length;
    if (!m) return '<div class="playground"><div class="empty-state"><h1>Yayında model yok.</h1><p>Bir sağlayıcı model yayına aldığında burada sohbet edebilirsin.</p></div></div>';
    if (!U.project()) return '<div class="playground"><div class="empty-state"><h1>Henüz proje yok.</h1><p>İstekler bir projenin kullanımına yazılır. Önce bir proje oluştur.</p><div class="start-context"><button type="button" data-page="projects">Projelere git</button></div></div></div>';
    return `<div class="playground">${hasMessages
      ? `<div class="conversation" aria-label="Sohbet mesajları" aria-live="polite">${s.messages.map(messageView).join('')}</div>`
      : `<div class="empty-state"><h1>Bir fikirle başla.</h1><p>Yazmak, araştırmak ya da birlikte kod geliştirmek için bir model seç.</p><div class="start-context"><span><span class="dot"></span> ${escape(U.project().name)}</span><button type="button" data-page="mcp">${connections} MCP bağlantısı</button></div></div>`}
      <div class="composer-wrap"><form class="composer" id="chat-form" data-form="chat">
        <label class="skip-link" for="prompt">Mesajınız</label>
        <textarea id="prompt" name="prompt" placeholder="Bir soru sor veya fikrini anlat…" ${sessionPending() ? 'disabled' : ''} required maxlength="20000" aria-label="Modele mesaj gönder">${escape(state.draft)}</textarea>
        <div class="composer-toolbar"><div class="row gap-sm"><button class="composer-model" type="button" data-action="select-model">${providerMark(m)}${escape(m.name)}${icon('down')}</button>${U.servedTag(m)}</div>
          <div class="row gap-sm"><button class="icon-btn" type="button" data-page="mcp" title="MCP bağlantıları" aria-label="MCP bağlantılarını yönet">${icon('plug')}</button>${sessionPending()
            ? `<button type="button" class="send-btn" data-action="stop" aria-label="Yanıtı durdur">${icon('stop')}</button>`
            : `<button type="submit" class="send-btn" aria-label="Mesajı gönder">${icon('arrow')}</button>`}</div>
        </div>
      </form><div class="composer-caption"><span data-route>${routeCaption(m)}</span><span><kbd>Enter</kbd> gönder <span style="margin:0 5px">·</span> <kbd>Shift + Enter</kbd> yeni satır</span></div></div>
      ${hasMessages ? '' : suggestionsView()}
    </div>`;
  }
  function messageView(m) {
    const assistant = m.role === 'assistant';
    return [
      `<article class="message"><div class="message-avatar ${assistant ? 'assistant' : ''}">${assistant ? icon('terminal') : escape(U.initials(U.user.name))}</div>`,
      `<div><div class="message-author">${assistant ? escape(model(m.model)?.name || 'Model') : 'Sen'}<small data-answered-by>${assistant ? answeredBy(m) : ' '}</small></div>`,
      `<div class="message-content">${escape(m.content)}${m.streaming ? '<span class="stream-cursor"></span>' : ''}</div>`,
      m.stats ? `<div class="message-footer"><span>${num(m.stats.input)} giriş</span><span>${num(m.stats.output)} çıkış</span><span>${m.stats.duration} ms</span><span>${money(cost(m.stats), 5)}</span><button class="icon-btn" style="width:18px;height:18px" data-copy-message="${m.id}" aria-label="Yanıtı kopyala">${icon('copy')}</button></div>` : '',
      '</div></article>'
    ].join('');
  }
  function context() {
    const m = model(), reqs = session()?.requests || [], input = reqs.reduce((s, l) => s + l.input, 0), output = reqs.reduce((s, l) => s + l.output, 0);
    const conns = state.connections.filter(c => c.project === state.project && c.enabled), price = m && priceAt(m.id);
    return [
      `<aside class="context" aria-label="Model ve oturum bilgileri"><div class="row between"><h2 class="context-title" style="margin:0">Model ve bağlam</h2>${icon('panel', 'muted')}</div>`,
      m ? `<div class="context-model">${providerMark(m)}<div><strong>${escape(m.name)}</strong><small>${escape(providerFor(m).name)}</small></div><span class="dot" style="margin-left:auto"></span></div>` : '',
      `<button class="model-switch" data-action="select-model">Modeli değiştir ${icon('down')}</button>`,
      m ? `<dl class="detail-list"><div class="detail-row"><dt>Yanıtlayan</dt><dd>${m.servedBy === 'provider' ? `${escape(providerFor(m).name)} sunucusu` : `Yerel model${served() ? ` · ${escape(served())}` : ''}`}</dd></div>${m.servedBy === 'provider' ? `<div class="detail-row"><dt>Yedek</dt><dd>Yerel model${served() ? ` · ${escape(served())}` : ''}</dd></div>` : ''}</dl>` : '',
      price ? `<div class="context-prices"><div class="eyebrow">Fiyatlar / 1M token</div>${[['Giriş', price.input], ['Çıkış', price.output], ['Cache hit', price.cache]].map(([l, v]) => `<div class="detail-row"><dt>${l}</dt><dd>${money(v, 3)}</dd></div>`).join('')}</div>` : '',
      `<button class="context-link" data-page="models">Tüm modelleri karşılaştır ${icon('external')}</button>`,
      `<section class="context-section"><div class="row between"><h2 class="context-title" style="margin:0">Bağlı araçlar</h2><button class="icon-btn" data-page="mcp" aria-label="MCP bağlantılarını aç" style="width:20px;height:20px">${icon('plus')}</button></div>`,
      conns.length ? conns.map(c => `<div class="connection-line"><span class="dot"></span>${icon(c.icon)}${escape(c.name)}</div>`).join('') : '<p class="muted small" style="margin-top:15px">Bu projede etkin bağlantı yok.</p>',
      '</section>',
      `<section class="context-section"><h2 class="context-title">Şifreli sohbet kaydı</h2>
        <label><input type="checkbox" id="save-chats" ${state.chatPolicy?.enabled ? 'checked' : ''}> Bu hesapta kaydet</label>
        <label>Saklama süresi (gün) <input type="number" id="chat-days" min="1" max="365" value="${state.chatPolicy?.retentionDays || 30}"></label>
        <small class="muted">Kapatınca sunucudaki sohbetler silinir.</small>
        ${session()?.saved ? '<button class="btn" data-action="delete-chat">Bu sohbeti sil</button>' : ''}</section>`,
      contextMeter(m, session()),
      `<section class="context-section"><h2 class="context-title">Oturum kullanımı</h2><div class="mini-usage"><div><strong>${num(input + output)}</strong><small>toplam token</small></div><div><strong>${money(reqs.reduce((s, r) => s + cost(r), 0), 4)}</strong><small>maliyet</small></div></div>`,
      `<dl class="detail-list"><div class="detail-row"><dt>İstek sayısı</dt><dd>${reqs.length}</dd></div><div class="detail-row"><dt>Cache hit token</dt><dd>${num(reqs.reduce((s, r) => s + r.cache, 0))}</dd></div></dl></section>`,
      `<div class="context-note">${icon('bolt')} Bir proje, birden fazla model.<br>Modelini oturum içinde değiştirebilir, aynı bağlamla devam edebilirsin.</div></aside>`
    ].join('');
  }
  function codeView() {
    return [
      `<div class="tab-content"><div class="row between" style="margin-bottom:20px"><h2 style="margin:0">Uygulamana entegre et</h2><button class="btn" data-action="copy-code">${icon('copy')} Kopyala</button></div>`,
      notice('Sunucunun OpenAI uyumlu uç noktası. İstek, anahtarın bağlı olduğu projenin kullanımına yazılır ve seçtiğin modelin fiyatıyla ücretlenir.'),
      `<pre class="code-block" id="api-code">${escape(apiCode())}</pre>`,
      '<p class="muted small">API anahtarını sunucu ortam değişkenlerinde tut. Tarayıcı koduna gerçek bir anahtar ekleme.</p>',
      `<button class="btn" data-page="keys">${icon('key')} API anahtarlarını yönet</button></div>`
    ].join('');
  }
  function apiCode() {
    const origin = U.apiUrl('') || location.origin;
    return `# UKUŞ AI — OpenAI uyumlu uç nokta (${origin}/v1)
from openai import OpenAI
import os

client = OpenAI(
    api_key=os.environ["UKUS_API_KEY"],
    base_url="${origin}/v1"
)

response = client.chat.completions.create(
    model="${model()?.name || 'model-adi'}",
    messages=[
        {"role": "user", "content": "Merhaba, UKUŞ!"}
    ],
    temperature=${state.temperature},
    max_tokens=${state.maxTokens}
)

print(response.choices[0].message.content)`;
  }
  function traceView() {
    const reqs = session()?.requests || [];
    return `<div class="tab-content"><h2>Oturumun istek geçmişi</h2><p class="muted small">Bu oturumda gönderilen inference istekleri.</p><div class="panel">${logsTable(reqs)}</div></div>`;
  }
  function chooseModel() {
    openModal('Modelini seç', [
      '<p>Model değiştirirken oturum bağlamın korunur. Ücret seçilen modelin fiyatıyla hesaplanır.</p>',
      D.models.filter(isActiveModel).map(m => `<button class="modal-model ${m.id === state.model ? 'selected' : ''}" data-select-model="${m.id}">${providerMark(m)}<div class="grow"><strong>${escape(m.name)}</strong><small>${escape(providerFor(m).name)}</small></div><small>${priceAt(m.id) ? `${money(priceAt(m.id).input, 3)} giriş / 1M` : ''}</small>${m.id === state.model ? icon('check') : ''}</button>`).join(''),
      `<div class="divider"></div><div class="settings-row"><label for="temperature">Temperature</label><div class="row"><input id="temperature" type="range" min="0" max="2" step="0.1" value="${state.temperature}"><output for="temperature">${state.temperature}</output></div></div>`,
      `<div class="settings-row"><label for="max-tokens">Maksimum çıkış token</label><select id="max-tokens" style="width:110px">${[512, 1024, 2048, 4096].map(t => `<option ${state.maxTokens === t ? 'selected' : ''}>${t}</option>`).join('')}</select></div>`
    ].join(''));
  }
  function scrollChat() { const c = $('.conversation'); if (c) c.scrollTop = c.scrollHeight; }
  function openPlayground() { state.tab = 'chat'; navigate('playground'); }
  function newChat() { state.currentSession = null; state.draft = ''; openPlayground(); setTimeout(() => $('#prompt')?.focus(), 0); }
  // Akarken yalnızca sohbet listesi yeniden çizilir (yazılan taslak ve odak bozulmaz).
  function paint(s) {
    if (state.page === 'playground' && state.tab === 'chat' && state.currentSession === s.id) {
      const list = $('.conversation');
      if (list) { list.innerHTML = s.messages.map(messageView).join(''); scrollChat(); }
    }
  }

  /* Sunucu olaylarını (event: …\ndata: …\n\n) okur; her tam olay için onEvent(ad, veri) çağrılır. */
  async function readEvents(response, onEvent) {
    const reader = response.body.getReader(), decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
      let at;
      while ((at = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, at); buffer = buffer.slice(at + 2);
        const name = (/^event: (.*)$/m.exec(block) || [])[1], data = (/^data: (.*)$/m.exec(block) || [])[1];
        if (name && data) onEvent(name, JSON.parse(data));
      }
      if (done) return;
    }
  }

  async function sendMessage(value) {
    const prompt = value.trim(), m = model();
    if (!prompt || sessionPending() || !m) return;
    if (!isActiveModel(m)) { toast(`${m.name} yayından kaldırıldı. Başka bir model seç.`); return; }
    const limit = contextWindow(m);
    if (limit && usedContext(session()) + estimate(prompt) + state.maxTokens > limit) {
      toast(`Konuşma ${m.name} modelinin bağlam penceresini (${compact(limit)} token) aşıyor. Yeni bir oturum başlat ya da mesajı kısalt.`);
      return;
    }
    let s = session();
    if (!s) {
      s = { id: uid(), project: state.project, name: prompt.slice(0, 33), messages: [], requests: [] };
      state.sessions.unshift(s);
      state.currentSession = s.id;
    }
    const history = s.messages.filter(x => x.content && !x.failed).map(x => ({ role: x.role, content: x.content }));
    const assistant = { id: uid(), role: 'assistant', model: m.id, content: '', streaming: true };
    const start = Date.now();
    // Kayıt, sunucu isteği ayırdığı anda "Çalışıyor" olarak listeye girer; kimliği start olayıyla gelir.
    const log = { id: `pending-${uid()}`, project: s.project, model: m.id, providerId: m.providerId, createdAt: new Date(start).toISOString(),
      input: 0, output: 0, cache: 0, duration: null, status: 'running', priceId: priceAt(m.id)?.id, keyLabel: 'çalışma alanı' };
    const pending = { log, controller: new AbortController() };
    state.pending.set(s.id, pending);
    state.draft = '';
    s.messages.push({ id: uid(), role: 'user', content: prompt }, assistant);
    render();
    let failure = null;
    try {
      const response = await fetch(U.apiUrl('/api/inference'), U.apiInit({
        method: 'POST', signal: pending.controller.signal,
        headers: { 'X-UKUS-Request': '1', 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: s.id, modelId: Number(m.id), projectId: Number(s.project), messages: [...history, { role: 'user', content: prompt }],
          maxTokens: state.maxTokens, temperature: state.temperature, idempotencyKey: newKey() })
      }));
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw Object.assign(new Error(data.message || 'İstek tamamlanamadı.'), { status: response.status });
      }
      s.requests.push(log); state.logs.unshift(log);
      await readEvents(response, (name, data) => {
        if (name === 'start') {
          log.id = String(data.requestId); log.served = data.servedModel;
          Object.assign(assistant, { served: data.servedModel, by: data.servedBy, provider: data.provider, fallback: data.fallback });
        }
        else if (name === 'fallback') {
          // Sağlayıcı sunucusu koptu (#46): o kayıt ücretsiz kapandı, yanıt yerel yedekten yeni bir kayıtla baştan gelir.
          log.id = String(data.requestId); log.served = data.servedModel;
          Object.assign(assistant, { content: '', served: data.servedModel, by: data.servedBy, provider: null, fallback: true, broke: true });
        }
        else if (name === 'delta') assistant.content += data.text;
        else if (name === 'done') {
          if (data.storedSessionId) s.saved = true;
          Object.assign(log, { input: data.inputTokens, output: data.outputTokens, cache: data.cacheHitTokens, realCost: Number(data.cost), status: 'success' });
        }
        else if (name === 'error') { failure = data.message; log.status = 'error'; }
        paint(s);
      });
    } catch (error) {
      if (error.name === 'AbortError') { log.status = 'cancelled'; failure = 'Yanıt durduruldu. İstek “İptal edildi” olarak kaydedildi ve ücretlendirilmedi.'; }
      else { if (log.status === 'running' && s.requests.includes(log)) log.status = 'error'; failure = error.status === 0 || error instanceof TypeError ? 'Sunucuya ulaşılamadı.' : error.message; if (error.status === 401) U.fail(error); }
    }
    state.pending.delete(s.id);
    Object.assign(log, { duration: Date.now() - start, finishedAt: new Date().toISOString() });
    assistant.streaming = false;
    if (log.status === 'success') assistant.stats = log;
    if (failure) { assistant.failed = true; assistant.content += `${assistant.content ? '\n\n' : ''}[${failure}]`; }
    if (!U.user) return;
    render();
    // Bakiye, maliyetler ve kayıtlar veritabanındaki son hâliyle tazelenir.
    if (s.requests.includes(log)) U.reload().catch(() => {});
  }
  async function historyLoad() {
    const user = U.user, identity = user.kind + '/' + user.id;
    if (state.historyOwner !== identity) {
      state.sessions = [];
      state.currentSession = null;
      state.historyOwner = identity;
    }
    const policy = await U.api('/api/chat/settings');
    if (U.user !== user) return;
    state.chatPolicy = policy;
    const lists = policy.enabled ? await Promise.all(state.projects.map(async p => {
      const saved = await U.api('/api/chat/sessions?projectId=' + encodeURIComponent(p.id));
      return saved.map(s => ({ id: s.id, project: p.id, saved: true, unloaded: true,
        name: 'Sohbet · ' + String(s.updatedAt).slice(0, 16).replace('T', ' '), messages: [], requests: [] }));
    })) : [];
    if (U.user !== user) return;
    const saved = lists.flat();
    state.sessions = state.sessions.filter(s => !s.saved || saved.some(r => r.id === s.id));
    for (const entry of saved) {
      if (!state.sessions.some(s => s.id === entry.id)) state.sessions.push(entry);
    }
  }
  async function restoreSession(id) {
    const s = state.sessions.find(s => s.id === id), user = U.user;
    if (!s) return;
    if (s.unloaded) {
      const messages = await U.api('/api/chat/sessions/' + encodeURIComponent(id));
      if (U.user !== user) return;
      s.messages = messages.map(msg => ({ ...msg, id: uid() }));
      s.requests = messages.filter(msg => msg.role === 'assistant').map(msg => ({
        id: msg.requestId, input: msg.input, output: msg.output, status: 'success', cache: 0, realCost: 0
      }));
      s.name = messages.find(msg => msg.role === 'user')?.content.slice(0, 33) || s.name;
      s.unloaded = false;
    }
    state.project = s.project; state.currentSession = s.id; openPlayground();
  }
  async function updatePolicy() {
    const enabled = $('#save-chats').checked, days = Number($('#chat-days').value);
    if (!Number.isInteger(days) || days < 1 || days > 365) { toast('1 ile 365 arasında gün girin.'); render(); return; }
    if (!enabled && state.chatPolicy?.enabled && !window.confirm('Kaydedilmiş sohbetler silinsin mi?')) { render(); return; }
    state.chatPolicy = await U.api('/api/chat/settings', { method: 'PUT', body: { enabled, retentionDays: days } });
    await historyLoad(); render();
  }
  function clearChatState() {
    for (const {controller} of state.pending.values()) controller.abort();
    state.pending.clear(); state.sessions = []; state.currentSession = null;
    state.draft = ''; state.historyOwner = null; state.chatPolicy = null;
  }
  U.provide({ historyLoad, clearChatState });
  function stop() { sessionPending()?.controller.abort(); }

  // ---- İstek kayıtları ----------------------------------------------------------------------------------------
  const modelName = l => model(l.model)?.name || 'Model';
  const keyName = l => U.keyById(l.key)?.name || l.keyLabel || '—';
  function logRow(l) {
    const m = model(l.model) || { color: 'violet', letter: '?' };
    return [
      `<tr><td><button class="table-action mono" data-log="${escape(l.id)}">${escape(l.id.startsWith('pending') ? '…' : l.id)}</button><div class="muted mono" style="font-size:9px;margin-top:6px">${fmtDate(l.createdAt)} ${fmtTime(l.createdAt)}</div></td>`,
      `<td><div class="row gap-sm">${providerMark(m)}${escape(modelName(l))}</div><small class="muted" style="display:block;margin-top:5px">${escape(U.project(l.project)?.name || 'Proje')} · ${escape(keyName(l))}</small></td>`,
      `<td class="mono">${num(l.input)} <span class="muted">/</span> ${num(l.output)}</td><td class="mono">${num(l.cache)}</td>`,
      `<td class="mono">${l.duration == null ? '—' : l.duration + ' ms'}</td><td class="mono">${l.status === 'running' ? '—' : money(cost(l), 5)}</td><td>${statusView(l)}</td></tr>`
    ].join('');
  }
  function logsTable(items) {
    return [
      '<div class="table-wrap"><table><thead><tr><th>İstek / tarih</th><th>Model</th><th>Giriş / çıkış</th><th>Cache hit</th><th>Süre</th><th>Maliyet</th><th>Durum</th></tr></thead>',
      `<tbody>${items.length ? items.map(logRow).join('') : emptyRow(7)}</tbody></table></div>`
    ].join('');
  }
  // Kayıt listesi sunucuda süzülür ve sayfalanır; ekran yalnızca görünen sayfayı tutar.
  function logQuery(page, size) {
    const f = state.filters, q = new URLSearchParams({ page: String(page + 1), pageSize: String(size) });
    if (f.logStatus !== 'all') q.set('status', f.logStatus);
    if (f.logProject !== 'all') q.set('projectId', f.logProject);
    if (f.logModel !== 'all') q.set('modelId', f.logModel);
    if (f.logMonth !== 'all') q.set('month', f.logMonth);
    if (f.logSearch.trim()) q.set('q', f.logSearch.trim());
    return '/api/requests?' + q;
  }
  // Bu sekmede akan istek, süzgece uyuyorsa ilk sayfanın başında canlı kaydıyla görünür.
  const liveLogs = () => {
    const f = state.filters;
    return customerLogs().filter(l => l.status === 'running' && (f.logStatus === 'all' || f.logStatus === 'running')
      && (f.logProject === 'all' || l.project === f.logProject) && (f.logModel === 'all' || l.model === f.logModel));
  };
  const loadedLogs = () => [...customerLogs(), ...(state.logPage?.items || []), ...(state.recentLogs || [])];
  function logs() {
    const f = state.filters, used = new Set((state.usage || []).map(r => r.model));
    return [
      pageHeader('GÖZLEMLE / İSTEK KAYITLARI', 'Inference kayıtları', 'Model, token, cache hit, süre ve maliyet detayları.', `<button class="btn" data-action="export-logs">${icon('download')} CSV indir</button>`),
      notice('Her istek başladığı anda “Çalışıyor” olarak kaydedilir; yalnızca başarılı istekler ücretlendirilir. Hata veren ve iptal edilen istekler 0 tutarla kalır.'),
      `<div class="filter-bar"><div class="search">${icon('search')}<input id="log-search" type="text" aria-label="İstek kaydı ara" placeholder="İstek ID, model, proje veya anahtar ara…" value="${escape(f.logSearch)}"></div>`,
      `<select id="log-project" aria-label="Proje filtresi"><option value="all">Tüm projeler</option>${U.projectOptions(f.logProject)}</select>`,
      `<select id="log-model" aria-label="Model filtresi"><option value="all">Tüm modeller</option>${D.models.filter(m => used.has(m.id) || isActiveModel(m)).map(m => `<option value="${m.id}" ${f.logModel === m.id ? 'selected' : ''}>${escape(m.name)}</option>`).join('')}</select>`,
      `<select id="log-month" aria-label="Dönem filtresi"><option value="all">Tüm dönemler</option>${logMonths().map(k => `<option value="${k}" ${f.logMonth === k ? 'selected' : ''}>${monthLabel(k)}</option>`).join('')}</select>`,
      `<select id="log-status" aria-label="Durum filtresi"><option value="all">Tüm durumlar</option>${Object.entries(STATUS).map(([k, [label]]) => `<option value="${k}" ${f.logStatus === k ? 'selected' : ''}>${label}</option>`).join('')}</select></div>`,
      `<section class="panel" id="log-results">${logsResult()}</section>`
    ].join('');
  }
  function logsResult() {
    const page = state.filters.logPage, url = logQuery(page, LOG_PAGE_SIZE);
    const data = U.remote('logs', url, url, () => refreshLogs());
    if (!data) return `${logsTable(page === 0 ? liveLogs() : [])}<div class="table-footer" data-log-loading><span>Kayıtlar yükleniyor…</span></div>`;
    const items = data.items.map(U.toLog), live = page === 0 ? liveLogs().filter(l => !items.some(x => x.id === l.id)) : [];
    state.logPage = { items };
    const total = data.total, pages = Math.max(1, Math.ceil(total / LOG_PAGE_SIZE)), from = page * LOG_PAGE_SIZE;
    return [
      logsTable([...live, ...items]),
      `<div class="table-footer" data-log-total="${total}"><span>${total ? `${from + 1}–${Math.min(from + LOG_PAGE_SIZE, total)} / ` : ''}${num(total)} kayıt</span>`,
      `<div class="row gap-sm"><button class="btn" data-log-page="prev" ${page === 0 ? 'disabled' : ''}>Önceki</button><span class="mono">${page + 1} / ${pages}</span><button class="btn" data-log-page="next" ${page >= pages - 1 ? 'disabled' : ''}>Sonraki</button></div></div>`
    ].join('');
  }
  function refreshLogs() { const el = $('#log-results'); if (el) el.innerHTML = logsResult(); }
  function logDetail(id) {
    const l = loadedLogs().find(l => l.id === id) || state.sessions.flatMap(s => s.requests).find(l => l.id === id); if (!l) return;
    const m = model(l.model), price = priceById(l.priceId), key = U.keyById(l.key);
    const rows = [
      ['Proje', escape(U.project(l.project)?.name || '—')],
      ['API anahtarı', key ? `${escape(key.name)} <span class="muted mono">${escape(key.masked)}</span>` : escape(l.keyLabel || '—')],
      ['Model', escape(modelName(l))], ['Sağlayıcı', escape(m ? providerFor(m).name : '—')],
      ...(l.served ? [['Yanıtlayan model', escape(l.served)]] : []),
      ['Durum', STATUS[l.status][0]],
      ['Başlangıç', `${fmtDate(l.createdAt)} ${fmtTime(l.createdAt)}`],
      ['Bitiş', l.finishedAt ? `${fmtDate(l.finishedAt)} ${fmtTime(l.finishedAt)}` : l.status === 'running' ? 'Devam ediyor' : '—'],
      ['Giriş token', num(l.input)], ['Çıkış token', num(l.output)], ['Cache hit token', num(l.cache)],
      ['İşlem süresi', l.duration == null ? '—' : l.duration + ' ms'],
      ['Fiyat dönemi', price ? `${fmtDate(price.validFrom)}’den itibaren` : '—'],
      ['Toplam maliyet', money(cost(l), 8)]
    ];
    const statusNote = {
      error: `İstek hata ile kapandı${l.errorCode ? ` (${escape(l.errorCode)})` : ''}. Hatalı istekler ücretlendirilmez.`,
      cancelled: 'İstek iptal edildi. İptal edilen istekler ücretlendirilmez.',
      running: 'İstek devam ediyor. Maliyet istek tamamlandığında hesaplanır.'
    }[l.status];
    openModal('Inference isteği', [
      `<p class="mono">${escape(l.id)} · ${fmtDate(l.createdAt)} ${fmtTime(l.createdAt)}</p>`,
      `<dl class="detail-list">${rows.map(([k, v]) => `<div class="detail-row"><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`,
      price ? '<div class="divider"></div><p class="muted small">Giriş token toplamına cache token dahildir; cache hit token’ları ayrı fiyatlandırılır.</p>' : '',
      price ? `<pre class="code-block">(${l.input} − ${l.cache}) × ${price.input} / 1M\n+ ${l.output} × ${price.output} / 1M\n+ ${l.cache} × ${price.cache} / 1M\n≈ ${money(cost(l), 8)}</pre>` : '',
      statusNote ? notice(statusNote) : ''
    ].join(''));
  }
  // CSV, süzgece uyan kayıtları sunucudan 1000'erlik sayfalarla alır; çok büyük sonuçta ilk EXPORT_LIMIT kayıt yazılır.
  const EXPORT_LIMIT = 10000;
  async function exportLogs() {
    const list = [];
    let total = 0;
    for (let page = 0; list.length < EXPORT_LIMIT; page++) {
      const data = await U.api(logQuery(page, 1000));
      total = data.total;
      list.push(...data.items.map(U.toLog));
      if (list.length >= total || !data.items.length) break;
    }
    const rows = [
      ['request_id', 'project', 'api_key', 'model', 'created_at_utc', 'input_tokens', 'output_tokens', 'cache_hit_tokens', 'duration_ms', 'cost_usd', 'status'],
      ...list.map(l => [l.id, U.project(l.project)?.name || '', keyName(l), modelName(l), l.createdAt, l.input, l.output, l.cache, l.duration ?? '', cost(l).toFixed(8), l.status])
    ];
    const csv = '﻿' + rows.map(r => r.map(v => '"' + String(v).replaceAll('"', '""') + '"').join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = 'ukus-inference-kayitlari.csv'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(total > list.length ? `Filtrelenen ${num(total)} kaydın ilk ${num(list.length)} tanesi CSV olarak indirildi.` : 'Filtrelenen kayıtlar CSV olarak indirildi.');
  }

  U.provide({ cost, usage, usageRows, usageOf, customerLogs, logMonths, logsTable, openPlayground, readEvents });

  U.register({
    state: { tab: 'chat', draft: '', sessions: [], currentSession: null, pending: new Map(), temperature: 0.7, maxTokens: 1024, logs: [], inference: null },
    filters: { logSearch: '', logStatus: 'all', logProject: 'all', logModel: 'all', logMonth: 'all', logPage: 0 },
    pages: [
      { id: 'playground', section: 'inference', order: 10, icon: 'terminal', label: 'Çalışma alanı', render: playground, workbench: true },
      { id: 'logs', section: 'inference', order: 40, icon: 'activity', label: 'İstek kayıtları', render: logs }
    ],
    sidebar: [{ order: 20, render: () => {
      const sessions = state.sessions.filter(s => s.project === state.project);
      return `<section class="side-section"><div class="section-label">Oturumlar <button class="icon-btn" data-action="new-chat" aria-label="Yeni oturum">${icon('plus')}</button></div>${sessions.length ? sessions.map(s => `<button class="session-item" data-session="${s.id}">${icon('chat')}<span>${escape(s.name)}</span></button>`).join('') : `<button class="session-item" data-action="new-chat">${icon('plus')}İlk oturumunu başlat</button>`}</section>`;
    } }],
    actions: { 'delete-chat': U.act(async () => {
      const s = session();
      if (!s?.saved || !window.confirm('Bu sohbet silinsin mi?')) return;
      await U.api('/api/chat/sessions/' + encodeURIComponent(s.id), { method: 'DELETE' });
      state.sessions = state.sessions.filter(item => item.id !== s.id); state.currentSession = null; render();
    }), 'select-model': chooseModel, 'new-chat': newChat, 'stop': stop, 'copy-code': () => copy(apiCode()), 'export-logs': U.act(exportLogs) },
    click: {
      tab: id => { state.tab = id; render(); },
      session: U.act(restoreSession),
      prompt: text => { state.draft = text; $('#prompt').value = text; $('#prompt').focus(); },
      selectModel: id => { state.model = id; closeModal(); render(); toast(`${model().name} seçildi.`); },
      useModel: id => { state.model = id; openPlayground(); $('#prompt')?.focus(); },
      log: logDetail,
      logPage: dir => { state.filters.logPage += dir === 'next' ? 1 : -1; refreshLogs(); },
      copyMessage: id => { const m = session()?.messages.find(m => m.id === id); if (m) copy(m.content); }
    },
    forms: { chat: () => sendMessage($('#prompt').value) },
    input: {
      '#prompt': el => { state.draft = el.value; },
      // Arama her tuşta değil, yazma durunca sunucuya gider.
      '#log-search': el => { state.filters.logSearch = el.value; state.filters.logPage = 0; clearTimeout(searchTimer); searchTimer = setTimeout(refreshLogs, 250); },
      '#temperature': el => { state.temperature = Number(el.value); el.nextElementSibling.value = el.value; }
    },
    change: {
      '#log-project, #log-status, #log-model, #log-month': el => {
        state.filters[{ 'log-project': 'logProject', 'log-status': 'logStatus', 'log-model': 'logModel', 'log-month': 'logMonth' }[el.id]] = el.value;
        state.filters.logPage = 0; refreshLogs();
      },
      '#save-chats': U.act(updatePolicy),
      '#chat-days': U.act(updatePolicy),
      '#max-tokens': el => { state.maxTokens = Number(el.value); }
    },
    keydown: e => {
      if (e.target instanceof Element && e.target.matches('[role="tab"]') && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
        e.preventDefault(); const tabs = ['chat', 'code', 'trace']; let index = tabs.indexOf(state.tab);
        index = e.key === 'Home' ? 0 : e.key === 'End' ? 2 : (index + (e.key === 'ArrowRight' ? 1 : 2)) % 3;
        state.tab = tabs[index]; render(); $(`[data-tab="${state.tab}"]`).focus(); return;
      }
      if (!U.user) return;
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'o') { e.preventDefault(); closeModal(); newChat(); }
      if (e.target.id === 'prompt' && e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendMessage(e.target.value); }
    },
    on: {
      render: () => { if (state.page === 'playground' && state.tab === 'chat') scrollChat(); },
      project: () => { state.currentSession = null; }
    }
  });
})();
