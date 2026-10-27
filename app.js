(() => {
  'use strict';
  const D = window.UKUS_DEMO;
  const $ = (s, root = document) => root.querySelector(s);
  const escape = (v) => String(v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money = (n, digits = 2) => '$' + Number(n).toFixed(digits);
  const num = n => new Intl.NumberFormat('tr-TR').format(n);
  const uid = () => crypto.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
  const paths = {
    sun:'M12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6 7 7m10 10 1.4 1.4M5.6 18.4 7 17m10-10 1.4-1.4M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
    moon:'M21 13a9 9 0 1 1-10-10 7 7 0 0 0 10 10',
    terminal:'m4 6 6 6-6 6m9 0h7', grid:'M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z',
    chat:'M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8z',
    cube:'m12 3 9 5v9l-9 5-9-5V8zM3 8l9 5 9-5m-9 5v9m-4.5-17L16 10',
    activity:'M3 12h4l3-8 4 16 3-8h4', key:'M15 7a5 5 0 1 1-3.6 8.5L8 19H5v-3H2v-3l6.5-6.5A5 5 0 0 1 15 7zm2 3h.01',
    plug:'m8 3 1 4m7-4-1 4M7 7h10v4a5 5 0 0 1-10 0zm5 9v5',
    folder:'M3 7V5a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
    users:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
    card:'M3 4h18v16H3zM3 9h18M7 15h4', server:'M3 3h18v7H3zm0 11h18v7H3zM7 6.5h.01M7 17.5h.01',
    plus:'M12 5v14M5 12h14', chevron:'m9 5 7 7-7 7', down:'m6 9 6 6 6-6', search:'m21 21-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
    arrow:'M12 19V5m-6 6 6-6 6 6', external:'M15 3h6v6m0-6L10 14m9-1v7H4V5h7',
    code:'m8 6-6 6 6 6m8-12 6 6-6 6m-3-15-2 18', spark:'m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z',
    book:'M4 3h13a3 3 0 0 1 3 3v15H7a3 3 0 0 1-3-3zm0 15a3 3 0 0 1 3-3h13M9 7h6m-6 4h6',
    check:'m5 12 4 4L19 6', close:'m6 6 12 12M6 18 18 6', download:'M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4',
    copy:'M8 8h13v13H8zM16 8V3H3v13h5', help:'M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3m.1 4h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
    settings:'M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8m0-6v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2',
    menu:'M4 6h16M4 12h16M4 18h16', panel:'M3 3h18v18H3zm12 0v18', clock:'M12 7v5l3 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
    globe:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M2 12h20M12 2a19 19 0 0 1 0 20 19 19 0 0 1 0-20',
    bolt:'m13 2-9 12h7l-1 8 10-12h-7z', stop:'M6 6h12v12H6z', mail:'M3 5h18v14H3zm0 0 9 8 9-8', info:'M12 11v6m0-10h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0'
  };
  const icon = (name, cls = '') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name] || paths.cube}"/></svg>`;
  function readTheme() {
    try { return localStorage.getItem('ukus-ai-theme') === 'light' ? 'light' : 'obsidian'; }
    catch { return 'obsidian'; }
  }
  function themeButton() {
    const dark = document.documentElement.dataset.theme === 'obsidian';
    const label = dark ? 'Studio açık temaya geç' : 'Obsidian koyu temaya geç';
    return `<button type="button" class="theme-toggle" data-action="toggle-theme" aria-label="${label}" title="${label}" aria-pressed="${dark}">${icon(dark ? 'sun' : 'moon')}<span>${dark ? 'Obsidian' : 'Studio'}</span></button>`;
  }
  function setTheme(theme, persist = true) {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]').content = theme === 'obsidian' ? '#151517' : '#ffffff';
    if (persist) { try { localStorage.setItem('ukus-ai-theme', theme); } catch { /* Preference is optional. */ } }
    document.querySelectorAll('.theme-toggle').forEach(button => {
      const dark = theme === 'obsidian';
      const label = dark ? 'Studio açık temaya geç' : 'Obsidian koyu temaya geç';
      button.innerHTML = `${icon(dark ? 'sun' : 'moon')}<span>${dark ? 'Obsidian' : 'Studio'}</span>`;
      button.setAttribute('aria-label', label);
      button.title = label;
      button.setAttribute('aria-pressed', String(dark));
    });
  }
  const nav = [ ['playground','terminal','Çalışma alanı'], ['overview','grid','Genel bakış'], ['models','cube','Modeller'], ['logs','activity','İstek kayıtları'], ['keys','key','API anahtarları'], ['mcp','plug','MCP bağlantıları'] ];
  const management = [['projects','folder','Projeler'], ['organization','users','Organizasyon'], ['billing','card','Faturalandırma'], ['provider','server','Sağlayıcı paneli']];
  const state = {
    page:'playground', tab:'chat', project:'inference', model:'claude-sonnet', account:'organization', draft:'',
    customers:D.customers.map(x=>({...x})), subscriptions:D.subscriptions.map(x=>({...x})), discounts:D.discounts.map(x=>({...x})), subscriptionDiscounts:D.subscriptionDiscounts.map(x=>({...x})), providers:D.providers.map(x=>({...x})), projects:D.projects.map(x=>({...x})), logs:D.logs.map(x=>({...x,providerId:D.models.find(m=>m.id===x.model).providerId})), connections:D.connections.map(x=>({...x})),
    sessions:[], currentSession:null, pending:new Map(), compare:new Set(), temperature:0.7, maxTokens:2048,
    keys:D.keys.map(x=>({...x})), selectedKey:{},
    teams:D.teams.map(x=>({...x})), members:D.members.map(x=>({...x,teams:[...x.teams]})),
    managedProvider:'anthropic', invoices:[], payments:[],
    filters:{providerMonth:'all',overviewMonth:'all',overviewProject:'all',modelSearch:'',provider:'all',logSearch:'',logStatus:'all',logProject:'all',logModel:'all',logMonth:'all',logPage:0}
  };
  // The signed-in demo account acts for exactly one customer: an organization or an individual.
  const customer = () => state.customers.find(c=>c.type===state.account);
  const isOrg = () => state.account==='organization';
  const model = id => D.models.find(x=>x.id === (id || state.model));
  const getProvider = id => state.providers.find(p => p.id === id);
  const providerFor = m => getProvider(m.providerId);
  const sessionPending = () => state.pending.get(state.currentSession);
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
  const project = id => state.projects.find(x=>x.id === (id || state.project));
  const session = () => state.sessions.find(x=>x.id === state.currentSession);
  // Demo policy: only successful requests are charged; running, failed and cancelled requests cost 0.
  const cost = log => { if(log.status!=='success')return 0; const m=priceById(log.priceId); return ((Math.max(0,log.input-log.cache)*m.input)+(log.output*m.output)+(log.cache*m.cache))/1e6; };
  // ModelPrice periods: the latest period whose validFrom is not after the given time applies.
  const pricePeriods = modelId => D.prices.filter(p=>p.model===modelId).sort((a,b)=>a.validFrom.localeCompare(b.validFrom));
  const priceAt = (modelId, at) => { const t=at?Date.parse(at):Date.now(); return pricePeriods(modelId).filter(p=>Date.parse(p.validFrom)<=t).at(-1); };
  const priceById = id => D.prices.find(p=>p.id===id);
  const nextPrice = modelId => pricePeriods(modelId).find(p=>Date.parse(p.validFrom)>Date.now());
  // Stored times are UTC; Europe/Istanbul is UTC+3 all year.
  const pad = n => String(n).padStart(2,'0'), ist = iso => new Date((typeof iso==='number'?iso:Date.parse(iso))+3*3600e3);
  const fmtDate = iso => { const d=ist(iso); return `${pad(d.getUTCDate())}.${pad(d.getUTCMonth()+1)}.${d.getUTCFullYear()}`; };
  const fmtTime = iso => { const d=ist(iso); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`; };
  // datetime-local inputs use Istanbul wall-clock time ("YYYY-MM-DDTHH:MM").
  const localInput = iso => { const d=ist(iso); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth()+1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
  const fromLocalInput = value => { const t=Date.parse(`${value}:00Z`); return Number.isNaN(t)?null:new Date(t-3*3600e3).toISOString(); };
  const monthKey = iso => { const d=ist(iso); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth()+1)}`; };
  const MONTHS = ['Ocak','Şubat','Mart','Nisan','Mayıs','Haziran','Temmuz','Ağustos','Eylül','Ekim','Kasım','Aralık'];
  const monthLabel = key => { const [y,m]=key.split('-'); return `${MONTHS[m-1]} ${y}`; };
  const STATUS = {running:['Çalışıyor','warn'],success:['Başarılı',''],error:['Hata','error'],cancelled:['İptal edildi','muted']};
  const statusView = l => `<span class="status ${STATUS[l.status][1]}"><span class="dot"></span>${STATUS[l.status][0]}</span>`;
  const customerLogs = () => { const allowed=new Set(visibleProjects().map(p=>p.id)); return state.logs.filter(l=>allowed.has(l.project)); };
  const logMonths = () => [...new Set(customerLogs().map(l=>monthKey(l.createdAt)))].sort().reverse();
  const LOG_PAGE_SIZE = 20;
  // A model taken off sale keeps its provider and history but cannot serve new requests.
  const isActiveModel = m => m.active!==false;
  // Invoices are issued per customer and closed month; payments settle them.
  const periodStart = key => fromLocalInput(`${key}-01T00:00`);
  const cents = n => Math.round(n*100)/100;
  const customerOf = log => project(log.project)?.customer;
  const invoicePayments = inv => state.payments.filter(p=>p.invoice===inv.id);
  const paidAmount = inv => cents(invoicePayments(inv).filter(p=>p.status==='success').reduce((s,p)=>s+p.amount,0));
  const remaining = inv => cents(inv.total-paidAmount(inv));
  const invoiceStatus = inv => remaining(inv)<=0?'paid':paidAmount(inv)>0?'partial':'open';
  const INVOICE_STATUS = {paid:['Ödendi',''],partial:['Kısmen ödendi','warn'],open:['Bekliyor','warn']};
  const invoiceStatusView = inv => `<span class="status ${INVOICE_STATUS[invoiceStatus(inv)][1]}"><span class="dot"></span>${INVOICE_STATUS[invoiceStatus(inv)][0]}</span>`;
  const PAYMENT_METHODS = {saved:'Kayıtlı ödeme yöntemi (demo)',transfer:'Havale / EFT (demo)',fail:'Başarısız ödeme simülasyonu'};
  // Closes every finished month: links its unbilled successful requests and snapshots the discount then in force.
  function issueInvoices(){
    for(const c of state.customers){
      const logs=state.logs.filter(l=>customerOf(l)===c.id&&l.status==='success'&&!l.invoice);
      for(const key of [...new Set(logs.map(l=>monthKey(l.createdAt)))].filter(k=>k<currentPeriod()).sort()){
        const start=periodStart(key),end=periodStart(shiftMonth(key,1)),items=logs.filter(l=>monthKey(l.createdAt)===key);
        const sub=state.subscriptions.find(s=>s.customer===c.id&&s.startedAt<=start&&(!s.endedAt||s.endedAt>start));
        const rate=sub?rateSum(subDiscounts(sub).filter(d=>d.validFrom<=start&&(!d.validTo||d.validTo>start))):0;
        const subtotal=items.reduce((s,l)=>s+cost(l),0),discount=cents(subtotal*rate/100);
        const inv={id:`INV-${c.type==='organization'?'':'P-'}${key}`,customer:c.id,period:key,start,end,issuedAt:end,requests:items.length,subtotal,rate,discount,total:cents(subtotal-discount),currency:'USD'};
        for(const l of items)l.invoice=inv.id;
        state.invoices.push(inv);
      }
    }
  }
  function payModal(inv){openModal('Fatura öde',`<p class="mono">${inv.id} · ${monthLabel(inv.period)}</p><dl class="detail-list"><div class="detail-row"><dt>Fatura toplamı</dt><dd>${money(inv.total)}</dd></div><div class="detail-row"><dt>Ödenen</dt><dd>${money(paidAmount(inv))}</dd></div><div class="detail-row"><dt>Kalan</dt><dd class="accent">${money(remaining(inv))}</dd></div></dl><form data-form="payment" data-invoice-id="${inv.id}" style="margin-top:18px"><input type="hidden" name="reference" value="ref_${uid().replaceAll('-','').slice(0,12)}">${field('Tutar (USD)','amount','','number',`min="0.01" max="${remaining(inv)}" step="0.01" value="${remaining(inv).toFixed(2)}"`)}<div class="form-field"><label for="field-method">Ödeme yöntemi</label><select id="field-method" name="method">${Object.entries(PAYMENT_METHODS).map(([k,l])=>`<option value="${k}">${l}</option>`).join('')}</select></div><p class="muted small">Kısmi ödeme yapılabilir; fazla ödeme reddedilir. Kart veya hesap bilgisi istenmez, gerçek tahsilat yapılmaz.</p>${actions('Demo ödemeyi gönder')}</form>`);}
  function invoiceDetail(inv){
    const items=state.logs.filter(l=>l.invoice===inv.id), byModel=D.models.map(m=>[m,items.filter(l=>l.model===m.id)]).filter(([,ls])=>ls.length);
    openModal(`Fatura ${inv.id}`,`<p>${escape(state.customers.find(c=>c.id===inv.customer).name)} · ${fmtDate(inv.start)} – ${fmtDate(inv.end)} (bitiş hariç) · kesim ${fmtDate(inv.issuedAt)}</p><dl class="detail-list" data-invoice-summary>${[['İstek sayısı',num(inv.requests)],['Ara toplam',money(inv.subtotal)],[`İndirim (%${inv.rate}, kesim anındaki oran)`,`−${money(inv.discount)}`],['Toplam',money(inv.total)],['Ödenen',money(paidAmount(inv))],['Kalan',money(remaining(inv))],['Durum',invoiceStatusView(inv)]].map(([l,v])=>`<div class="detail-row"><dt>${l}</dt><dd>${v}</dd></div>`).join('')}</dl>
      <div class="divider"></div><h3 class="small">Model bazında</h3><div class="table-wrap"><table><thead><tr><th>Model</th><th>İstek</th><th>Tutar</th></tr></thead><tbody>${byModel.map(([m,ls])=>`<tr><td>${escape(m.name)}</td><td class="mono">${num(ls.length)}</td><td class="mono">${money(ls.reduce((s,l)=>s+cost(l),0),4)}</td></tr>`).join('')||emptyRow(3,'Faturaya bağlı istek yok.')}</tbody></table></div>
      <div class="divider"></div><h3 class="small">Ödemeler</h3><div class="table-wrap"><table><thead><tr><th>Tarih</th><th>Tutar</th><th>Yöntem</th><th>Durum</th></tr></thead><tbody>${invoicePayments(inv).map(p=>`<tr><td class="muted">${fmtDate(p.at)} ${fmtTime(p.at).slice(0,5)}</td><td class="mono">${money(p.amount)}</td><td>${PAYMENT_METHODS[p.method]}</td><td><span class="status ${p.status==='success'?'':'error'}"><span class="dot"></span>${p.status==='success'?'Başarılı':'Başarısız'}</span></td></tr>`).join('')||emptyRow(4,'Henüz ödeme yok.')}</tbody></table></div>
      ${notice('Bu bir örnek faturadır; mali belge değildir. İndirim ve tutarlar fatura kesildiği andaki anlık görüntüdür; sonradan değişen indirim veya fiyatlar geçmiş faturayı değiştirmez.')}<div class="modal-actions"><button class="btn" data-action="close-modal">Kapat</button>${remaining(inv)>0?`<button class="btn primary" data-pay-invoice="${inv.id}">Öde</button>`:''}</div>`,true);
  }
  // A customer has at most one active subscription; discounts attach to it many-to-many.
  const activeSub = () => state.subscriptions.find(s=>s.customer===customer().id&&!s.endedAt);
  const subDiscounts = sub => state.subscriptionDiscounts.filter(x=>x.subscription===sub.id).map(x=>state.discounts.find(d=>d.id===x.discount));
  const discountState = d => { const t=Date.now(); return Date.parse(d.validFrom)>t?'upcoming':d.validTo&&Date.parse(d.validTo)<=t?'expired':'valid'; };
  const rateSum = list => Math.round(list.reduce((s,d)=>s+d.rate,0)*100)/100;
  const validRate = sub => rateSum(subDiscounts(sub).filter(d=>discountState(d)==='valid'));
  // Valid and upcoming discounts together may not exceed 100%.
  const fitsDiscountCap = (sub, extra) => rateSum([...subDiscounts(sub).filter(d=>discountState(d)!=='expired'),extra])<=100;
  const dateInput = (label, name, value='', required=true) => `<div class="form-field"><label for="field-${name}">${label}</label><input id="field-${name}" name="${name}" type="date" value="${value}" ${required?'required':''}></div>`;
  const ROLES = ['Yönetici','Geliştirici','Görüntüleyici'];
  const orgTeams = () => state.teams.filter(t=>t.organization===customer().id);
  const orgMembers = () => state.members.filter(m=>m.organization===customer().id);
  const teamName = id => state.teams.find(t=>t.id===id)?.name||'';
  const initials = name => name.split(/\s+/).slice(0,2).map(s=>s[0]).join('').toLocaleUpperCase('tr');
  const checkList = (legend, name, items, selected=[]) => `<fieldset class="form-field check-list"><legend>${legend}</legend>${items.length?items.map(([id,label])=>`<label class="compare-check"><input type="checkbox" name="${name}" value="${escape(id)}" ${selected.includes(id)?'checked':''}> ${escape(label)}</label>`).join(''):'<span class="muted small">Seçenek yok</span>'}</fieldset>`;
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
  // Billing periods are calendar months in Istanbul time.
  const currentPeriod = () => monthKey(Date.now());
  const shiftMonth = (key, delta) => { const [y,m]=key.split('-').map(Number), d=new Date(Date.UTC(y,m-1+delta,1)); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth()+1)}`; };
  const pct = n => '%'+n.toFixed(1).replace('.',',');
  const compact = n => n>=1e6?(n/1e6).toFixed(2).replace('.',',')+'M':n>=1e3?(n/1e3).toFixed(1).replace('.',',')+'K':String(n);
  const usage = logs => logs.reduce((u,l)=>{u.requests++;u.input+=l.input;u.output+=l.output;u.cache+=l.cache;u.cost+=cost(l);if(l.status==='error')u.errors++;if(l.status==='cancelled')u.cancelled++;return u;},{requests:0,input:0,output:0,cache:0,cost:0,errors:0,cancelled:0});
  const keyById = id => state.keys.find(k=>k.id===id);
  const activeKeys = projectId => state.keys.filter(k=>k.project===projectId&&!k.revokedAt);
  // The composer uses the selected key while it is active, otherwise the project's first active key.
  const currentKey = () => { const keys=activeKeys(state.project); return keys.find(k=>k.id===state.selectedKey[state.project])||keys[0]; };
  const keyUsage = id => { const used=state.logs.filter(l=>l.key===id); return {count:used.length,cost:used.reduce((s,l)=>s+cost(l),0),last:used.reduce((a,l)=>!a||l.createdAt>a?l.createdAt:a,null)}; };
  const demoNote = 'Demo çalışma alanı · Tüm fiyatlar ve kullanım verileri örnektir.';
  const providerMark = m => `<span class="provider-dot ${m.color}">${escape(m.letter)}</span>`;
  const visibleProjects = () => state.projects.filter(p=>p.customer===customer().id);
  const projectOptions = selected => visibleProjects().map(p=>`<option value="${escape(p.id)}" ${p.id===selected?'selected':''}>${escape(p.name)}</option>`).join('');
  const notice = text => `<div class="notice">${icon('info')}<span>${text || demoNote}</span></div>`;
  const emptyRow = (count, text='Sonuç bulunamadı. Filtreleri değiştirmeyi deneyin.') => `<tr><td class="empty-results" colspan="${count}">${text}</td></tr>`;
  const title = () => [...nav,...management].find(n=>n[0]===state.page)?.[2] || 'Çalışma alanı';
  function toast(text) { const el=$('#toast'); el.textContent=text; el.classList.add('show'); clearTimeout(toast.timer); toast.timer=setTimeout(()=>el.classList.remove('show'),3500); }
  function pageHeader(eyebrow, heading, description, action='') { return `<div class="page-header"><div><div class="eyebrow">${eyebrow}</div><h1>${heading}</h1><p>${description}</p></div>${action}</div>`; }
  function navItems(items) { return items.map(([id,ico,label])=>`<button class="nav-item ${state.page===id?'active':''}" data-page="${id}" ${state.page===id?'aria-current="page"':''}>${icon(ico)}<span>${label}</span>${id==='models'?`<span class="nav-count">${D.models.filter(isActiveModel).length}</span>`:''}</button>`).join(''); }
  function sidebar() {
    const sessions=state.sessions.filter(s=>s.project===state.project);
    return `<aside class="sidebar" aria-label="Ana menü"><a class="brand" href="#playground" aria-label="UKUŞ AI çalışma alanı"><span class="brand-symbol">${icon('terminal')}</span><span class="brand-word">ukuş<span>inference workspace</span></span></a>
      <button class="workspace-switch" data-action="account"><span class="workspace-icon">${isOrg()?'UK':'DK'}</span><span class="grow"><strong>${escape(customer().name)}</strong><small>${isOrg()?'Organizasyon':'Bireysel hesap'} <span style="color:#535d49">/</span> ${activeSub().plan}</small></span>${icon('down')}</button>
      <div class="sidebar-scroll"><nav class="nav" aria-label="Inference">${navItems(nav)}</nav>
      <section class="side-section"><div class="section-label">Yönetim</div><nav class="nav" aria-label="Hesap yönetimi">${navItems(management.filter(n=>n[0]!=='provider'&&(isOrg()||n[0]!=='organization')))}</nav></section>
      <section class="side-section"><div class="section-label">Sağlayıcı arayüzü</div><nav class="nav" aria-label="Sağlayıcı">${navItems(management.filter(n=>n[0]==='provider'))}</nav></section>
      <section class="side-section"><div class="section-label">Projeler <button class="icon-btn" data-action="new-project" aria-label="Proje oluştur">${icon('plus')}</button></div>${visibleProjects().map(p=>`<button class="project-item ${p.id===state.project?'selected':''}" data-project="${escape(p.id)}"><span class="project-dot ${p.color}"></span><span class="grow">${escape(p.name)}</span>${p.id===state.project?icon('chevron'):''}</button>`).join('')}</section>
      <section class="side-section"><div class="section-label">Oturumlar <button class="icon-btn" data-action="new-chat" aria-label="Yeni oturum">${icon('plus')}</button></div>${sessions.length?sessions.slice(0,4).map(s=>`<button class="session-item" data-session="${s.id}">${icon('chat')}<span>${escape(s.name)}</span></button>`).join(''):`<button class="session-item" data-action="new-chat">${icon('plus')}İlk oturumunu başlat</button>`}</section></div>
      <div class="side-bottom">${(()=>{const spent=usage(customerLogs().filter(l=>monthKey(l.createdAt)===currentPeriod())).cost,budget=customer().budget,next=shiftMonth(currentPeriod(),1);return `<div class="usage-title"><span>Aylık kullanım</span><span class="mono" data-sidebar-usage>${money(spent)} <span class="muted">/ ${money(budget,0)}</span></span></div><div class="usage-track"><div class="usage-fill" style="width:${Math.min(100,spent/budget*100)}%"></div></div><div class="usage-caption">Yeni dönem 1 ${MONTHS[Number(next.slice(5))-1]}</div>`;})()}<button class="user-button" data-action="account"><span class="avatar">DK</span><span class="grow"><strong>Demo Kullanıcı</strong><small>${isOrg()?'Workspace yöneticisi':'Bireysel hesap sahibi'}</small></span>${icon('settings')}</button></div></aside>`;
  }
  function render() {
    document.title=`UKUŞ AI · ${title()}`;
    $('#app').innerHTML=`<div class="mobile-scrim" data-action="close-sidebar"></div><div class="shell">${sidebar()}<div class="main-shell"><header class="topbar"><div class="breadcrumbs"><button class="icon-btn mobile-toggle" data-action="toggle-sidebar" aria-label="Menüyü aç">${icon('menu')}</button><span class="org-crumb">${escape(customer().name)}</span><span class="slash org-crumb">/</span><span>${state.page==='playground'?escape(project().name):'Konsol'}</span><span class="slash">/</span><strong>${title()}</strong></div><div class="top-actions">${themeButton()}<span class="demo-indicator"><span class="dot"></span>Demo çalışma alanı</span><button class="top-command" data-action="commands" aria-label="Komut menüsü"><span>Sayfa veya işlem ara</span><kbd>Ctrl K</kbd></button><button class="icon-btn help-button" data-action="help" aria-label="Yardım ve klavye kısayolları">${icon('help')}</button></div></header><main id="main" class="${state.page==='playground'?'workbench':'page'}" tabindex="-1">${renderPage()}</main></div><footer class="statusbar"><div class="row"><span class="row gap-sm"><span class="dot"></span>Yerel demo</span><span class="status-extra">${icon('folder')} ${escape(project().name)}</span></div><div class="row"><span class="status-extra">${icon('globe')} Veriler bu oturumda</span><span>UKUŞ AI <span style="color:#56624a">v0.1</span></span></div></footer></div>`;
    if(state.page==='playground' && state.tab==='chat') scrollChat();
    updateModelCount();
  }
  function renderPage(){
    if(state.page==='playground')return playground();
    const pages={overview,models,logs,keys,mcp,projects,organization,billing,provider};
    return `<div class="page-content">${pages[state.page]()}</div>`;
  }
  function playground() {
    const tabs=[['chat','terminal','Oturum'],['code','code','API örneği'],['trace','activity','Kayıtlar']];
    return `<section class="center"><div class="tabbar" role="tablist" aria-label="Çalışma alanı sekmeleri">${tabs.map(([id,ico,label])=>`<button class="tab ${state.tab===id?'active':''}" role="tab" aria-selected="${state.tab===id}" tabindex="${state.tab===id?0:-1}" data-tab="${id}">${icon(ico)}${label}${id==='trace'?`<span class="tab-count">${session()?.requests?.length || 0}</span>`:''}</button>`).join('')}<button class="icon-btn" data-action="new-chat" aria-label="Yeni sohbet" style="margin-left:auto;align-self:center">${icon('plus')}</button></div>${state.tab==='chat'?chatView():state.tab==='code'?codeView():traceView()}</section>${context()}`;
  }
  function suggestionsView() {
    return `<div class="suggestions">${[
      ['code','Kod yaz','Bir fikri çalışan koda dönüştür','Bir inference servisi için basit bir Python istemcisi örneği göster.'],
      ['spark','Model karşılaştır','İşine en uygun modeli bul','Kodlama için modelleri nasıl karşılaştırabilirim?'],
      ['book','Metin analiz et','Özetle, düzenle, anlam çıkar','Bir metin analizi uygulaması için nasıl bir akış kurmalıyım?'],
      ['plug','MCP araçlarını keşfet','MCP ile çalışma alanını genişlet','MCP bağlantıları nasıl çalışır?']
    ].map(([ico,heading,desc,prompt])=>`<button class="suggestion" data-prompt="${escape(prompt)}">${icon(ico)}<span><strong>${heading}</strong><small>${desc}</small></span><span class="suggestion-enter" aria-hidden="true">↵</span></button>`).join('')}</div>`;
  }
  function chatView() {
    const s = session();
    const hasMessages = Boolean(s?.messages.length);
    const connections = state.connections.filter(c => c.project === state.project && c.enabled).length;
    return `<div class="playground">${hasMessages
      ? `<div class="conversation" aria-label="Sohbet mesajları" aria-live="polite">${s.messages.map(messageView).join('')}</div>`
      : `<div class="empty-state"><h1>Bir fikirle başla.</h1><p>Yazmak, araştırmak ya da birlikte kod geliştirmek için bir model seç.</p><div class="start-context"><span><span class="dot"></span> Çalışmaya hazır</span><span>${model().context} bağlam</span><button type="button" data-page="mcp">${connections} MCP bağlantısı</button></div></div>`}
      <div class="composer-wrap"><form class="composer" id="chat-form">
        <label class="skip-link" for="prompt">Mesajınız</label>
        <textarea id="prompt" name="prompt" placeholder="Bir soru sor veya fikrini anlat…" ${sessionPending()?'disabled':''} required aria-label="Modele mesaj gönder">${escape(state.draft)}</textarea>
        <div class="composer-toolbar"><div class="row gap-sm"><button class="composer-model" type="button" data-action="select-model">${providerMark(model())}${escape(model().name)}${icon('down')}</button>${activeKeys(state.project).length?`<select id="composer-key" class="composer-key" aria-label="İstekte kullanılacak API anahtarı">${activeKeys(state.project).map(k=>`<option value="${k.id}" ${k===currentKey()?'selected':''}>${escape(k.name)}</option>`).join('')}</select>`:`<button type="button" class="tag composer-key-missing" data-page="keys">Etkin anahtar yok</button>`}<span class="tag mono" style="font-size:8px;color:var(--dim)">DEMO</span>${capacityChip()}</div>
          <div class="row gap-sm"><button class="icon-btn" type="button" data-page="mcp" title="MCP bağlantıları" aria-label="MCP bağlantılarını yönet">${icon('plug')}</button>${sessionPending()
            ? `<button type="button" class="send-btn" data-action="stop" aria-label="Yanıtı durdur">${icon('stop')}</button>`
            : `<button type="submit" class="send-btn" aria-label="Mesajı gönder">${icon('arrow')}</button>`}</div>
        </div>
      </form><div class="composer-caption"><span>Yanıtlar yerel olarak simüle edilir. Gerçek API çağrısı yapılmaz.</span><span><kbd>Enter</kbd> gönder <span style="margin:0 5px">·</span> <kbd>Shift + Enter</kbd> yeni satır</span></div></div>
      ${hasMessages ? '' : suggestionsView()}
    </div>`;
  }

  function messageView(m){
    return `<article class="message"><div class="message-avatar ${m.role==='assistant'?'assistant':''}">${m.role==='assistant'?icon('terminal'):'DK'}</div><div><div class="message-author">${m.role==='assistant'?escape(model(m.model).name):'Sen'}<small>${m.role==='assistant'?'YEREL DEMO YANITI':' '}</small></div><div class="message-content">${escape(m.content)}${m.streaming?'<span class="stream-cursor"></span>':''}</div>${m.stats?`<div class="message-footer"><span>${num(m.stats.input)} giriş</span><span>${num(m.stats.output)} çıkış</span><span>${m.stats.duration} ms</span><span>${money(cost(m.stats),5)}</span><button class="icon-btn" style="width:18px;height:18px" data-copy-message="${m.id}" aria-label="Yanıtı kopyala">${icon('copy')}</button></div>`:''}</div></article>`;
  }
  function context(){
    const m=model(), reqs=session()?.requests||[], input=reqs.reduce((s,l)=>s+l.input,0), output=reqs.reduce((s,l)=>s+l.output,0);
    const conns=state.connections.filter(c=>c.project===state.project&&c.enabled);
    return `<aside class="context" aria-label="Model ve oturum bilgileri"><div class="row between"><h2 class="context-title" style="margin:0">Model ve bağlam</h2>${icon('panel','muted')}</div><div class="context-model">${providerMark(m)}<div><strong>${escape(m.name)}</strong><small>${providerFor(m).name} <span class="muted">/</span> ${m.context} bağlam</small></div><span class="dot" style="margin-left:auto" title="Demo model"></span></div><button class="model-switch" data-action="select-model">Modeli değiştir ${icon('down')}</button><dl class="detail-list"><div class="detail-row"><dt>Bağlam penceresi</dt><dd>${m.context} token</dd></div><div class="detail-row"><dt>Örnek gecikme</dt><dd>${m.latency}</dd></div></dl><div class="context-prices"><div class="eyebrow">Örnek fiyatlar / 1M token</div>${[['Giriş',priceAt(m.id).input],['Çıkış',priceAt(m.id).output],['Cache hit',priceAt(m.id).cache]].map(([l,v])=>`<div class="detail-row"><dt>${l}</dt><dd>${money(v,3)}</dd></div>`).join('')}</div><button class="context-link" data-page="models">Tüm modelleri karşılaştır ${icon('external')}</button>
      <section class="context-section"><div class="row between"><h2 class="context-title" style="margin:0">Bağlı araçlar</h2><button class="icon-btn" data-page="mcp" aria-label="MCP bağlantılarını aç" style="width:20px;height:20px">${icon('plus')}</button></div>${conns.length?conns.map(c=>`<div class="connection-line"><span class="dot"></span>${icon(c.icon)}${escape(c.name)}<small>${c.tools} araç</small></div>`).join(''):'<p class="muted small" style="margin-top:15px">Bu projede etkin bağlantı yok.</p>'}<span class="muted" style="font-size:9px">Bağlantı durumları simülasyondur.</span></section>
      <section class="context-section"><h2 class="context-title">Oturum kullanımı</h2><div class="mini-usage"><div><strong>${num(input+output)}</strong><small>toplam token</small></div><div><strong>${money(reqs.reduce((s,r)=>s+cost(r),0),4)}</strong><small>tahmini maliyet</small></div></div><dl class="detail-list"><div class="detail-row"><dt>İstek sayısı</dt><dd>${reqs.length}</dd></div><div class="detail-row"><dt>Cache hit token</dt><dd>${num(reqs.reduce((s,r)=>s+r.cache,0))}</dd></div></dl></section>
      <div class="context-note">${icon('bolt')} Bir proje, birden fazla model.<br>Modelini oturum içinde değiştirebilir, aynı bağlamla devam edebilirsin.</div></aside>`;
  }
  function codeView(){
    return `<div class="tab-content"><div class="row between" style="margin-bottom:20px"><h2 style="margin:0">Uygulamana entegre et</h2><button class="btn" data-action="copy-code">${icon('copy')} Kopyala</button></div>${notice('Bu kod gelecekteki API entegrasyonu için bir arayüz örneğidir. Endpoint ve model kimliği temsilidir.')}<pre class="code-block" id="api-code">${escape(apiCode())}</pre><p class="muted small">API anahtarını sunucu ortam değişkenlerinde tut. Tarayıcı koduna gerçek bir anahtar ekleme.</p><button class="btn" data-page="keys">${icon('key')} Demo API anahtarlarını yönet</button></div>`;
  }
  function apiCode(){return `# ÖRNEK ENTEGRASYON — çalışan bir endpoint değildir\nfrom openai import OpenAI\nimport os\n\nclient = OpenAI(\n    api_key=os.environ["UKUS_API_KEY"],\n    base_url="https://api.example.com/v1"\n)\n\nresponse = client.chat.completions.create(\n    model="${model().version}",\n    messages=[\n        {"role": "user", "content": "Merhaba, UKUŞ!"}\n    ],\n    temperature=${state.temperature},\n    max_tokens=${state.maxTokens}\n)\n\nprint(response.choices[0].message.content)`;}
  function traceView(){const reqs=session()?.requests||[];return `<div class="tab-content"><h2>Oturumun istek geçmişi</h2><p class="muted small">Bu oturumda tamamlanan simüle inference istekleri.</p><div class="panel">${logsTable(reqs)}</div></div>`;}
  function overview(){
    const f=state.filters, months=[...new Set([currentPeriod(),...logMonths()])].sort().reverse();
    const scoped=customerLogs().filter(l=>f.overviewProject==='all'||l.project===f.overviewProject);
    const inPeriod=key=>scoped.filter(l=>key==='all'||monthKey(l.createdAt)===key);
    const logs=inPeriod(f.overviewMonth), u=usage(logs);
    const prevKey=f.overviewMonth==='all'?null:shiftMonth(f.overviewMonth,-1), prev=prevKey&&months.includes(prevKey)?usage(inPeriod(prevKey)):null;
    const cacheRate=u=>u.input?u.cache/u.input*100:0;
    const change=(cur,old)=>!prev?'':old?`${cur>=old?'+':'−'}${pct(Math.abs(cur/old-1)*100)}`:'';
    const stats=[
      ['Toplam istek',num(u.requests),'activity',change(u.requests,prev?.requests),`${num(u.errors)} hata · ${num(u.cancelled)} iptal`,'requests'],
      ['Token kullanımı',compact(u.input+u.output),'bolt',change(u.input+u.output,prev&&prev.input+prev.output),`${compact(u.input)} giriş + ${compact(u.output)} çıkış`,'tokens'],
      ['Toplam maliyet',money(u.cost),'card',change(u.cost,prev?.cost),'yalnızca başarılı istekler','cost'],
      ['Cache hit oranı',pct(cacheRate(u)),'server',prev?`${cacheRate(u)>=cacheRate(prev)?'+':'−'}${Math.abs(cacheRate(u)-cacheRate(prev)).toFixed(1).replace('.',',')} puan`:'',`${compact(u.cache)} cache token`,'cache']
    ];
    // Daily bars for a month, monthly bars for all time.
    let buckets;
    if(f.overviewMonth==='all') buckets=months.slice().reverse().map(k=>[MONTHS[Number(k.slice(5))-1].slice(0,3),monthLabel(k),logs.filter(l=>monthKey(l.createdAt)===k).length]);
    else { const [y,m]=f.overviewMonth.split('-').map(Number), days=new Date(Date.UTC(y,m,0)).getUTCDate(), counts=Array(days).fill(0);
      for(const l of logs) counts[ist(l.createdAt).getUTCDate()-1]++;
      buckets=counts.map((c,i)=>[String(i+1),`${i+1} ${MONTHS[m-1]}`,c]); }
    const peak=Math.max(1,...buckets.map(b=>b[2])), every=Math.ceil(buckets.length/8);
    const byModel=D.models.map(m=>[m,logs.filter(l=>l.model===m.id).reduce((s,l)=>s+l.input+l.output,0)]).filter(([,t])=>t>0).sort((a,b)=>b[1]-a[1]);
    const totalTokens=byModel.reduce((s,[,t])=>s+t,0);
    const byProject=visibleProjects().map(p=>[p,usage(logs.filter(l=>l.project===p.id))]).filter(([,pu])=>pu.requests||f.overviewProject==='all');
    const periodLabel=f.overviewMonth==='all'?'Tüm dönemler':monthLabel(f.overviewMonth);
    return `${pageHeader('KONSOL / GENEL BAKIŞ','Kullanım ve maliyetler','Kullanımını, maliyetlerini ve modellerini tek bakışta takip et.',`<span class="tag mono muted" data-overview-period>${periodLabel}${f.overviewProject==='all'?'':` · ${escape(project(f.overviewProject).name)}`}</span>`)}
      ${notice('Tüm göstergeler bu müşterinin inference kayıtlarından hesaplanır. Maliyete yalnızca başarılı istekler dahildir.')}
      <div class="filter-bar"><select id="overview-month" aria-label="Dönem">${months.map(k=>`<option value="${k}" ${f.overviewMonth===k?'selected':''}>${monthLabel(k)}${k===currentPeriod()?' (bu dönem)':''}</option>`).join('')}<option value="all" ${f.overviewMonth==='all'?'selected':''}>Tüm dönemler</option></select><select id="overview-project" aria-label="Proje"><option value="all">Tüm projeler</option>${projectOptions(f.overviewProject)}</select>${prev?`<span class="result-count">${monthLabel(prevKey)} ile karşılaştırılıyor</span>`:''}</div>
      <div class="stats">${stats.map(([l,v,i,a,foot,key])=>`<div class="stat" data-overview-stat="${key}"><div class="stat-label">${icon(i)}${l}</div><div class="stat-value">${v}</div><div class="stat-foot">${a?`<span>${a}</span>`:''}${foot}</div></div>`).join('')}</div>
      <div class="grid-two"><section class="panel"><div class="panel-head"><h2>Inference aktivitesi</h2><span class="tag muted">${f.overviewMonth==='all'?'Aylık':'Günlük'} istek sayısı</span></div><div class="panel-body"><div class="chart" role="img" aria-label="${periodLabel} için ${f.overviewMonth==='all'?'aylık':'günlük'} istek sayısı grafiği">${buckets.map(([short,long,c],i)=>`<div class="bar" style="height:${Math.max(c?4:1,c/peak*100)}%" title="${long}: ${num(c)} istek">${i%every===0?`<span>${short}</span>`:''}</div>`).join('')}</div><div class="row between muted small"><span><span class="dot" style="margin-right:6px"></span>En yoğun: ${num(Math.max(0,...buckets.map(b=>b[2])))} istek</span><span class="mono">${periodLabel}</span></div></div></section>
      <section class="panel"><div class="panel-head"><h2>Model dağılımı</h2><span class="muted small">Token bazında</span></div><div class="panel-body distribution" data-model-distribution>${byModel.length?byModel.map(([m,t])=>{const p=t/totalTokens*100;return `<div><div class="distribution-label"><div class="row gap-sm">${providerMark(m)}${escape(m.name)}</div><span>${pct(p)}</span></div><div class="usage-track"><div class="usage-fill" style="width:${p}%;opacity:${p/65+.3}"></div></div></div>`;}).join(''):'<p class="muted small">Bu dönemde kullanım yok.</p>'}</div></section></div>
      <section class="panel" style="margin-bottom:24px"><div class="panel-head"><h2>Proje bazında kullanım</h2><span class="muted small">${periodLabel}</span></div><div class="table-wrap"><table><thead><tr><th>Proje</th><th>İstek</th><th>Giriş / çıkış token</th><th>Cache hit</th><th>Hata</th><th>Maliyet</th></tr></thead><tbody>${byProject.map(([p,pu])=>`<tr data-project-usage="${escape(p.id)}"><td><div class="row"><span class="project-dot ${p.color}"></span>${escape(p.name)}</div></td><td class="mono">${num(pu.requests)}</td><td class="mono">${compact(pu.input)} <span class="muted">/</span> ${compact(pu.output)}</td><td class="mono">${compact(pu.cache)}</td><td class="mono">${num(pu.errors)}</td><td class="mono">${money(pu.cost)}</td></tr>`).join('')||emptyRow(6,'Bu dönemde kullanım yok.')}</tbody></table></div></section>
      <section class="panel"><div class="panel-head"><h2>Son inference istekleri</h2><button class="context-link" data-page="logs">Tüm kayıtlar ${icon('external')}</button></div>${logsTable(logs.slice(0,5))}</section>`;
  }
  function models(){
    return `${pageHeader('KEŞFET / MODELLER','Model kataloğu','Sağlayıcıları keşfet, fiyatları karşılaştır ve denemeye başla.')}<div class="notice">${icon('info')} Fiyatlar tasarım amaçlı örnektir; güncel sağlayıcı tarifelerini temsil etmez.</div><div class="filter-bar"><div class="search">${icon('search')}<input type="text" id="model-search" placeholder="Model veya özellik ara…" aria-label="Model ara" value="${escape(state.filters.modelSearch)}"></div><select id="provider-filter" aria-label="Sağlayıcı filtresi"><option value="all">Tüm sağlayıcılar</option>${[...new Set(D.models.map(m=>providerFor(m).name))].map(p=>`<option ${p===state.filters.provider?'selected':''}>${p}</option>`).join('')}</select><span class="result-count" id="model-count"></span></div><div class="model-grid" id="model-results">${modelCards()}</div><div id="compare-tray">${compareTray()}</div>`;
  }
  function filteredModels(){const q=state.filters.modelSearch.toLocaleLowerCase('tr');return D.models.filter(m=>isActiveModel(m)&&(state.filters.provider==='all'||providerFor(m).name===state.filters.provider)&&[m.name,providerFor(m).name,...m.tags].join(' ').toLocaleLowerCase('tr').includes(q));}
  function modelCards(){const items=filteredModels();return items.length?items.map(m=>`<article class="model-card"><div class="row">${providerMark(m)}<div><h2>${escape(m.name)}</h2><span class="muted small">${providerFor(m).name}</span></div><span class="tag mono muted" style="margin-left:auto">${m.context}</span></div><p class="desc">${m.desc}</p><div class="tags">${m.tags.map(t=>`<span class="tag">${t}</span>`).join('')}</div><dl class="detail-list">${[['Giriş / 1M token',priceAt(m.id).input],['Çıkış / 1M token',priceAt(m.id).output],['Cache hit / 1M token',priceAt(m.id).cache]].map(([l,p])=>`<div class="detail-row"><dt>${l}</dt><dd>${money(p,3)}</dd></div>`).join('')}<div class="detail-row"><dt>Fiyat dönemi</dt><dd><button class="table-action" data-price-history="${m.id}">${fmtDate(priceAt(m.id).validFrom)}’den beri</button></dd></div>${nextPrice(m.id)?`<div class="detail-row"><dt>Planlanan fiyat</dt><dd class="accent">${fmtDate(nextPrice(m.id).validFrom)} · ${money(nextPrice(m.id).input,3)} giriş</dd></div>`:''}<div class="detail-row"><dt>Sağlayıcı instance limiti</dt><dd>${num(providerFor(m).maxInstances)}</dd></div></dl><div class="model-card-footer"><label class="compare-check"><input type="checkbox" data-compare="${m.id}" ${state.compare.has(m.id)?'checked':''}> Karşılaştır</label><button class="btn" data-use-model="${m.id}">Dene ${icon('chevron')}</button></div></article>`).join(''):'<div class="panel empty-results" style="grid-column:1/-1">Aramanızla eşleşen model bulunamadı.</div>';}
  function compareTray(){return state.compare.size?`<div class="compare-footer"><span>${state.compare.size} model seçildi <span class="muted">/ en fazla 3</span></span><div class="row"><button class="context-link" data-action="clear-compare">Temizle</button><button class="btn primary" data-action="compare" ${state.compare.size<2?'disabled':''}>Modelleri karşılaştır ${icon('chevron')}</button></div></div>`:'';}
  function logsTable(items){return `<div class="table-wrap"><table><thead><tr><th>İstek / tarih</th><th>Model</th><th>Giriş / çıkış</th><th>Cache hit</th><th>Süre</th><th>Maliyet</th><th>Durum</th></tr></thead><tbody>${items.length?items.map(l=>`<tr><td><button class="table-action mono" data-log="${l.id}">${escape(l.id)}</button><div class="muted mono" style="font-size:9px;margin-top:6px">${fmtDate(l.createdAt)} ${fmtTime(l.createdAt)}</div></td><td><div class="row gap-sm">${providerMark(model(l.model))}${escape(model(l.model).name)}</div><small class="muted" style="display:block;margin-top:5px">${escape(project(l.project)?.name||'Proje')} · ${escape(keyById(l.key)?.name||'Anahtar yok')}</small></td><td class="mono">${num(l.input)} <span class="muted">/</span> ${num(l.output)}</td><td class="mono">${num(l.cache)}</td><td class="mono">${l.duration==null?'—':l.duration+' ms'}</td><td class="mono">${l.status==='running'?'—':money(cost(l),5)}</td><td>${statusView(l)}</td></tr>`).join(''):emptyRow(7)}</tbody></table></div>`;}
  function filteredLogs(){const f=state.filters,q=f.logSearch.toLocaleLowerCase('tr');return customerLogs().filter(l=>(f.logStatus==='all'||l.status===f.logStatus)&&(f.logProject==='all'||l.project===f.logProject)&&(f.logModel==='all'||l.model===f.logModel)&&(f.logMonth==='all'||monthKey(l.createdAt)===f.logMonth)&&`${l.id} ${model(l.model).name} ${project(l.project)?.name||''} ${keyById(l.key)?.name||''}`.toLocaleLowerCase('tr').includes(q));}
  function logs(){return `${pageHeader('GÖZLEMLE / İSTEK KAYITLARI','Inference kayıtları','Model, token, cache hit, süre ve maliyet detayları.',`<button class="btn" data-action="export-logs">${icon('download')} CSV indir</button>`)}${notice('İlk kayıtlar örnek veridir. Playground’daki demo istekler başladığı anda “Çalışıyor” olarak eklenir; yalnızca başarılı istekler ücretlendirilir.')}<div class="filter-bar"><div class="search">${icon('search')}<input id="log-search" type="text" aria-label="İstek kaydı ara" placeholder="İstek ID veya model ara…" value="${escape(state.filters.logSearch)}"></div><select id="log-project" aria-label="Proje filtresi"><option value="all">Tüm projeler</option>${projectOptions(state.filters.logProject)}</select><select id="log-model" aria-label="Model filtresi"><option value="all">Tüm modeller</option>${D.models.map(m=>`<option value="${m.id}" ${state.filters.logModel===m.id?'selected':''}>${escape(m.name)}</option>`).join('')}</select><select id="log-month" aria-label="Dönem filtresi"><option value="all">Tüm dönemler</option>${logMonths().map(k=>`<option value="${k}" ${state.filters.logMonth===k?'selected':''}>${monthLabel(k)}</option>`).join('')}</select><select id="log-status" aria-label="Durum filtresi"><option value="all">Tüm durumlar</option>${Object.entries(STATUS).map(([k,[label]])=>`<option value="${k}" ${state.filters.logStatus===k?'selected':''}>${label}</option>`).join('')}</select></div><section class="panel" id="log-results">${logsResult()}</section>`;}
  function logsResult(){const list=filteredLogs(),pages=Math.max(1,Math.ceil(list.length/LOG_PAGE_SIZE)),page=Math.min(state.filters.logPage,pages-1),from=page*LOG_PAGE_SIZE;state.filters.logPage=page;return `${logsTable(list.slice(from,from+LOG_PAGE_SIZE))}<div class="table-footer" data-log-total="${list.length}"><span>${list.length?`${from+1}–${Math.min(from+LOG_PAGE_SIZE,list.length)} / `:''}${num(list.length)} kayıt</span><div class="row gap-sm"><button class="btn" data-log-page="prev" ${page===0?'disabled':''}>Önceki</button><span class="mono">${page+1} / ${pages}</span><button class="btn" data-log-page="next" ${page>=pages-1?'disabled':''}>Sonraki</button></div></div>`;}
  function keys(){return `${pageHeader('BAĞLAN / API ANAHTARLARI','API anahtarları','Anahtarlarını proje bazında oluştur ve yönet.',`<button class="btn primary" data-action="new-key">${icon('plus')} Anahtar oluştur</button>`)}${notice('Bu ekrandaki anahtarlar yalnızca demo kimlikleridir; hiçbir servise erişim sağlamaz. Çalışma alanındaki her istek seçili anahtarla kaydedilir; iptal edilen anahtarla yeni istek başlatılamaz.')}<div class="panel"><div class="table-wrap"><table><thead><tr><th>Anahtar adı</th><th>Anahtar</th><th>Proje</th><th>Oluşturulma</th><th>Son kullanım</th><th>İstek</th><th>Maliyet</th><th>Durum</th><th>İşlem</th></tr></thead><tbody>${state.keys.filter(k=>visibleProjects().some(p=>p.id===k.project)).map(k=>{const u=keyUsage(k.id);return `<tr data-key-row="${k.id}"><td><div class="row">${icon('key')} ${escape(k.name)}</div></td><td class="mono">${escape(k.masked)}</td><td>${escape(project(k.project).name)}</td><td class="muted">${fmtDate(k.createdAt)}</td><td class="muted">${u.last?`${fmtDate(u.last)} ${fmtTime(u.last).slice(0,5)}`:'Hiç kullanılmadı'}</td><td class="mono" data-key-requests>${num(u.count)}</td><td class="mono">${money(u.cost)}</td><td><span class="status ${k.revokedAt?'error':''}"><span class="dot"></span>${k.revokedAt?`İptal edildi · ${fmtDate(k.revokedAt)}`:'Etkin'}</span></td><td><button class="table-action" data-revoke="${k.id}" ${k.revokedAt?'disabled':''}>İptal et</button></td></tr>`;}).join('')||emptyRow(9,'Henüz anahtar oluşturulmadı.')}</tbody></table></div></div><div class="grid-two" style="margin-top:24px"><section class="panel"><div class="panel-body"><h2>${icon('folder')} Projeye özel erişim</h2><p class="muted small" style="margin:0">Her anahtar bir projeye bağlıdır. Böylece inference kullanımını ve maliyetini doğru proje altında takip edebilirsin.</p></div></section><section class="panel"><div class="panel-body"><h2>${icon('key')} Anahtarını koru</h2><p class="muted small" style="margin:0">Gerçek entegrasyonda anahtarlar yalnızca oluşturulduğunda gösterilmeli ve sunucu tarafında kullanılmalıdır.</p></div></section></div>`;}
  function mcp(){const items=state.connections.filter(c=>c.project===state.project);return `${pageHeader('ARAÇLAR / Bağlı araçlar','MCP bağlantıları','Model Context Protocol ile projene araçlar ve bağlam ekle.',`<button class="btn primary" data-action="new-mcp">${icon('plus')} Bağlantı ekle</button>`)}${notice('Bağlantı ekleme ve açma/kapatma yerel simülasyondur. Uzak sunuculara bağlanılmaz.')}<div class="filter-bar"><span class="muted small">Proje</span><select id="mcp-project" aria-label="MCP projesi">${projectOptions(state.project)}</select><span class="result-count">${items.filter(c=>c.enabled).length} etkin bağlantı</span></div><div class="panel">${items.map(c=>`<article class="connection-card"><div class="connection-icon">${icon(c.icon)}</div><div class="grow"><h3>${escape(c.name)}</h3><p>${escape(c.desc)}</p><span class="mono">${escape(c.url)}</span></div><span class="tag muted mono">${c.tools} araç</span><div class="row"><span class="status ${c.enabled?'':'error'}">${c.enabled?'Demo etkin':'Kapalı'}</span><button class="switch ${c.enabled?'on':''}" role="switch" aria-checked="${c.enabled}" aria-label="${escape(c.name)} bağlantısını aç/kapat" data-toggle-mcp="${c.id}"><span></span></button><button class="table-action" data-edit-mcp="${c.id}">Düzenle</button><button class="table-action" data-delete-mcp="${c.id}">Sil</button></div></article>`).join('')||'<div class="empty-results">Bu projede bağlantı yok. İlk demo bağlantını ekle.</div>'}</div><section class="panel" style="margin-top:25px"><div class="panel-body"><div class="row" style="margin-bottom:15px">${icon('plug')}<h2 style="margin:0">Bir kez bağla. Her oturumda kullan.</h2></div><p class="muted small" style="max-width:670px;margin:0">MCP bağlantıları projeye aittir. Etkin araçlar, o projenin çalışma alanındaki bağlam panelinde görünür. Dokümantasyon, dosyalar ve kendi araçlarını aynı yerden yönetebilirsin.</p></div></section>`;}
  function projects(){return `${pageHeader('Yönetim / Projeler','Projelerin','API anahtarlarını, bağlantılarını ve kullanımını proje bazında düzenle.',`<button class="btn primary" data-action="new-project">${icon('plus')} Yeni proje</button>`)}${notice(`Projeler <strong>${escape(customer().name)}</strong> müşterisine aittir. ${isOrg()?'Kurumsal projeler takımlara atanabilir.':'Bireysel hesapta projeler takımsız, doğrudan hesabına bağlıdır.'}`)}<div class="project-grid">${visibleProjects().map(p=>`<article class="panel project-card"><div class="row between">${icon('folder')}<span class="tag muted">${!isOrg()?'Bireysel':p.teams.length?p.teams.map(teamName).map(escape).join(', '):'Takım atanmadı'}</span></div><h2>${escape(p.name)}</h2><p>${escape(p.desc)}</p><dl class="detail-list"><div class="detail-row"><dt>Sahip</dt><dd>${escape(customer().name)}</dd></div>${(()=>{const pu=usage(state.logs.filter(l=>l.project===p.id));return `<div class="detail-row"><dt>Toplam istek</dt><dd>${num(pu.requests)}</dd></div><div class="detail-row"><dt>Toplam maliyet</dt><dd>${money(pu.cost)}</dd></div>`;})()}<div class="detail-row"><dt>Etkin API anahtarı</dt><dd>${activeKeys(p.id).length}</dd></div></dl><button class="btn" style="width:100%" data-project="${escape(p.id)}">Çalışma alanını aç ${icon('chevron')}</button></article>`).join('')}</div>`;}
  function organization(){
    const teams=orgTeams(), members=orgMembers(), projects=visibleProjects();
    return `${pageHeader('Yönetim / ORGANİZASYON','Organizasyon','Organizasyonunu, takımlarını, projelerini ve üye rollerini yönet.',`<div class="row"><button class="btn" data-action="new-team">${icon('users')} Takım oluştur</button><button class="btn primary" data-action="new-member">${icon('plus')} Demo üye ekle</button></div>`)}${notice('Üyeler ve adresler örnektir. E-posta veya davet gönderilmez.')}
      <div class="grid-two"><div class="panel"><div class="panel-head"><h2 data-org-name>${escape(customer().name)}</h2><div class="row gap-sm"><span class="badge">Kurumsal</span><button class="table-action" data-action="edit-org">Adı düzenle</button></div></div><div class="panel-body"><dl class="detail-list"><div class="detail-row"><dt>Üyeler</dt><dd>${members.length}</dd></div><div class="detail-row"><dt>Takımlar</dt><dd>${teams.length}</dd></div><div class="detail-row"><dt>Projeler</dt><dd>${projects.length}</dd></div><div class="detail-row"><dt>Takımsız proje</dt><dd>${projects.filter(p=>!p.teams.length).length}</dd></div><div class="detail-row"><dt>Abonelik</dt><dd>${activeSub().plan}</dd></div></dl></div></div>
      <div class="panel"><div class="panel-head"><h2>Takımlar ve projeler</h2><span class="muted small">${teams.length} takım</span></div><div class="panel-body distribution">${teams.map(t=>`<div data-team="${t.id}"><div class="row between"><div class="row">${icon('users')}<strong style="font-size:12px;font-weight:500">${escape(t.name)}</strong></div><div class="row gap-sm"><span class="muted small">${members.filter(m=>m.teams.includes(t.id)).length} üye</span><button class="table-action" data-edit-team="${t.id}">Düzenle</button><button class="table-action" data-delete-team="${t.id}">Sil</button></div></div><p class="mono muted" style="font-size:10px;margin:10px 0 0">${projects.filter(p=>p.teams.includes(t.id)).map(p=>escape(p.name)).join(', ')||'Henüz proje yok'}</p></div>`).join('')||'<p class="muted small">Henüz takım yok. İlk takımını oluştur.</p>'}</div></div></div>
      <div class="panel"><div class="panel-head"><h2>Çalışma alanı üyeleri</h2><span class="muted small">${members.length} üye</span></div><div class="table-wrap"><table><thead><tr><th>Üye</th><th>Takımlar</th><th>Rol</th><th>İşlem</th></tr></thead><tbody>${members.map((m,i)=>`<tr data-member="${m.id}"><td><div class="row"><div class="member-avatar ${i%2?'violet':'mint'}">${escape(initials(m.name))}</div><div class="member-info">${escape(m.name)}<small>${escape(m.email)}</small></div></div></td><td><div class="row gap-sm" style="flex-wrap:wrap">${m.teams.map(id=>`<span class="tag">${escape(teamName(id))}</span>`).join('')||'<span class="muted small">Takım yok</span>'}</div></td><td><span class="tag muted">${m.role}</span></td><td><div class="row gap-sm"><button class="table-action" data-edit-member="${m.id}">Düzenle</button><button class="table-action" data-remove-member="${m.id}">Çıkar</button></div></td></tr>`).join('')}</tbody></table></div></div>`;
  }
  function billing(){
    const sub=activeSub(), attached=subDiscounts(sub), rate=validRate(sub), period=currentPeriod();
    const spent=usage(customerLogs().filter(l=>monthKey(l.createdAt)===period)).cost, discount=spent*rate/100, budget=customer().budget;
    const history=state.subscriptions.filter(s=>s.customer===customer().id).sort((a,b)=>b.startedAt.localeCompare(a.startedAt));
    return `${pageHeader('HESAP / FATURALANDIRMA','Abonelik ve faturalar','Aboneliğini, indirimlerini ve dönem faturalarını incele.')} ${notice('Abonelik ve ödeme adımları demo ön izlemesidir. Gerçek abonelik veya ödeme işlemi yapılmaz.')}
      <div class="panel billing-plan"><div class="row"><div class="plan-icon">${icon('bolt')}</div><div><h2>${sub.plan} <span class="badge">Etkin abonelik</span></h2><p>${escape(customer().name)} · ${isOrg()?'Kurumsal':'Bireysel'} müşteri · ${fmtDate(sub.startedAt)}’den beri</p></div></div><div><div class="plan-price">$0 <small>/ ay + kullanım</small></div></div><button class="btn" data-action="plans">Planı değiştir ${icon('chevron')}</button></div>
      <div class="grid-two"><section class="panel"><div class="panel-head"><h2>Bu dönem</h2><span class="muted small">${monthLabel(period)} · tahmini</span></div><div class="panel-body"><dl class="detail-list" data-period-estimate><div class="detail-row"><dt>Inference kullanımı</dt><dd>${money(spent)}</dd></div>${attached.filter(d=>discountState(d)==='valid').map(d=>`<div class="detail-row"><dt>${escape(d.name)} <span class="badge">%${d.rate}</span></dt><dd class="accent">−${money(spent*d.rate/100)}</dd></div>`).join('')}</dl><div class="divider"></div><div class="row between"><span>Tahmini toplam</span><strong class="mono" style="font-size:24px;font-weight:400" data-period-total>${money(spent-discount)}</strong></div><p class="muted small" style="margin:16px 0 0">Giriş, çıkış ve cache hit ayrı fiyatlandırılır; yalnızca başarılı istekler ücretlenir. Geçerli indirimler toplanarak uygulanır.</p></div></section>
      <section class="panel"><div class="panel-head"><h2>Aylık bütçe</h2></div><div class="panel-body"><div class="row between" style="margin-bottom:17px"><strong class="mono" style="font-size:24px;font-weight:400">${money(spent)}</strong><span class="muted small">/ ${money(budget)}</span></div><div class="usage-track" style="height:6px"><div class="usage-fill" style="width:${Math.min(100,spent/budget*100)}%"></div></div><p class="muted small" style="margin:15px 0 0">Bütçenin ${pct(spent/budget*100)}’si kullanıldı.<br>Sonraki dönem: 1 ${monthLabel(shiftMonth(period,1))}</p></div></section></div>
      <section class="panel" style="margin-bottom:24px"><div class="panel-head"><h2>Abonelik indirimleri</h2><div class="row gap-sm"><span class="tag mono" data-discount-total>Geçerli toplam %${rate}</span><button class="btn" data-action="attach-discount">${icon('plus')} İndirim ata</button><button class="btn" data-action="new-discount">İndirim tanımla</button></div></div><div class="table-wrap"><table id="discount-table"><thead><tr><th>İndirim</th><th>Oran</th><th>Geçerlilik</th><th>Durum</th><th>İşlem</th></tr></thead><tbody>${attached.map(d=>`<tr data-discount="${d.id}"><td>${escape(d.name)}</td><td class="mono">%${d.rate}</td><td class="muted small">${fmtDate(d.validFrom)} – ${d.validTo?fmtDate(d.validTo):'süresiz'}</td><td>${{valid:'<span class="status"><span class="dot"></span>Geçerli</span>',expired:'<span class="status muted"><span class="dot"></span>Süresi doldu</span>',upcoming:'<span class="status warn"><span class="dot"></span>Başlamadı</span>'}[discountState(d)]}</td><td><button class="table-action" data-detach-discount="${d.id}">Kaldır</button></td></tr>`).join('')||emptyRow(5,'Bu aboneliğe tanımlı indirim yok.')}</tbody></table></div><div class="table-footer"><span>Geçerli indirimlerin toplamı %100’ü geçemez.</span><span class="mono">Abonelik ${escape(sub.id)}</span></div></section>
      <section class="panel" style="margin-bottom:24px"><div class="panel-head"><h2>Abonelik geçmişi</h2><span class="muted small">Aynı anda tek etkin abonelik</span></div><div class="table-wrap"><table id="subscription-table"><thead><tr><th>Plan</th><th>Başlangıç</th><th>Bitiş</th><th>Durum</th></tr></thead><tbody>${history.map(s=>`<tr><td>${s.plan}</td><td class="muted">${fmtDate(s.startedAt)}</td><td class="muted">${s.endedAt?fmtDate(s.endedAt):'—'}</td><td><span class="status ${s.endedAt?'muted':''}"><span class="dot"></span>${s.endedAt?'Sona erdi':'Etkin'}</span></td></tr>`).join('')}</tbody></table></div></section>
      ${invoicesPanel()}`;
  }
  function invoicesPanel(){
    const invoices=state.invoices.filter(i=>i.customer===customer().id).sort((a,b)=>b.period.localeCompare(a.period));
    const open=customerLogs().filter(l=>l.status==='success'&&!l.invoice), payments=state.payments.filter(p=>invoices.some(i=>i.id===p.invoice)).sort((a,b)=>b.at.localeCompare(a.at));
    const due=cents(invoices.reduce((s,i)=>s+remaining(i),0));
    return `<div class="panel" style="margin-bottom:24px"><div class="panel-head"><h2>Faturalar</h2><span class="tag mono ${due>0?'':'muted'}" data-amount-due>Ödenecek ${money(due)}</span></div><div class="table-wrap"><table id="invoice-table"><thead><tr><th>Fatura no</th><th>Dönem</th><th>İstek</th><th>Ara toplam</th><th>İndirim</th><th>Toplam</th><th>Ödenen</th><th>Durum</th><th>İşlem</th></tr></thead><tbody>${invoices.map(i=>`<tr data-invoice-row="${i.id}"><td class="mono">${i.id}</td><td>${monthLabel(i.period)}</td><td class="mono">${num(i.requests)}</td><td class="mono">${money(i.subtotal)}</td><td class="mono">${i.rate?`−${money(i.discount)} <span class="muted">(%${i.rate})</span>`:'—'}</td><td class="mono">${money(i.total)}</td><td class="mono">${money(paidAmount(i))}</td><td>${invoiceStatusView(i)}</td><td><div class="row gap-sm"><button class="table-action" data-invoice="${i.id}">İncele ${icon('external')}</button>${remaining(i)>0?`<button class="table-action" data-pay-invoice="${i.id}">Öde</button>`:''}</div></td></tr>`).join('')||emptyRow(9,'Henüz kesilmiş fatura yok.')}</tbody></table></div><div class="table-footer"><span>${monthLabel(currentPeriod())} açık dönem: ${num(open.length)} faturalanmamış istek, ${money(usage(open).cost)} · fatura dönem sonunda kesilir.</span><span class="mono">USD</span></div></div>
      <div class="panel"><div class="panel-head"><h2>Ödeme geçmişi</h2><span class="muted small">${payments.length} işlem</span></div><div class="table-wrap"><table id="payment-table"><thead><tr><th>Tarih</th><th>Fatura</th><th>Tutar</th><th>Yöntem</th><th>Referans</th><th>Durum</th></tr></thead><tbody>${payments.map(p=>`<tr><td class="muted">${fmtDate(p.at)} ${fmtTime(p.at).slice(0,5)}</td><td class="mono">${p.invoice}</td><td class="mono">${money(p.amount)}</td><td>${PAYMENT_METHODS[p.method]}</td><td class="mono muted">${escape(p.reference)}</td><td><span class="status ${p.status==='success'?'':'error'}"><span class="dot"></span>${p.status==='success'?'Başarılı':'Başarısız'}</span></td></tr>`).join('')||emptyRow(6,'Henüz ödeme yok.')}</tbody></table></div></div>`;
  }
  function provider() {
    const p = getProvider(state.managedProvider);
    const supplied = D.models.filter(m => m.providerId === p.id);
    const active = activeInstances(p.id), available = p.maxInstances - active;
    // Providers see aggregate usage of their models across all customers, without customer or project details.
    const f = state.filters, months = [...new Set([currentPeriod(),...state.logs.map(l=>monthKey(l.createdAt))])].sort().reverse();
    const logs = state.logs.filter(l=>supplied.some(m=>m.id===l.model)&&(f.providerMonth==='all'||monthKey(l.createdAt)===f.providerMonth));
    const total = usage(logs), success = logs.filter(l=>l.status==='success').length, finished = logs.filter(l=>l.status!=='running').length;
    const successRate = list => { const done=list.filter(l=>l.status!=='running'); return done.length?pct(done.filter(l=>l.status==='success').length/done.length*100):'—'; };
    return `${pageHeader('Sağlayıcı / Yönetim','Sağlayıcı paneli','Modellerini, fiyat dönemlerini, kullanım istatistiklerini ve ortak instance kapasiteni yönet.',
      `<div class="provider-controls"><label class="muted small" for="managed-provider">Sağlayıcı</label><select id="managed-provider" aria-label="Yönetilen sağlayıcı">${state.providers.map(item=>`<option value="${item.id}" ${item.id===p.id?'selected':''}>${escape(item.name)}</option>`).join('')}</select><button class="btn" data-action="new-provider">${icon('plus')} Sağlayıcı ekle</button><button class="btn primary" data-action="provider-add">${icon('plus')} Model ekle</button></div>`)}
      ${notice('Bu panel model sağlayıcısının görünümüdür: kullanım tüm müşterilerin toplamıdır, müşteri veya proje bilgisi gösterilmez. Kapasiteler demo hizmetine aittir; gerçek sağlayıcıların limitlerini temsil etmez.')}
      <section class="panel" style="margin-bottom:24px"><div class="panel-head"><h2 data-provider-name>${escape(p.name)}</h2><div class="row gap-sm"><span class="muted small mono" data-provider-email>${escape(p.email)}</span><button class="table-action" data-action="edit-provider">Bilgileri düzenle</button></div></div></section>
      <div class="stats">${[
        ['Model sayısı',supplied.length,`${supplied.filter(isActiveModel).length} yayında · bu sağlayıcıya bağlı`],
        ['Maks. eşzamanlı instance',p.maxInstances,'Tüm modellerin ortak üst sınırı'],
        ['Aktif instance',active,'Devam eden demo istekleri'],
        ['Kullanılabilir instance',available,'Yeni istekler için boş kapasite']
      ].map(([label,value,caption],i)=>`<div class="stat" data-provider-stat="${['models','max','active','available'][i]}"><div class="stat-label">${label}</div><div class="stat-value">${num(value)}</div><div class="stat-foot">${caption}</div></div>`).join('')}</div>
      <section class="panel provider-capacity"><div class="panel-head"><h2>${escape(p.name)} kapasitesi</h2><button class="btn" data-edit-capacity="${p.id}">${icon('settings')} Kapasiteyi düzenle</button></div><div class="panel-body"><div class="row between"><span class="muted small">1 aktif istek = 1 instance. Bu sağlayıcıya bağlı tüm modeller ortak kapasiteyi kullanır.</span><strong class="mono" data-provider-usage>${active} / ${p.maxInstances}</strong></div><div class="usage-track" role="progressbar" aria-label="Sağlayıcı instance kullanımı" aria-valuemin="0" aria-valuemax="${p.maxInstances}" aria-valuenow="${active}"><div class="usage-fill" style="width:${100*active/p.maxInstances}%"></div></div></div></section>
      <section class="panel" style="margin-bottom:24px"><div class="panel-head"><h2>Kullanım istatistikleri</h2><select id="provider-month" aria-label="İstatistik dönemi" style="width:auto;flex:0 0 auto">${months.map(k=>`<option value="${k}" ${f.providerMonth===k?'selected':''}>${monthLabel(k)}</option>`).join('')}<option value="all" ${f.providerMonth==='all'?'selected':''}>Tüm dönemler</option></select></div>
        <div class="stats" style="margin:0;border:0;border-radius:0;border-bottom:1px solid var(--border)">${[
          ['İstek',num(total.requests),`${num(total.errors)} hata · ${num(total.cancelled)} iptal`,'requests'],
          ['Başarı oranı',finished?pct(success/finished*100):'—','tamamlanan istekler','success'],
          ['Token',compact(total.input+total.output),`${compact(total.cache)} cache hit`,'tokens'],
          ['Gelir',money(total.cost),'yalnızca başarılı istekler','revenue']
        ].map(([label,value,caption,key])=>`<div class="stat" data-provider-usage-stat="${key}"><div class="stat-label">${label}</div><div class="stat-value">${value}</div><div class="stat-foot">${caption}</div></div>`).join('')}</div>
        <div class="table-wrap"><table id="provider-usage-table"><thead><tr><th>Model</th><th>İstek</th><th>Başarı</th><th>Giriş / çıkış</th><th>Cache hit</th><th>Gelir</th></tr></thead><tbody>${supplied.map(m=>{const ml=logs.filter(l=>l.model===m.id),u=usage(ml);return `<tr data-model-usage="${m.id}"><td><div class="row">${providerMark(m)}${escape(m.name)}</div></td><td class="mono">${num(u.requests)}</td><td class="mono">${successRate(ml)}</td><td class="mono">${compact(u.input)} <span class="muted">/</span> ${compact(u.output)}</td><td class="mono">${compact(u.cache)}</td><td class="mono">${money(u.cost)}</td></tr>`;}).join('')||emptyRow(6,'Bu sağlayıcıya henüz model eklenmedi.')}</tbody></table></div></section>
      <section class="panel"><div class="panel-head"><h2>Model fiyatlandırmaları</h2><span class="muted small">USD / 1M token</span></div><div class="table-wrap"><table id="price-table"><thead><tr><th>Model</th><th>Giriş</th><th>Çıkış</th><th>Cache hit</th><th>Geçerlilik</th><th>Ortak instance limiti</th><th>İşlem</th></tr></thead><tbody>${supplied.map(m=>{const pr=priceAt(m.id),next=nextPrice(m.id);return `<tr><td><div class="row">${providerMark(m)}<div>${escape(m.name)}<div class="muted small" style="margin-top:4px">${isActiveModel(m)?escape(p.name):'<span class="status muted"><span class="dot"></span>Yayında değil</span>'}</div></div></div></td><td class="mono">${money(pr.input,3)}</td><td class="mono">${money(pr.output,3)}</td><td class="mono">${money(pr.cache,3)}</td><td class="muted small">${fmtDate(pr.validFrom)}’den beri${next?`<div class="accent" style="margin-top:4px">Planlandı: ${fmtDate(next.validFrom)}</div>`:''}</td><td>${capacityChip(m)}</td><td><div class="row gap-sm"><button class="table-action" data-edit-price="${m.id}">Yeni fiyat dönemi</button><button class="table-action" data-price-history="${m.id}">Geçmiş (${pricePeriods(m.id).length})</button><button class="table-action" data-toggle-model="${m.id}">${isActiveModel(m)?'Yayından kaldır':'Yayına al'}</button></div></td></tr>`;}).join('')||emptyRow(7,'Bu sağlayıcıya henüz model eklenmedi.')}</tbody></table></div></section>
      <section class="panel" style="margin-top:24px"><div class="panel-body"><h2>${icon('clock')} İstek ve kapasite ilişkisi</h2><p class="muted small" style="margin:0">Her demo istek, modelin sağlayıcısından bir instance kullanır. Kapasite doluyken yeni istek başlatılmaz; mevcut istek tamamlandığında veya durdurulduğunda instance serbest kalır. Farklı oturumlar ve projeler aynı sağlayıcının kapasitesini paylaşır. Diğer sağlayıcıların kapasitesi bağımsızdır. Yayından kaldırılan model yeni isteklerde kullanılamaz; geçmiş kayıtları ve sağlayıcısı değişmez.</p></div></section>`;
  }
  function providerModal(p){openModal(p?'Sağlayıcı bilgileri':'Sağlayıcı ekle',`<p>${p?'Sağlayıcının adı ve iletişim e-postası.':'Yeni sağlayıcı kendi bağımsız instance kapasitesiyle eklenir.'}</p><form data-form="provider" ${p?`data-edit-id="${p.id}"`:''}>${field('Sağlayıcı adı','name','ör. Cohere','text',p?`value="${escape(p.name)}"`:'')}${field('İletişim e-postası','email','provider@example.com','email',p?`value="${escape(p.email)}"`:'')}${p?'':field('Maksimum eşzamanlı instance','maxInstances','','number','min="1" step="1" value="2"')}${actions(p?'Kaydet':'Sağlayıcı ekle')}</form>`);}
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

  function navigate(page){if(![...nav,...management].some(n=>n[0]===page))page='playground';if(page==='organization'&&state.account==='individual')page='projects';state.page=page;history.replaceState(null,'',`#${page}`);render();}
  function openModal(heading, body, wide=false){const el=$('#modal');el.style.width=wide?'680px':'530px';el.innerHTML=`<div class="modal-head"><h2 id="modal-title">${heading}</h2><button class="icon-btn" data-action="close-modal" aria-label="Pencereyi kapat">${icon('close')}</button></div><div class="modal-body">${body}</div>`;if(!el.open)el.showModal();}
  const closeModal=()=>$('#modal').close();
  const field=(label,name,placeholder='',type='text',extra='')=>`<div class="form-field"><label for="field-${name}">${label}</label><input id="field-${name}" name="${name}" type="${type}" placeholder="${placeholder}" required maxlength="100" ${extra}></div>`;
  const actions=(label='Oluştur')=>`<div class="modal-actions"><button class="btn ghost" type="button" data-action="close-modal">Vazgeç</button><button class="btn primary" type="submit">${label}</button></div>`;
  function chooseModel(){openModal('Modelini seç',`<p>Model değiştirirken oturum bağlamın korunur. Fiyatlar örnektir.</p>${D.models.filter(isActiveModel).map(m=>`<button class="modal-model ${m.id===state.model?'selected':''}" data-select-model="${m.id}">${providerMark(m)}<div class="grow"><strong>${escape(m.name)}</strong><small>${providerFor(m).name} · ${m.context} bağlam · ${providerFor(m).maxInstances} instance</small></div><small>${money(priceAt(m.id).input,3)} giriş / 1M</small>${m.id===state.model?icon('check'):''}</button>`).join('')}<div class="divider"></div><div class="settings-row"><label for="temperature">Temperature</label><div class="row"><input id="temperature" type="range" min="0" max="2" step="0.1" value="${state.temperature}"><output for="temperature">${state.temperature}</output></div></div><div class="settings-row"><label for="max-tokens">Maksimum çıkış token</label><select id="max-tokens" style="width:110px">${[512,1024,2048,4096].map(t=>`<option ${state.maxTokens===t?'selected':''}>${t}</option>`).join('')}</select></div>`);}
  function formModal(kind, item){
    if(kind==='project')openModal('Yeni proje',`<p>Her proje kendi anahtarlarını, MCP bağlantılarını ve oturumlarını içerir.</p><form data-form="project">${field('Proje adı','name','ör. customer-assistant','text','pattern="[a-zA-Z0-9_-]{2,40}" minlength="2"')}<div class="form-field"><label for="field-desc">Açıklama</label><input id="field-desc" name="desc" type="text" maxlength="160" placeholder="Bu projede ne inşa ediyorsun?"></div>${isOrg()?checkList('Takımlar (birden fazla seçilebilir)','teams',orgTeams().map(t=>[t.id,t.name]),orgTeams().slice(0,1).map(t=>t.id)):`<p class="muted small">Proje, bireysel hesabına (${escape(customer().name)}) takımsız olarak bağlanır.</p>`}${actions('Proje oluştur')}</form>`);
    if(kind==='key')openModal('Demo API anahtarı oluştur',`<p>Oluşturulan anahtar yalnızca arayüz demosu içindir ve erişim yetkisi sağlamaz.</p><form data-form="key">${field('Anahtar adı','name','ör. development-key')}<div class="form-field"><label for="field-project">Proje</label><select id="field-project" name="project">${projectOptions(state.project)}</select></div>${actions('Demo anahtar oluştur')}</form>`);
    if(kind==='mcp')openModal(item?'MCP bağlantısını düzenle':'MCP bağlantısı ekle',`<p>${item?'Bağlantının adını, sunucu adresini veya projesini değiştir.':'Bir sunucu tanımı ekle.'} Bu prototipte bağlantı testi ve uzak erişim yapılmaz.</p><form data-form="mcp" ${item?`data-edit-id="${item.id}"`:''}>${field('Bağlantı adı','name','ör. Project docs','text',item?`value="${escape(item.name)}"`:'')}${field('Sunucu URL','url','https://docs.example.com/mcp','url',item?`value="${escape(item.url)}"`:'')}<p class="muted small" style="margin-top:-8px">Kullanıcı adı, parola, token veya API anahtarı URL’ye gömülemez; kimlik bilgileri ayrı ve gizli tutulmalıdır. Yerel geliştirme dışında yalnızca HTTPS kabul edilir.</p><div class="form-field"><label for="field-project">Proje</label><select id="field-project" name="project">${projectOptions(item?.project||state.project)}</select></div>${actions(item?'Değişiklikleri kaydet':'Demo bağlantı ekle')}</form>`);
    if(kind==='member')openModal(item?'Üyeyi düzenle':'Demo üye ekle',`<p>${item?`${escape(item.name)} · ${escape(item.email)}`:'Organizasyon yönetimini denemek için bir üye tanımı ekle. Davet e-postası gönderilmez.'}</p><form data-form="member" ${item?`data-edit-id="${item.id}"`:''}>${item?'':field('Ad soyad','name','Demo Üye')+field('Demo e-posta','email','member@example.com','email')}<div class="form-field"><label for="field-role">Rol</label><select id="field-role" name="role">${ROLES.map(r=>`<option ${(item?.role||'Geliştirici')===r?'selected':''}>${r}</option>`).join('')}</select></div>${checkList('Takımlar (birden fazla seçilebilir)','teams',orgTeams().map(t=>[t.id,t.name]),item?.teams||[])}${actions(item?'Değişiklikleri kaydet':'Demo üye ekle')}</form>`);
  }
  function teamModal(team){openModal(team?'Takımı düzenle':'Takım oluştur',`<p>Bir üye birden fazla takımda, bir takım birden fazla projede olabilir.</p><form data-form="team" ${team?`data-edit-id="${team.id}"`:''}>${field('Takım adı','name','ör. Ürün','text',team?`value="${escape(team.name)}"`:'')}${checkList('Üyeler','members',orgMembers().map(m=>[m.id,m.name]),team?orgMembers().filter(m=>m.teams.includes(team.id)).map(m=>m.id):[])}${checkList('Projeler','projects',visibleProjects().map(p=>[p.id,p.name]),team?visibleProjects().filter(p=>p.teams.includes(team.id)).map(p=>p.id):[])}${actions(team?'Değişiklikleri kaydet':'Takım oluştur')}</form>`);}
  function logDetail(id){const l=state.logs.find(l=>l.id===id);if(!l)return;const m=model(l.model),price=priceById(l.priceId);openModal('Inference isteği',`<p class="mono">${escape(l.id)} · ${fmtDate(l.createdAt)} ${fmtTime(l.createdAt)}</p><dl class="detail-list">${[['Proje',escape(project(l.project).name)],['API anahtarı',l.key?`${escape(keyById(l.key).name)} <span class="muted mono">${escape(keyById(l.key).masked)}</span>`:'—'],['Model',escape(m.name)],['Sağlayıcı',providerFor(m).name],...(l.maxInstancesAtRequest?[['İstekte eşzamanlı limit',num(l.maxInstancesAtRequest)]]:[]),['Durum',STATUS[l.status][0]],['Başlangıç',`${fmtDate(l.createdAt)} ${fmtTime(l.createdAt)}`],['Bitiş',l.finishedAt?`${fmtDate(l.finishedAt)} ${fmtTime(l.finishedAt)}`:l.status==='running'?'Devam ediyor':'—'],['Giriş token',num(l.input)],['Çıkış token',num(l.output)],['Cache hit token',num(l.cache)],['İşlem süresi',l.duration==null?'—':l.duration+' ms'],['Fiyat dönemi',`${fmtDate(price.validFrom)}’den itibaren <span class="muted mono">${escape(price.id)}</span>`],['Fatura',l.invoice?`<span class="mono">${escape(l.invoice)}</span>`:l.status==='success'?'Henüz faturalanmadı':'Ücretlendirilmez'],['Toplam maliyet',money(cost(l),6)]].map(([k,v])=>`<div class="detail-row"><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl><div class="divider"></div><p class="muted small">Giriş token toplamına cache token dahildir. Cache hit token’ları ayrı fiyatlandırılır.</p><pre class="code-block">(${l.input} − ${l.cache}) × ${price.input} / 1M\n+ ${l.output} × ${price.output} / 1M\n+ ${l.cache} × ${price.cache} / 1M\n= ${money(cost(l),6)}</pre>${l.status==='error'?notice('Örnek hata: sağlayıcı yanıtı zaman aşımına uğradı. Hatalı istekler ücretlendirilmez; maliyet 0.'):l.status==='cancelled'?notice('İstek kullanıcı tarafından iptal edildi. İptal edilen istekler ücretlendirilmez; maliyet 0.'):l.status==='running'?notice('İstek devam ediyor. Maliyet istek tamamlandığında hesaplanır.'):''}`);}
  function commands(){openModal('Nereye gitmek istersin?',`<div class="search command-input">${icon('search')}<input type="text" id="command-search" placeholder="Sayfa veya işlem ara…" aria-label="Komut ara" autofocus></div><div id="command-results">${commandResults('')}</div>`);}
  function commandResults(q){return [...nav,...management].filter(n=>(isOrg()||n[0]!=='organization')&&n[2].toLocaleLowerCase('tr').includes(q.toLocaleLowerCase('tr'))).map(([id,i,t])=>`<button class="command-result" data-command-page="${id}">${icon(i)}${t}${icon('chevron','muted')}</button>`).join('')||'<p class="muted small">Komut bulunamadı.</p>';}
  function scrollChat(){const c=$('.conversation');if(c)c.scrollTop=c.scrollHeight;}
  function newChat(){state.currentSession=null;state.draft='';state.tab='chat';navigate('playground');setTimeout(()=>$('#prompt')?.focus(),0);}
  function demoAnswer(prompt){const q=prompt.toLocaleLowerCase('tr');
    if(q.includes('mcp'))return 'MCP, modellerin araçlara ve ek bağlama standart bir arayüzle erişmesini sağlar.\n\n1. Sol menüden MCP bağlantıları ekranını aç.\n2. Projeni seç ve bir bağlantı adı ile sunucu URL’si ekle.\n3. Bağlantıyı etkinleştir; çalışma alanının sağ panelinde görünecektir.\n\nBu demo bağlantıyı yalnızca arayüzde tanımlar. Gerçek bir MCP sunucusuna istek gönderilmez.';
    if(q.includes('karşılaştır')||q.includes('model'))return 'Model seçimini üç ölçüte göre değerlendirebilirsin:\n\n• Kalite: Kendi görevlerini temsil eden aynı istemleri her modelde dene.\n• Gecikme: İlk token süresini ve toplam yanıt süresini ölç.\n• Maliyet: Giriş, çıkış ve cache hit token fiyatlarını birlikte hesapla.\n\nModeller ekranında en fazla üç modeli seçerek bağlam ve örnek fiyatlarını yan yana görebilirsin. Ardından “Dene” ile bu çalışma alanında model değiştirebilirsin.\n\nBu metin hazır bir demo yanıtıdır; model tarafından üretilmemiştir.';
    if(q.includes('python')||q.includes('kod'))return 'Bir inference istemcisi için istek akışını basit tutabilirsin:\n\n  import os\n  from openai import OpenAI\n\n  client = OpenAI(\n      api_key=os.environ["UKUS_API_KEY"],\n      base_url="https://api.example.com/v1"\n  )\n\n  # Endpoint ve model adı temsilidir.\n  # Çalışan API entegrasyonu sonradan eklenecek.\n\n“API örneği” sekmesinde seçtiğin model için daha ayrıntılı bir istek şablonu var. Anahtarları sunucu ortam değişkenlerinde saklayabilir, istekleri proje bazında takip edebilirsin.\n\nBu hazır örnek yanıt yerel olarak gösteriliyor; kod çalıştırılmadı.';
    if(q.includes('metin')||q.includes('analiz'))return 'Metin analizi için şöyle bir akış tasarlayabilirsin:\n\n1. Amaç belirle: özetleme, sınıflandırma veya bilgi çıkarma.\n2. Sisteme çıktı biçimini ve beklentilerini açıkça ver.\n3. Uzun metinleri modelin bağlam sınırına göre parçalara ayır.\n4. Aynı bağlam tekrar kullanılıyorsa cache hit maliyetini izle.\n5. İstek kayıtlarından token sayısını, süreyi ve maliyeti karşılaştır.\n\nBu prototip metnin içeriğini analiz etmez. Görüntülediğin yanıt, arayüz akışını göstermek için hazırlanmış bir demo örneğidir.';
    return 'Mesajını aldım. Bu çalışma alanı, UKUŞ AI inference deneyimini gösteren yerel bir prototip.\n\nBurada bir model seçebilir, proje değiştirebilir ve demo sohbet akışını deneyebilirsin. Token ve maliyet göstergeleri her tamamlanan örnek istekte güncellenir. İstek detayları “İstek kayıtları” ekranına eklenir.\n\nBu yanıt önceden hazırlanmış bir demo metnidir. Mesajın bir AI sağlayıcısına gönderilmedi.';
  }
  function sendMessage(value) {
    const prompt = value.trim();
    if (!prompt || sessionPending()) return;
    const m = {...model()}, p = providerFor(m), key = currentKey();
    if (!isActiveModel(m)) {
      toast(`${m.name} sağlayıcı tarafından yayından kaldırıldı. Başka bir model seç.`);
      return;
    }
    if (!key) {
      toast(`${project().name} projesinde etkin API anahtarı yok. Önce API anahtarları ekranından bir anahtar oluştur.`);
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
    releaseInstance(pending);
    Object.assign(pending.log,{status:'cancelled',duration:Date.now()-pending.start,finishedAt:new Date().toISOString()});
    pending.assistant.content += '\n\n[Demo yanıt durduruldu. İstek “İptal edildi” olarak kaydedildi ve ücretlendirilmedi.]';
    render();
  }

  async function copy(text){try{await navigator.clipboard.writeText(text);toast('Panoya kopyalandı.');}catch{openModal('Kopyalanacak içerik',`<p>Metni seçerek kopyalayabilirsin.</p><textarea class="input" rows="10" readonly aria-label="Kopyalanacak içerik">${escape(text)}</textarea>`);}}
  function exportLogs(){const rows=[['request_id','project','api_key','model','created_at_utc','input_tokens','output_tokens','cache_hit_tokens','duration_ms','cost_usd','status','invoice_id'],...filteredLogs().map(l=>[l.id,project(l.project).name,keyById(l.key)?.name||'',model(l.model).name,l.createdAt,l.input,l.output,l.cache,l.duration??'',cost(l).toFixed(6),l.status,l.invoice||''])];const csv='\uFEFF'+rows.map(r=>r.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n');const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='ukus-demo-inference-kayitlari.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('Filtrelenen demo kayıtları CSV olarak indirildi.');}
  const handlers={
    'toggle-theme':()=>setTheme(document.documentElement.dataset.theme === 'obsidian' ? 'light' : 'obsidian'),
    'new-team':()=>teamModal(),
    'edit-org':()=>openModal('Organizasyon adını düzenle',`<form data-form="org">${field('Organizasyon adı','name','','text',`value="${escape(customer().name)}"`)}${actions('Kaydet')}</form>`),
    'select-model':chooseModel,'new-project':()=>formModal('project'),'new-key':()=>formModal('key'),'new-mcp':()=>formModal('mcp'),'new-member':()=>formModal('member'),
    'close-modal':closeModal,'commands':commands,'new-chat':newChat,'stop':stop,'copy-code':()=>copy(apiCode()),'export-logs':exportLogs,
    'toggle-sidebar':()=>{$('.sidebar').classList.toggle('open');$('.mobile-scrim').classList.toggle('visible');},'close-sidebar':()=>{$('.sidebar').classList.remove('open');$('.mobile-scrim').classList.remove('visible');},
    'clear-compare':()=>{state.compare.clear();render();},
    'compare':()=>{const ms=[...state.compare].map(id=>model(id));openModal('Modelleri yan yana karşılaştır',`<p>Fiyatlar örnektir. Gecikmeler ölçülmüş servis sonuçları değildir.</p><div class="table-wrap"><table class="comparison-table"><thead><tr><th>Özellik</th>${ms.map(m=>`<th>${escape(m.name)}</th>`).join('')}</tr></thead><tbody>${[['Sağlayıcı',m=>providerFor(m).name],['Maks. eşzamanlı instance',m=>providerFor(m).maxInstances],['Bağlam',m=>m.context],['Giriş / 1M',m=>money(priceAt(m.id).input,3)],['Çıkış / 1M',m=>money(priceAt(m.id).output,3)],['Cache hit / 1M',m=>money(priceAt(m.id).cache,3)],['Fiyat dönemi',m=>`${fmtDate(priceAt(m.id).validFrom)}’den beri`],['Örnek gecikme',m=>m.latency],['Özellikler',m=>m.tags.join(', ')]].map(([l,f])=>`<tr><td>${l}</td>${ms.map(m=>`<td class="mono">${f(m)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`,true);},
    'account':()=>openModal('Çalışma alanın',`<p>Hesap türüne göre navigasyonu ve proje görünümünü deneyebilirsin.</p>${state.customers.map(c=>[c.type,c.type==='organization'?'users':'folder',c.name,c.type==='organization'?`Kurumsal müşteri · ${c.email} · Takımlar, üyeler ve projeler`:`Bireysel müşteri · ${c.email} · Takımsız projeler ve kendi kullanımın`]).map(([id,i,t,d])=>`<button class="modal-model ${state.account===id?'selected':''}" data-account="${id}">${icon(i)}<div class="grow"><strong>${escape(t)}</strong><small>${escape(d)}</small></div>${state.account===id?icon('check'):''}</button>`).join('')}<div class="notice" style="margin-top:18px;margin-bottom:0">${icon('info')} Her müşteri ya kurumsal ya bireyseldir; projeler, abonelik ve faturalar seçilen müşteriye aittir. Bu seçim gerçek bir hesap değişikliği yapmaz.</div>`),
    'help':()=>openModal('Çalışma alanına hoş geldin',`<p>UKUŞ AI, birden fazla model sağlayıcısını tek bir geliştirici konsolunda buluşturur. Bu sürüm rapora dayanan, veritabanı kullanmayan bir ön yüz prototipidir.</p><div class="divider"></div><div class="help-keys"><span>Komut menüsü</span><kbd>Ctrl / ⌘ + K</kbd><span>Yeni sohbet</span><kbd>Ctrl / ⌘ + Shift + O</kbd><span>Mesajı gönder</span><kbd>Enter</kbd><span>Yeni satır</span><kbd>Shift + Enter</kbd><span>Pencereyi kapat</span><kbd>Esc</kbd></div><div class="divider"></div><p style="margin:0">Veriler yalnızca bu sayfa oturumunun belleğinde tutulur. Sayfayı yenilediğinde demo başlangıç durumuna döner.</p>`),
    'plans':()=>openModal('Demo abonelik planları',`<p>Plan değiştirince mevcut abonelik sona erer ve yeni abonelik başlar; süresi dolmamış indirimler yeni aboneliğe taşınır. Plan seçimi ödeme başlatmaz.</p>${['Developer','Team','Enterprise'].map((p,i)=>`<button class="modal-model ${activeSub().plan===p?'selected':''}" data-plan="${p}">${icon(i===0?'code':i===1?'users':'server')}<div class="grow"><strong>${p}</strong><small>${['Kişisel geliştirme · Kullanım bazlı','Takımlar ve ortak projeler · Örnek plan','Organizasyon yönetimi · Örnek plan'][i]}</small></div>${activeSub().plan===p?'<span class="badge">Seçili</span>':'<span class="muted small">Demo seç</span>'}</button>`).join('')}`),
    'attach-discount':()=>{const sub=activeSub(),options=state.discounts.filter(d=>discountState(d)!=='expired'&&!subDiscounts(sub).includes(d));openModal('İndirim ata',`<p>${sub.plan} aboneliğine katalogdaki bir indirimi ekle. Geçerli ve başlamamış indirimlerin toplamı %100’ü geçemez.</p>${options.length?`<form data-form="attach-discount"><div class="form-field"><label for="field-discount">İndirim</label><select id="field-discount" name="discount">${options.map(d=>`<option value="${d.id}">${escape(d.name)} · %${d.rate} · ${fmtDate(d.validFrom)} – ${d.validTo?fmtDate(d.validTo):'süresiz'}</option>`).join('')}</select></div>${actions('İndirimi ata')}</form>`:'<p class="muted small">Atanabilecek indirim yok. Yeni bir indirim tanımlayabilirsin.</p>'}`);},
    'new-discount':()=>openModal('İndirim tanımla',`<p>Yeni indirim kataloğa eklenir ve etkin aboneliğe atanır. Oran %0 ile %100 arasındadır; bitiş başlangıçtan önce olamaz.</p><form data-form="discount">${field('İndirim adı','name','ör. Hackathon indirimi')}${field('Oran (%)','rate','','number','min="0.01" max="100" step="0.01"')}<div class="split-fields">${dateInput('Başlangıç','validFrom',localInput(new Date().toISOString()).slice(0,10))}${dateInput('Bitiş (isteğe bağlı)','validTo','',false)}</div>${actions('Tanımla ve ata')}</form>`),
    'provider-add':addProviderModel,
    'new-provider':()=>providerModal(),
    'edit-provider':()=>providerModal(getProvider(state.managedProvider))
  };
  document.addEventListener('click',e=>{
    const b=e.target.closest('button,a[data-page]');if(!b)return;
    if(b.disabled)return;
    const d=b.dataset;
    if(d.page){navigate(d.page);return;}
    if(d.commandPage){closeModal();navigate(d.commandPage);return;}
    if(d.action){handlers[d.action]?.();return;}
    if(d.tab){state.tab=d.tab;render();return;}
    if(d.project){state.project=d.project;state.currentSession=null;state.tab='chat';navigate('playground');return;}
    if(d.session){const s=state.sessions.find(s=>s.id===d.session);state.project=s.project;state.currentSession=s.id;state.tab='chat';navigate('playground');return;}
    if(d.prompt){state.draft=d.prompt;$('#prompt').value=d.prompt;$('#prompt').focus();return;}
    if(d.selectModel){state.model=d.selectModel;closeModal();render();toast(`${model().name} seçildi.`);return;}
    if(d.useModel){state.model=d.useModel;state.tab='chat';navigate('playground');$('#prompt').focus();return;}
    if(d.log){logDetail(d.log);return;}
    if(d.logPage){state.filters.logPage+=d.logPage==='next'?1:-1;$('#log-results').innerHTML=logsResult();return;}
    if(d.copyMessage){const m=session()?.messages.find(m=>m.id===d.copyMessage);if(m)copy(m.content);return;}
    if(d.editMcp){formModal('mcp',state.connections.find(c=>c.id===d.editMcp));return;}
    if(d.deleteMcp){const c=state.connections.find(c=>c.id===d.deleteMcp);openModal('MCP bağlantısını sil',`<p><strong>${escape(c.name)}</strong> bağlantısı <strong>${escape(project(c.project).name)}</strong> projesinden kaldırılacak. Bu projedeki oturumlar bu araçları artık göremez.</p><div class="modal-actions"><button class="btn ghost" data-action="close-modal">Vazgeç</button><button class="btn danger" data-confirm-delete-mcp="${c.id}">Bağlantıyı sil</button></div>`);return;}
    if(d.confirmDeleteMcp){const c=state.connections.find(c=>c.id===d.confirmDeleteMcp);state.connections=state.connections.filter(x=>x!==c);closeModal();render();toast(`${c.name} bağlantısı silindi.`);return;}
    if(d.editMember){formModal('member',state.members.find(m=>m.id===d.editMember));return;}
    if(d.removeMember){const m=state.members.find(m=>m.id===d.removeMember);if(m.role==='Yönetici'&&orgMembers().filter(x=>x.role==='Yönetici').length===1){toast('Son yönetici organizasyondan çıkarılamaz.');return;}openModal('Üyeyi çıkar',`<p><strong>${escape(m.name)}</strong> organizasyondan ve tüm takımlarından çıkarılacak.</p><div class="modal-actions"><button class="btn ghost" data-action="close-modal">Vazgeç</button><button class="btn danger" data-confirm-remove-member="${m.id}">Üyeyi çıkar</button></div>`);return;}
    if(d.confirmRemoveMember){const m=state.members.find(m=>m.id===d.confirmRemoveMember);state.members=state.members.filter(x=>x!==m);closeModal();render();toast(`${m.name} organizasyondan çıkarıldı.`);return;}
    if(d.editTeam){teamModal(state.teams.find(t=>t.id===d.editTeam));return;}
    if(d.deleteTeam){const t=state.teams.find(t=>t.id===d.deleteTeam);openModal('Takımı sil',`<p><strong>${escape(t.name)}</strong> silinecek. ${orgMembers().filter(m=>m.teams.includes(t.id)).length} üyelik ve ${visibleProjects().filter(p=>p.teams.includes(t.id)).length} proje bağlantısı kaldırılır; üyeler ve projeler silinmez.</p><div class="modal-actions"><button class="btn ghost" data-action="close-modal">Vazgeç</button><button class="btn danger" data-confirm-delete-team="${t.id}">Takımı sil</button></div>`);return;}
    if(d.confirmDeleteTeam){const id=d.confirmDeleteTeam,name=teamName(id);for(const m of state.members)m.teams=m.teams.filter(x=>x!==id);for(const p of state.projects)p.teams=p.teams.filter(x=>x!==id);state.teams=state.teams.filter(t=>t.id!==id);closeModal();render();toast(`${name} takımı silindi.`);return;}
    if(d.toggleMcp){const c=state.connections.find(c=>c.id===d.toggleMcp);c.enabled=!c.enabled;render();toast(`${c.name}: ${c.enabled?'demo etkin':'kapalı'}.`);return;}
    if(d.revoke){const k=keyById(d.revoke);openModal('Demo anahtarı iptal et',`<p><strong>${escape(k.name)}</strong> için demo durumu “İptal edildi” olacak. Bu anahtarla yeni inference isteği başlatılamaz; devam eden istekler tamamlanır ve geçmiş kullanım kayıtları korunur.</p><div class="modal-actions"><button class="btn ghost" data-action="close-modal">Vazgeç</button><button class="btn danger" data-confirm-revoke="${k.id}">Demo anahtarı iptal et</button></div>`);return;}
    if(d.confirmRevoke){keyById(d.confirmRevoke).revokedAt=new Date().toISOString();closeModal();render();toast('Demo anahtar iptal edildi.');return;}
    if(d.account){state.account=d.account;state.project=visibleProjects()[0]?.id;state.currentSession=null;Object.assign(state.filters,{logProject:'all',logMonth:'all',logPage:0,overviewProject:'all'});closeModal();navigate('playground');return;}
    if(d.plan){
      const old=activeSub();if(old.plan===d.plan){closeModal();return;}
      const now=new Date().toISOString(),sub={id:'sub_'+uid().replaceAll('-','').slice(0,8),customer:customer().id,plan:d.plan,startedAt:now,endedAt:null};
      old.endedAt=now;state.subscriptions.push(sub);
      for(const disc of subDiscounts(old).filter(x=>discountState(x)!=='expired'))state.subscriptionDiscounts.push({subscription:sub.id,discount:disc.id});
      closeModal();render();toast(`${d.plan} demo planı başladı; ${old.plan} aboneliği sona erdi. Ödeme yapılmadı.`);return;
    }
    if(d.detachDiscount){const sub=activeSub(),disc=state.discounts.find(x=>x.id===d.detachDiscount);state.subscriptionDiscounts=state.subscriptionDiscounts.filter(x=>!(x.subscription===sub.id&&x.discount===disc.id));render();toast(`${disc.name} abonelikten kaldırıldı.`);return;}
    if(d.invoice){invoiceDetail(state.invoices.find(i=>i.id===d.invoice));return;}
    if(d.payInvoice){payModal(state.invoices.find(i=>i.id===d.payInvoice));return;}

    if(d.toggleModel){
      const m=model(d.toggleModel);m.active=!isActiveModel(m);state.compare.delete(m.id);
      if(!m.active&&state.model===m.id)state.model=D.models.find(isActiveModel)?.id;
      render();toast(m.active?`${m.name} yeniden yayında.`:`${m.name} yayından kaldırıldı; yeni isteklerde kullanılamaz, geçmiş kayıtlar korunur.`);return;
    }
    if(d.editCapacity){
      const p=getProvider(d.editCapacity), active=activeInstances(p.id);
      openModal('Eşzamanlı instance kapasitesi',`<p>${escape(p.name)} için tüm modellerin paylaşacağı üst sınır. Şu anda ${active} instance kullanımda.</p><form data-form="capacity" data-provider-id="${p.id}">${field('Maksimum eşzamanlı instance','maxInstances','','number',`min="1" step="1" max="${Number.MAX_SAFE_INTEGER}" value="${p.maxInstances}"`)}<p class="muted small">Pozitif bir tam sayı gir. Limit, aktif instance sayısının altına indirilemez.</p>${actions('Kapasiteyi kaydet')}</form>`);
      return;
    }
    if(d.editPrice){const m=model(d.editPrice),pr=priceAt(m.id),now=localInput(new Date().toISOString());openModal('Yeni fiyat dönemi',`<p>${escape(m.name)} · USD / 1M token. Kullanılmış fiyat kaydı değiştirilmez; yeni fiyat, seçilen tarihten itibaren yeni istekler için geçerli olan yeni bir dönem açar.</p><form data-form="price" data-model="${m.id}">${field('Giriş token fiyatı','input','','number',`min="0" step="0.001" value="${pr.input}"`)}${field('Çıkış token fiyatı','output','','number',`min="0" step="0.001" value="${pr.output}"`)}${field('Cache hit fiyatı','cache','','number',`min="0" step="0.001" value="${pr.cache}"`)}${field('Geçerlilik başlangıcı (İstanbul saati)','validFrom','','datetime-local',`min="${now}" value="${now}"`)}${actions('Fiyat dönemi aç')}</form>`);return;}
    if(d.priceHistory){const m=model(d.priceHistory),current=priceAt(m.id),periods=pricePeriods(m.id);openModal(`${escape(m.name)} fiyat geçmişi`,`<p>${escape(providerFor(m).name)} · USD / 1M token. Her istek, başladığı anda geçerli olan dönemin fiyatıyla kaydedilir.</p><div class="table-wrap"><table><thead><tr><th>Dönem</th><th>Giriş</th><th>Çıkış</th><th>Cache hit</th><th>İstek</th><th>Durum</th></tr></thead><tbody>${periods.map((pr,i)=>`<tr data-price-period="${pr.id}"><td class="mono">${fmtDate(pr.validFrom)} – ${periods[i+1]?fmtDate(periods[i+1].validFrom):'…'}</td><td class="mono">${money(pr.input,3)}</td><td class="mono">${money(pr.output,3)}</td><td class="mono">${money(pr.cache,3)}</td><td class="mono">${num(state.logs.filter(l=>l.priceId===pr.id).length)}</td><td><span class="status ${pr===current?'':pr.validFrom>current.validFrom?'warn':'muted'}"><span class="dot"></span>${pr===current?'Güncel':pr.validFrom>current.validFrom?'Planlandı':'Geçmiş'}</span></td></tr>`).reverse().join('')}</tbody></table></div>`,true);return;}
  });
  document.addEventListener('submit',e=>{
    if(e.target.id==='chat-form'){e.preventDefault();sendMessage($('#prompt').value);return;}
    const f=e.target.closest('[data-form]');if(!f)return;e.preventDefault();const v=Object.fromEntries(new FormData(f));for(const key in v)v[key]=v[key].trim();
    if(['project','key','mcp','provider-model','team','org','discount','provider'].includes(f.dataset.form)&&!v.name||f.dataset.form==='member'&&!f.dataset.editId&&!v.name){f.elements.name.setCustomValidity('Lütfen bir ad gir.');f.elements.name.reportValidity();f.elements.name.addEventListener('input',()=>f.elements.name.setCustomValidity(''),{once:true});return;}
    switch(f.dataset.form){
      case 'capacity': {
        const p=getProvider(f.dataset.providerId), limit=Number(v.maxInstances);
        if(!p || !Number.isSafeInteger(limit) || limit<1){toast('Instance limiti pozitif bir tam sayı olmalı.');return;}
        if(limit<activeInstances(p.id)){toast('Limit aktif instance sayısının altına indirilemez. Önce isteklerin bitmesini bekle veya durdur.');return;}
        p.maxInstances=limit;
        closeModal();render();toast(`${p.name} kapasitesi ${limit} instance olarak güncellendi.`);return;
      }
      case 'provider-model': {
        const p=getProvider(f.dataset.providerId), contextTokens=Number(v.context);
        const prices=['input','output','cache'].map(key=>Number(v[key]));
        if(!p || !Number.isSafeInteger(contextTokens) || contextTokens<1 || prices.some(n=>!Number.isFinite(n)||n<0)){toast('Geçerli bağlam uzunluğu ve sıfır veya pozitif fiyatlar gir.');return;}
        if(prices[2]>prices[0]){toast('Cache hit fiyatı giriş fiyatından yüksek olamaz.');return;}
        if(D.models.some(m=>m.providerId===p.id&&m.name.toLocaleLowerCase('tr')===v.name.toLocaleLowerCase('tr'))){toast('Bu sağlayıcıda aynı isimde bir model zaten var.');return;}
        const id='custom_'+uid().replaceAll('-',''), exemplar=D.models.find(m=>m.providerId===p.id);
        D.models.push({id,name:v.name,version:id+'-demo',providerId:p.id,letter:exemplar?.letter||p.name[0],color:exemplar?.color||'violet',desc:'Sağlayıcıya eklenen özel demo model.',context:contextTokens%1000000===0?(contextTokens/1000000)+'M':contextTokens%1000===0?(contextTokens/1000)+'K':String(contextTokens),latency:'Demo',tags:['Özel model']});
        D.prices.push({id:`price_${id}_1`,model:id,input:prices[0],output:prices[1],cache:prices[2],validFrom:new Date().toISOString()});
        state.managedProvider=p.id;closeModal();render();toast(`${p.name} sağlayıcısına model eklendi; ortak kapasiteye bağlandı.`);return;
      }
      case 'project':if(visibleProjects().some(p=>p.name.toLowerCase()===v.name.toLowerCase())){toast('Bu isimde bir proje zaten var.');return;}state.projects.push({id:uid(),name:v.name,desc:v.desc||'Yeni çalışma alanı',color:'green',customer:customer().id,teams:isOrg()?new FormData(f).getAll('teams'):[]});closeModal();navigate('projects');toast('Proje oluşturuldu.');return;
      case 'key':{const raw='uk_demo_'+uid().replaceAll('-','');if(state.keys.some(k=>k.project===v.project&&k.name.toLocaleLowerCase('tr')===v.name.toLocaleLowerCase('tr'))){toast('Bu projede aynı isimde bir anahtar zaten var.');return;}
const key={id:uid(),name:v.name,project:v.project,masked:'uk_demo_••••••••'+raw.slice(-4),createdAt:new Date().toISOString(),revokedAt:null};state.keys.unshift(key);state.selectedKey[v.project]=key.id;render();openModal('Demo anahtarın hazır',`<p>Bu kimlik gerçek erişim sağlamaz. Yalnızca bu pencerede tam olarak gösterilir.</p><pre class="code-block">${raw}</pre><div class="modal-actions"><button class="btn primary" id="copy-new-key">${icon('copy')} Demo anahtarı kopyala</button><button class="btn" data-action="close-modal">Tamam</button></div>`);$('#copy-new-key').addEventListener('click',()=>copy(raw));return;}
      case 'mcp':{
        const editId=f.dataset.editId, error=mcpUrlError(v.url,v.project,editId);
        if(error){toast(error);return;}
        if(state.connections.some(c=>c.id!==editId&&c.project===v.project&&c.name.toLocaleLowerCase('tr')===v.name.toLocaleLowerCase('tr'))){toast('Bu projede aynı isimde bir bağlantı zaten var.');return;}
        if(editId)Object.assign(state.connections.find(c=>c.id===editId),{name:v.name,url:v.url,project:v.project});
        else state.connections.push({id:uid(),name:v.name,desc:'Özel MCP bağlantısı · Yerel demo',url:v.url,project:v.project,icon:'plug',enabled:true,tools:0});
        state.project=v.project;closeModal();navigate('mcp');toast(editId?'Bağlantı güncellendi. Uzak sunucuya bağlanılmadı.':'Demo bağlantı eklendi. Uzak sunucuya bağlanılmadı.');return;
      }
      case 'member':{
        const teams=new FormData(f).getAll('teams'), editId=f.dataset.editId;
        if(!ROLES.includes(v.role)){toast('Geçersiz rol.');return;}
        if(editId){
          const m=state.members.find(m=>m.id===editId);
          if(m.role==='Yönetici'&&v.role!=='Yönetici'&&orgMembers().filter(x=>x.role==='Yönetici').length===1){toast('Organizasyonda en az bir yönetici kalmalı.');return;}
          Object.assign(m,{role:v.role,teams});closeModal();render();toast(`${m.name} güncellendi.`);return;
        }
        if(orgMembers().some(m=>m.email.toLocaleLowerCase('tr')===v.email.toLocaleLowerCase('tr'))){toast('Bu e-posta organizasyonda zaten kayıtlı.');return;}
        state.members.push({id:uid(),organization:customer().id,name:v.name,email:v.email,role:v.role,teams});closeModal();navigate('organization');toast('Demo üye eklendi. Davet gönderilmedi.');return;
      }
      case 'team':{
        const editId=f.dataset.editId, members=new FormData(f).getAll('members'), projects=new FormData(f).getAll('projects');
        if(orgTeams().some(t=>t.id!==editId&&t.name.toLocaleLowerCase('tr')===v.name.toLocaleLowerCase('tr'))){toast('Bu isimde bir takım zaten var.');return;}
        const team=editId?state.teams.find(t=>t.id===editId):{id:uid(),organization:customer().id};
        team.name=v.name;if(!editId)state.teams.push(team);
        // Rewrite both sides of the many-to-many links from the checkbox selection.
        for(const m of orgMembers())m.teams=m.teams.filter(id=>id!==team.id).concat(members.includes(m.id)?[team.id]:[]);
        for(const p of visibleProjects())p.teams=p.teams.filter(id=>id!==team.id).concat(projects.includes(p.id)?[team.id]:[]);
        closeModal();render();toast(editId?'Takım güncellendi.':'Takım oluşturuldu.');return;
      }
      case 'org':{customer().name=v.name;closeModal();render();toast('Organizasyon adı güncellendi.');return;}
      case 'provider':{
        const editId=f.dataset.editId;
        if(state.providers.some(p=>p.id!==editId&&p.name.toLocaleLowerCase('tr')===v.name.toLocaleLowerCase('tr'))){toast('Bu isimde bir sağlayıcı zaten var.');return;}
        if(editId){Object.assign(getProvider(editId),{name:v.name,email:v.email});closeModal();render();toast('Sağlayıcı bilgileri güncellendi.');return;}
        const limit=Number(v.maxInstances);
        if(!Number.isSafeInteger(limit)||limit<1){toast('Instance limiti pozitif bir tam sayı olmalı.');return;}
        const p={id:'prov_'+uid().replaceAll('-','').slice(0,8),name:v.name,email:v.email,maxInstances:limit};
        state.providers.push(p);state.managedProvider=p.id;closeModal();render();toast(`${p.name} eklendi. Şimdi model ekleyebilirsin.`);return;
      }
      case 'payment':{
        const inv=state.invoices.find(i=>i.id===f.dataset.invoiceId),amount=cents(Number(v.amount));
        // The reference is the idempotency key: the same submission is never recorded twice.
        if(state.payments.some(p=>p.reference===v.reference)){toast('Bu ödeme zaten işlendi; ikinci tahsilat kaydı oluşturulmadı.');return;}
        if(!Number.isFinite(amount)||amount<=0){toast('Pozitif bir tutar gir.');return;}
        if(amount>remaining(inv)){toast(`Fazla ödeme reddedildi. Kalan tutar ${money(remaining(inv))}.`);return;}
        const status=v.method==='fail'?'failed':'success';
        state.payments.push({id:'PAY-'+uid().replaceAll('-','').slice(0,8),invoice:inv.id,amount,method:v.method,reference:v.reference,status,at:new Date().toISOString()});
        render();
        if(status==='failed'){closeModal();toast('Demo ödeme başarısız oldu; fatura tutarı değişmedi. Gerçek ödeme yapılmadı.');return;}
        closeModal();toast(`${money(amount)} demo ödeme kaydedildi; fatura ${INVOICE_STATUS[invoiceStatus(inv)][0].toLocaleLowerCase('tr')}. Gerçek ödeme yapılmadı.`);return;
      }
      case 'attach-discount':{
        const sub=activeSub(),disc=state.discounts.find(x=>x.id===v.discount);
        if(!disc||subDiscounts(sub).includes(disc)){toast('Bu indirim abonelikte zaten var.');return;}
        if(discountState(disc)==='expired'){toast('Süresi dolmuş indirim atanamaz.');return;}
        if(!fitsDiscountCap(sub,disc)){toast('Toplam indirim oranı %100’ü geçemez.');return;}
        state.subscriptionDiscounts.push({subscription:sub.id,discount:disc.id});closeModal();render();toast(`${disc.name} aboneliğe atandı.`);return;
      }
      case 'discount':{
        const sub=activeSub(),rate=Number(v.rate),validFrom=fromLocalInput(`${v.validFrom}T00:00`),validTo=v.validTo?fromLocalInput(`${v.validTo}T00:00`):null;
        if(!Number.isFinite(rate)||rate<=0||rate>100||Math.round(rate*100)!==rate*100){toast('Oran 0’dan büyük, en fazla 100 ve en çok iki ondalıklı olmalı.');return;}
        if(!validFrom){toast('Geçerli bir başlangıç tarihi gir.');return;}
        if(validTo&&validTo<=validFrom){toast('Bitiş tarihi başlangıçtan sonra olmalı.');return;}
        if(state.discounts.some(x=>x.name.toLocaleLowerCase('tr')===v.name.toLocaleLowerCase('tr'))){toast('Bu isimde bir indirim zaten var.');return;}
        const disc={id:'disc_'+uid().replaceAll('-','').slice(0,8),name:v.name,rate,validFrom,validTo};
        if(discountState(disc)==='expired'){toast('Bitiş tarihi geçmiş bir indirim atanamaz.');return;}
        if(!fitsDiscountCap(sub,disc)){toast('Toplam indirim oranı %100’ü geçemez.');return;}
        state.discounts.push(disc);state.subscriptionDiscounts.push({subscription:sub.id,discount:disc.id});closeModal();render();toast(`${disc.name} tanımlandı ve aboneliğe atandı.`);return;
      }
      case 'price':{
        const m=model(f.dataset.model),values=['input','output','cache'].map(k=>Number(v[k]));
        if(values.some(n=>!Number.isFinite(n)||n<0)){toast('Geçerli, sıfır veya pozitif fiyatlar gir.');return;}
        if(values[2]>values[0]){toast('Cache hit fiyatı giriş fiyatından yüksek olamaz.');return;}
        // Backdating is not allowed: a start in the current minute takes effect immediately.
        const now=new Date().toISOString(),chosen=fromLocalInput(v.validFrom);
        if(!chosen||chosen<fromLocalInput(localInput(now))){toast('Geçerlilik başlangıcı geçmişte olamaz.');return;}
        const validFrom=chosen>now?chosen:now;
        if(pricePeriods(m.id).some(p=>p.validFrom>=validFrom)){toast('Bu tarihte veya sonrasında başlayan bir fiyat dönemi zaten var.');return;}
        D.prices.push({id:`price_${m.id}_${pricePeriods(m.id).length+1}_${uid().slice(0,4)}`,model:m.id,input:values[0],output:values[1],cache:values[2],validFrom});
        closeModal();render();toast(validFrom===now?'Yeni fiyat dönemi başladı. Geçmiş istekler eski fiyatlarıyla korundu.':`Yeni fiyat dönemi ${fmtDate(validFrom)} tarihinde başlayacak.`);return;
      }
    }
  });
  document.addEventListener('input',e=>{
    const el=e.target;
    if(el.id==='prompt')state.draft=el.value;
    if(el.id==='model-search'){state.filters.modelSearch=el.value;$('#model-results').innerHTML=modelCards();updateModelCount();}
    if(el.id==='log-search'){state.filters.logSearch=el.value;state.filters.logPage=0;$('#log-results').innerHTML=logsResult();}
    if(el.id==='command-search')$('#command-results').innerHTML=commandResults(el.value);
    if(el.id==='temperature'){state.temperature=Number(el.value);el.nextElementSibling.value=el.value;}
  });
  document.addEventListener('change',e=>{
    const el=e.target;
    if(el.id==='managed-provider'){state.managedProvider=el.value;render();}
    if(el.id==='provider-month'){state.filters.providerMonth=el.value;render();}
    if(el.id==='overview-month'||el.id==='overview-project'){state.filters[el.id==='overview-month'?'overviewMonth':'overviewProject']=el.value;render();}
    if(el.id==='provider-filter'){state.filters.provider=el.value;$('#model-results').innerHTML=modelCards();updateModelCount();}
    const logFilter={'log-project':'logProject','log-status':'logStatus','log-model':'logModel','log-month':'logMonth'}[el.id];
    if(logFilter){state.filters[logFilter]=el.value;state.filters.logPage=0;$('#log-results').innerHTML=logsResult();}
    if(el.id==='mcp-project'){state.project=el.value;state.currentSession=null;render();}
    if(el.id==='max-tokens')state.maxTokens=Number(el.value);
    if(el.id==='composer-key'){state.selectedKey[state.project]=el.value;toast(`İstekler ${keyById(el.value).name} anahtarıyla gönderilecek.`);}
    if(el.dataset.compare){if(el.checked&&state.compare.size===3){el.checked=false;toast('En fazla 3 model karşılaştırabilirsin.');return;}if(el.checked)state.compare.add(el.dataset.compare);else state.compare.delete(el.dataset.compare);$('#compare-tray').innerHTML=compareTray();}
  });
  document.addEventListener('keydown',e=>{
    if(e.target instanceof Element&&e.target.matches('[role="tab"]')&&['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();const tabs=['chat','code','trace'];let index=tabs.indexOf(state.tab);index=e.key==='Home'?0:e.key==='End'?2:(index+(e.key==='ArrowRight'?1:2))%3;state.tab=tabs[index];render();$(`[data-tab="${state.tab}"]`).focus();return;}
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();commands();}
    if((e.ctrlKey||e.metaKey)&&e.shiftKey&&e.key.toLowerCase()==='o'){e.preventDefault();closeModal();newChat();}
    if(e.target.id==='prompt'&&e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();sendMessage(e.target.value);}
  });
  $('#modal').addEventListener('click',e=>{if(e.target===$('#modal')){const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeModal();}});
  window.addEventListener('hashchange',()=>navigate(location.hash.slice(1)||'playground'));
  function updateModelCount(){const el=$('#model-count');if(el)el.textContent=`${filteredModels().length} model`;}
  state.filters.overviewMonth = state.filters.providerMonth = currentPeriod();
  issueInvoices();
  // Demo payment history: August is settled; September has one failed attempt for the organization.
  for(const inv of state.invoices){
    const paidAt=new Date(Date.parse(inv.issuedAt)+4*864e5).toISOString();
    if(inv.period==='2026-08'||inv.customer==='ind-demo')state.payments.push({id:`PAY-${inv.id}`,invoice:inv.id,amount:inv.total,method:'saved',reference:`ref_seed_${inv.id}`,status:'success',at:paidAt});
    else state.payments.push({id:`PAY-${inv.id}-F`,invoice:inv.id,amount:inv.total,method:'fail',reference:`ref_seed_${inv.id}_f`,status:'failed',at:paidAt});
  }
  setTheme(readTheme(), false);
  navigate(location.hash.slice(1)||'playground');
})();
