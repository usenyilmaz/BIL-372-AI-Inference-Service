/* Abonelik, indirim, fatura ve ödeme — sahibi: Yavuz Selim Oktar.
   Tablolar: Subscription, Discount, SubscriptionDiscount, Invoice, Payment. Ekran: Faturalandırma. */
(() => {
  'use strict';
  const U = window.UKUS;
  const { D, state, escape, money, num, uid, pct, icon, fmtDate, fmtTime, localInput, fromLocalInput, monthKey, MONTHS, monthLabel, currentPeriod, shiftMonth,
    notice, emptyRow, pageHeader, field, actions, dateInput, openModal, closeModal, toast, render } = U;
  const { cost, usage, customerLogs, customer, isOrg } = U;

  // Invoices are issued per customer and closed month; payments settle them.
  const periodStart = key => fromLocalInput(`${key}-01T00:00`);
  // Tek yuvarlama kuralı (SQL ile aynı, 51_rules_billing.sql): tutarlar 8 ondalığa yuvarlanır, indirim tutarı tek yerde
  // round8(ara toplam × oran / 100) olarak hesaplanır, toplam = ara toplam − indirim. Ekranda 2 ondalık gösterilir.
  const round8 = n => Math.round(n*1e8)/1e8;
  const customerOf = log => U.project(log.project)?.customer;
  const invoicePayments = inv => state.payments.filter(p=>p.invoice===inv.id);
  const paidAmount = inv => round8(invoicePayments(inv).filter(p=>p.status==='success').reduce((s,p)=>s+p.amount,0));
  const remaining = inv => round8(inv.total-paidAmount(inv));
  const invoiceStatus = inv => remaining(inv)<=0?'paid':paidAmount(inv)>0?'partial':'open';
  const INVOICE_STATUS = {paid:['Ödendi',''],partial:['Kısmen ödendi','warn'],open:['Bekliyor','warn']};
  const invoiceStatusView = inv => `<span class="status ${INVOICE_STATUS[invoiceStatus(inv)][1]}"><span class="dot"></span>${INVOICE_STATUS[invoiceStatus(inv)][0]}</span>`;
  const PAYMENT_METHODS = {saved:'Kayıtlı ödeme yöntemi (demo)',transfer:'Havale / EFT (demo)',fail:'Başarısız ödeme simülasyonu'};
  const paymentStatusView = p => `<span class="status ${p.status==='success'?'':'error'}"><span class="dot"></span>${p.status==='success'?'Başarılı':'Başarısız'}</span>`;
  // A customer has at most one active subscription; discounts attach to it many-to-many.
  const activeSub = () => state.subscriptions.find(s=>s.customer===customer().id&&!s.endedAt);
  const subDiscounts = sub => state.subscriptionDiscounts.filter(x=>x.subscription===sub.id).map(x=>state.discounts.find(d=>d.id===x.discount));
  const discountState = d => { const t=Date.now(); return Date.parse(d.validFrom)>t?'upcoming':d.validTo&&Date.parse(d.validTo)<=t?'expired':'valid'; };
  const rateSum = list => Math.round(list.reduce((s,d)=>s+d.rate,0)*100)/100;
  const validRate = sub => rateSum(subDiscounts(sub).filter(d=>discountState(d)==='valid'));
  // Valid and upcoming discounts together may not exceed 100%.
  const fitsDiscountCap = (sub, extra) => rateSum([...subDiscounts(sub).filter(d=>discountState(d)!=='expired'),extra])<=100;
  const monthSpend = () => usage(customerLogs().filter(l=>monthKey(l.createdAt)===currentPeriod())).cost;

  // Closes every finished month: links its unbilled successful requests and snapshots the discount then in force.
  function issueInvoices(){
    for(const c of state.customers){
      const logs=state.logs.filter(l=>customerOf(l)===c.id&&l.status==='success'&&!l.invoice);
      for(const key of [...new Set(logs.map(l=>monthKey(l.createdAt)))].filter(k=>k<currentPeriod()).sort()){
        const start=periodStart(key),end=periodStart(shiftMonth(key,1)),items=logs.filter(l=>monthKey(l.createdAt)===key);
        const sub=state.subscriptions.find(s=>s.customer===c.id&&s.startedAt<=start&&(!s.endedAt||s.endedAt>start));
        const rate=sub?rateSum(subDiscounts(sub).filter(d=>d.validFrom<=start&&(!d.validTo||d.validTo>start))):0;
        const subtotal=round8(items.reduce((s,l)=>s+cost(l),0)),discount=round8(subtotal*rate/100);
        const inv={id:`INV-${c.type==='organization'?'':'P-'}${key}`,customer:c.id,period:key,start,end,issuedAt:end,requests:items.length,subtotal,rate,discount,total:round8(subtotal-discount),currency:'USD'};
        for(const l of items)l.invoice=inv.id;
        state.invoices.push(inv);
      }
    }
  }
  // Demo payment history: August is settled; September has one failed attempt for the organization.
  function seedPayments(){
    for(const inv of state.invoices){
      const paidAt=new Date(Date.parse(inv.issuedAt)+4*864e5).toISOString();
      if(inv.period==='2026-08'||inv.customer==='ind-demo')state.payments.push({id:`PAY-${inv.id}`,invoice:inv.id,amount:inv.total,method:'saved',reference:`ref_seed_${inv.id}`,status:'success',at:paidAt});
      else state.payments.push({id:`PAY-${inv.id}-F`,invoice:inv.id,amount:inv.total,method:'fail',reference:`ref_seed_${inv.id}_f`,status:'failed',at:paidAt});
    }
  }

  function sidebarUsage(){
    const spent=monthSpend(),budget=customer().budget,next=shiftMonth(currentPeriod(),1);
    return `<div class="usage-title"><span>Aylık kullanım</span><span class="mono" data-sidebar-usage>${money(spent)} <span class="muted">/ ${money(budget,0)}</span></span></div><div class="usage-track"><div class="usage-fill" style="width:${Math.min(100,spent/budget*100)}%"></div></div><div class="usage-caption">Yeni dönem 1 ${MONTHS[Number(next.slice(5))-1]}</div>`;
  }

  // ---- Billing page ---------------------------------------------------------
  function billing(){
    const sub=activeSub(), attached=subDiscounts(sub), rate=validRate(sub), period=currentPeriod();
    const spent=monthSpend(), discount=spent*rate/100, budget=customer().budget;
    const history=state.subscriptions.filter(s=>s.customer===customer().id).sort((a,b)=>b.startedAt.localeCompare(a.startedAt));
    const DISCOUNT_STATUS={valid:'<span class="status"><span class="dot"></span>Geçerli</span>',expired:'<span class="status muted"><span class="dot"></span>Süresi doldu</span>',upcoming:'<span class="status warn"><span class="dot"></span>Başlamadı</span>'};
    return [
      pageHeader('HESAP / FATURALANDIRMA','Abonelik ve faturalar','Aboneliğini, indirimlerini ve dönem faturalarını incele.'),' ',
      notice('Abonelik ve ödeme adımları demo ön izlemesidir. Gerçek abonelik veya ödeme işlemi yapılmaz.'),
      `\n      <div class="panel billing-plan"><div class="row"><div class="plan-icon">${icon('bolt')}</div><div><h2>${sub.plan} <span class="badge">Etkin abonelik</span></h2><p>${escape(customer().name)} · ${isOrg()?'Kurumsal':'Bireysel'} müşteri · ${fmtDate(sub.startedAt)}’den beri</p></div></div>`,
      `<div><div class="plan-price">$0 <small>/ ay + kullanım</small></div></div><button class="btn" data-action="plans">Planı değiştir ${icon('chevron')}</button></div>`,
      `\n      <div class="grid-two"><section class="panel"><div class="panel-head"><h2>Bu dönem</h2><span class="muted small">${monthLabel(period)} · tahmini</span></div>`,
      `<div class="panel-body"><dl class="detail-list" data-period-estimate><div class="detail-row"><dt>Inference kullanımı</dt><dd>${money(spent)}</dd></div>`,
      attached.filter(d=>discountState(d)==='valid').map(d=>`<div class="detail-row"><dt>${escape(d.name)} <span class="badge">%${d.rate}</span></dt><dd class="accent">−${money(spent*d.rate/100)}</dd></div>`).join(''),
      `</dl><div class="divider"></div><div class="row between"><span>Tahmini toplam</span><strong class="mono" style="font-size:24px;font-weight:400" data-period-total>${money(spent-discount)}</strong></div>`,
      '<p class="muted small" style="margin:16px 0 0">Giriş, çıkış ve cache hit ayrı fiyatlandırılır; yalnızca başarılı istekler ücretlenir. Geçerli indirimler toplanarak uygulanır.</p></div></section>',
      `\n      <section class="panel"><div class="panel-head"><h2>Aylık bütçe</h2></div><div class="panel-body"><div class="row between" style="margin-bottom:17px"><strong class="mono" style="font-size:24px;font-weight:400">${money(spent)}</strong><span class="muted small">/ ${money(budget)}</span></div>`,
      `<div class="usage-track" style="height:6px"><div class="usage-fill" style="width:${Math.min(100,spent/budget*100)}%"></div></div><p class="muted small" style="margin:15px 0 0">Bütçenin ${pct(spent/budget*100)}’si kullanıldı.<br>Sonraki dönem: 1 ${monthLabel(shiftMonth(period,1))}</p></div></section></div>`,
      `\n      <section class="panel" style="margin-bottom:24px"><div class="panel-head"><h2>Abonelik indirimleri</h2><div class="row gap-sm"><span class="tag mono" data-discount-total>Geçerli toplam %${rate}</span><button class="btn" data-action="attach-discount">${icon('plus')} İndirim ata</button><button class="btn" data-action="new-discount">İndirim tanımla</button></div></div>`,
      '<div class="table-wrap"><table id="discount-table"><thead><tr><th>İndirim</th><th>Oran</th><th>Geçerlilik</th><th>Durum</th><th>İşlem</th></tr></thead><tbody>',
      attached.map(d=>`<tr data-discount="${d.id}"><td>${escape(d.name)}</td><td class="mono">%${d.rate}</td><td class="muted small">${fmtDate(d.validFrom)} – ${d.validTo?fmtDate(d.validTo):'süresiz'}</td><td>${DISCOUNT_STATUS[discountState(d)]}</td><td><button class="table-action" data-detach-discount="${d.id}">Kaldır</button></td></tr>`).join('')||emptyRow(5,'Bu aboneliğe tanımlı indirim yok.'),
      `</tbody></table></div><div class="table-footer"><span>Geçerli indirimlerin toplamı %100’ü geçemez.</span><span class="mono">Abonelik ${escape(sub.id)}</span></div></section>`,
      '\n      <section class="panel" style="margin-bottom:24px"><div class="panel-head"><h2>Abonelik geçmişi</h2><span class="muted small">Aynı anda tek etkin abonelik</span></div>',
      '<div class="table-wrap"><table id="subscription-table"><thead><tr><th>Plan</th><th>Başlangıç</th><th>Bitiş</th><th>Durum</th></tr></thead><tbody>',
      history.map(s=>`<tr><td>${s.plan}</td><td class="muted">${fmtDate(s.startedAt)}</td><td class="muted">${s.endedAt?fmtDate(s.endedAt):'—'}</td><td><span class="status ${s.endedAt?'muted':''}"><span class="dot"></span>${s.endedAt?'Sona erdi':'Etkin'}</span></td></tr>`).join(''),
      '</tbody></table></div></section>',
      '\n      ',invoicesPanel()
    ].join('');
  }
  function invoiceRow(i){
    return [
      `<tr data-invoice-row="${i.id}"><td class="mono">${i.id}</td><td>${monthLabel(i.period)}</td><td class="mono">${num(i.requests)}</td><td class="mono">${money(i.subtotal)}</td>`,
      `<td class="mono">${i.rate?`−${money(i.discount)} <span class="muted">(%${i.rate})</span>`:'—'}</td><td class="mono">${money(i.total)}</td><td class="mono">${money(paidAmount(i))}</td><td>${invoiceStatusView(i)}</td>`,
      `<td><div class="row gap-sm"><button class="table-action" data-invoice="${i.id}">İncele ${icon('external')}</button>${remaining(i)>0?`<button class="table-action" data-pay-invoice="${i.id}">Öde</button>`:''}</div></td></tr>`
    ].join('');
  }
  function invoicesPanel(){
    const invoices=state.invoices.filter(i=>i.customer===customer().id).sort((a,b)=>b.period.localeCompare(a.period));
    const open=customerLogs().filter(l=>l.status==='success'&&!l.invoice), payments=state.payments.filter(p=>invoices.some(i=>i.id===p.invoice)).sort((a,b)=>b.at.localeCompare(a.at));
    const due=round8(invoices.reduce((s,i)=>s+remaining(i),0));
    return [
      `<div class="panel" style="margin-bottom:24px"><div class="panel-head"><h2>Faturalar</h2><span class="tag mono ${due>0?'':'muted'}" data-amount-due>Ödenecek ${money(due)}</span></div>`,
      '<div class="table-wrap"><table id="invoice-table"><thead><tr><th>Fatura no</th><th>Dönem</th><th>İstek</th><th>Ara toplam</th><th>İndirim</th><th>Toplam</th><th>Ödenen</th><th>Durum</th><th>İşlem</th></tr></thead>',
      `<tbody>${invoices.map(invoiceRow).join('')||emptyRow(9,'Henüz kesilmiş fatura yok.')}</tbody></table></div>`,
      `<div class="table-footer"><span>${monthLabel(currentPeriod())} açık dönem: ${num(open.length)} faturalanmamış istek, ${money(usage(open).cost)} · fatura dönem sonunda kesilir.</span><span class="mono">USD</span></div></div>`,
      `\n      <div class="panel"><div class="panel-head"><h2>Ödeme geçmişi</h2><span class="muted small">${payments.length} işlem</span></div>`,
      '<div class="table-wrap"><table id="payment-table"><thead><tr><th>Tarih</th><th>Fatura</th><th>Tutar</th><th>Yöntem</th><th>Referans</th><th>Durum</th></tr></thead>',
      `<tbody>${payments.map(p=>`<tr><td class="muted">${fmtDate(p.at)} ${fmtTime(p.at).slice(0,5)}</td><td class="mono">${p.invoice}</td><td class="mono">${money(p.amount)}</td><td>${PAYMENT_METHODS[p.method]}</td><td class="mono muted">${escape(p.reference)}</td><td>${paymentStatusView(p)}</td></tr>`).join('')||emptyRow(6,'Henüz ödeme yok.')}</tbody></table></div></div>`
    ].join('');
  }
  function payModal(inv){
    openModal('Fatura öde',[
      `<p class="mono">${inv.id} · ${monthLabel(inv.period)}</p>`,
      `<dl class="detail-list"><div class="detail-row"><dt>Fatura toplamı</dt><dd>${money(inv.total)}</dd></div><div class="detail-row"><dt>Ödenen</dt><dd>${money(paidAmount(inv))}</dd></div><div class="detail-row"><dt>Kalan</dt><dd class="accent">${money(remaining(inv))}</dd></div></dl>`,
      `<form data-form="payment" data-invoice-id="${inv.id}" style="margin-top:18px"><input type="hidden" name="reference" value="ref_${uid().replaceAll('-','').slice(0,12)}">`,
      field('Tutar (USD)','amount','','number',`min="0.00000001" max="${remaining(inv)}" step="any" value="${remaining(inv)}"`),
      `<div class="form-field"><label for="field-method">Ödeme yöntemi</label><select id="field-method" name="method">${Object.entries(PAYMENT_METHODS).map(([k,l])=>`<option value="${k}">${l}</option>`).join('')}</select></div>`,
      '<p class="muted small">Kısmi ödeme yapılabilir; fazla ödeme reddedilir. Kart veya hesap bilgisi istenmez, gerçek tahsilat yapılmaz.</p>',
      actions('Demo ödemeyi gönder'),'</form>'
    ].join(''));
  }
  function invoiceDetail(inv){
    const items=state.logs.filter(l=>l.invoice===inv.id), byModel=D.models.map(m=>[m,items.filter(l=>l.model===m.id)]).filter(([,ls])=>ls.length);
    const summary=[['İstek sayısı',num(inv.requests)],['Ara toplam',money(inv.subtotal)],[`İndirim (%${inv.rate}, dönem başında geçerli oran)`,`−${money(inv.discount)}`],['Toplam',money(inv.total)],['Ödenen',money(paidAmount(inv))],['Kalan',money(remaining(inv))],['Durum',invoiceStatusView(inv)]];
    openModal(`Fatura ${inv.id}`,[
      `<p>${escape(state.customers.find(c=>c.id===inv.customer).name)} · ${fmtDate(inv.start)} – ${fmtDate(inv.end)} (bitiş hariç) · kesim ${fmtDate(inv.issuedAt)}</p>`,
      `<dl class="detail-list" data-invoice-summary>${summary.map(([l,v])=>`<div class="detail-row"><dt>${l}</dt><dd>${v}</dd></div>`).join('')}</dl>`,
      '\n      <div class="divider"></div><h3 class="small">Model bazında</h3><div class="table-wrap"><table><thead><tr><th>Model</th><th>İstek</th><th>Tutar</th></tr></thead>',
      `<tbody>${byModel.map(([m,ls])=>`<tr><td>${escape(m.name)}</td><td class="mono">${num(ls.length)}</td><td class="mono">${money(ls.reduce((s,l)=>s+cost(l),0),4)}</td></tr>`).join('')||emptyRow(3,'Faturaya bağlı istek yok.')}</tbody></table></div>`,
      '\n      <div class="divider"></div><h3 class="small">Ödemeler</h3><div class="table-wrap"><table><thead><tr><th>Tarih</th><th>Tutar</th><th>Yöntem</th><th>Durum</th></tr></thead>',
      `<tbody>${invoicePayments(inv).map(p=>`<tr><td class="muted">${fmtDate(p.at)} ${fmtTime(p.at).slice(0,5)}</td><td class="mono">${money(p.amount)}</td><td>${PAYMENT_METHODS[p.method]}</td><td>${paymentStatusView(p)}</td></tr>`).join('')||emptyRow(4,'Henüz ödeme yok.')}</tbody></table></div>`,
      '\n      ',notice('Bu bir örnek faturadır; mali belge değildir. İndirim ve tutarlar fatura kesildiği andaki anlık görüntüdür; sonradan değişen indirim veya fiyatlar geçmiş faturayı değiştirmez.'),
      `<div class="modal-actions"><button class="btn" data-action="close-modal">Kapat</button>${remaining(inv)>0?`<button class="btn primary" data-pay-invoice="${inv.id}">Öde</button>`:''}</div>`
    ].join(''),true);
  }
  function plansModal(){
    const plans=[['Developer','code','Kişisel geliştirme · Kullanım bazlı'],['Team','users','Takımlar ve ortak projeler · Örnek plan'],['Enterprise','server','Organizasyon yönetimi · Örnek plan']];
    openModal('Demo abonelik planları',[
      '<p>Plan değiştirince mevcut abonelik sona erer ve yeni abonelik başlar; süresi dolmamış indirimler yeni aboneliğe taşınır. Plan seçimi ödeme başlatmaz.</p>',
      plans.map(([p,i,desc])=>`<button class="modal-model ${activeSub().plan===p?'selected':''}" data-plan="${p}">${icon(i)}<div class="grow"><strong>${p}</strong><small>${desc}</small></div>${activeSub().plan===p?'<span class="badge">Seçili</span>':'<span class="muted small">Demo seç</span>'}</button>`).join('')
    ].join(''));
  }
  function attachDiscountModal(){
    const sub=activeSub(),options=state.discounts.filter(d=>discountState(d)!=='expired'&&!subDiscounts(sub).includes(d));
    openModal('İndirim ata',[
      `<p>${sub.plan} aboneliğine katalogdaki bir indirimi ekle. Geçerli ve başlamamış indirimlerin toplamı %100’ü geçemez.</p>`,
      options.length
        ? `<form data-form="attach-discount"><div class="form-field"><label for="field-discount">İndirim</label><select id="field-discount" name="discount">${options.map(d=>`<option value="${d.id}">${escape(d.name)} · %${d.rate} · ${fmtDate(d.validFrom)} – ${d.validTo?fmtDate(d.validTo):'süresiz'}</option>`).join('')}</select></div>${actions('İndirimi ata')}</form>`
        : '<p class="muted small">Atanabilecek indirim yok. Yeni bir indirim tanımlayabilirsin.</p>'
    ].join(''));
  }
  function newDiscountModal(){
    openModal('İndirim tanımla',[
      '<p>Yeni indirim kataloğa eklenir ve etkin aboneliğe atanır. Oran %0 ile %100 arasındadır; bitiş başlangıçtan önce olamaz.</p><form data-form="discount">',
      field('İndirim adı','name','ör. Hackathon indirimi'),
      field('Oran (%)','rate','','number','min="0.01" max="100" step="0.01"'),
      `<div class="split-fields">${dateInput('Başlangıç','validFrom',localInput(new Date().toISOString()).slice(0,10))}${dateInput('Bitiş (isteğe bağlı)','validTo','',false)}</div>`,
      actions('Tanımla ve ata'),'</form>'
    ].join(''));
  }

  U.provide({ activeSub, sidebarUsage });

  U.register({
    state:{
      subscriptions:D.subscriptions.map(x=>({...x})), discounts:D.discounts.map(x=>({...x})), subscriptionDiscounts:D.subscriptionDiscounts.map(x=>({...x})),
      invoices:[], payments:[]
    },
    pages:[ {id:'billing', section:'management', order:30, icon:'card', label:'Faturalandırma', render:billing} ],
    actions:{ 'plans':plansModal, 'attach-discount':attachDiscountModal, 'new-discount':newDiscountModal },
    click:{
      plan:plan=>{
        const old=activeSub();if(old.plan===plan){closeModal();return;}
        const now=new Date().toISOString(),sub={id:'sub_'+uid().replaceAll('-','').slice(0,8),customer:customer().id,plan,startedAt:now,endedAt:null};
        old.endedAt=now;state.subscriptions.push(sub);
        for(const disc of subDiscounts(old).filter(x=>discountState(x)!=='expired'))state.subscriptionDiscounts.push({subscription:sub.id,discount:disc.id});
        closeModal();render();toast(`${plan} demo planı başladı; ${old.plan} aboneliği sona erdi. Ödeme yapılmadı.`);
      },
      detachDiscount:id=>{
        const sub=activeSub(),disc=state.discounts.find(x=>x.id===id);
        state.subscriptionDiscounts=state.subscriptionDiscounts.filter(x=>!(x.subscription===sub.id&&x.discount===disc.id));
        render();toast(`${disc.name} abonelikten kaldırıldı.`);
      },
      invoice:id=>invoiceDetail(state.invoices.find(i=>i.id===id)),
      payInvoice:id=>payModal(state.invoices.find(i=>i.id===id))
    },
    forms:{
      payment:(f,v)=>{
        const inv=state.invoices.find(i=>i.id===f.dataset.invoiceId),amount=round8(Number(v.amount));
        // The reference is the idempotency key: the same submission is never recorded twice.
        if(state.payments.some(p=>p.reference===v.reference)){toast('Bu ödeme zaten işlendi; ikinci tahsilat kaydı oluşturulmadı.');return;}
        if(!Number.isFinite(amount)||amount<=0){toast('Pozitif bir tutar gir.');return;}
        if(amount>remaining(inv)){toast(`Fazla ödeme reddedildi. Kalan tutar ${money(remaining(inv))}.`);return;}
        const status=v.method==='fail'?'failed':'success';
        state.payments.push({id:'PAY-'+uid().replaceAll('-','').slice(0,8),invoice:inv.id,amount,method:v.method,reference:v.reference,status,at:new Date().toISOString()});
        render();
        if(status==='failed'){closeModal();toast('Demo ödeme başarısız oldu; fatura tutarı değişmedi. Gerçek ödeme yapılmadı.');return;}
        closeModal();toast(`${money(amount)} demo ödeme kaydedildi; fatura ${INVOICE_STATUS[invoiceStatus(inv)][0].toLocaleLowerCase('tr')}. Gerçek ödeme yapılmadı.`);
      },
      'attach-discount':(f,v)=>{
        const sub=activeSub(),disc=state.discounts.find(x=>x.id===v.discount);
        if(!disc||subDiscounts(sub).includes(disc)){toast('Bu indirim abonelikte zaten var.');return;}
        if(discountState(disc)==='expired'){toast('Süresi dolmuş indirim atanamaz.');return;}
        if(!fitsDiscountCap(sub,disc)){toast('Toplam indirim oranı %100’ü geçemez.');return;}
        state.subscriptionDiscounts.push({subscription:sub.id,discount:disc.id});closeModal();render();toast(`${disc.name} aboneliğe atandı.`);
      },
      discount:(f,v)=>{
        const sub=activeSub(),rate=Number(v.rate),validFrom=fromLocalInput(`${v.validFrom}T00:00`),validTo=v.validTo?fromLocalInput(`${v.validTo}T00:00`):null;
        if(!Number.isFinite(rate)||rate<=0||rate>100||Math.round(rate*100)!==rate*100){toast('Oran 0’dan büyük, en fazla 100 ve en çok iki ondalıklı olmalı.');return;}
        if(!validFrom){toast('Geçerli bir başlangıç tarihi gir.');return;}
        if(validTo&&validTo<=validFrom){toast('Bitiş tarihi başlangıçtan sonra olmalı.');return;}
        if(state.discounts.some(x=>x.name.toLocaleLowerCase('tr')===v.name.toLocaleLowerCase('tr'))){toast('Bu isimde bir indirim zaten var.');return;}
        const disc={id:'disc_'+uid().replaceAll('-','').slice(0,8),name:v.name,rate,validFrom,validTo};
        if(discountState(disc)==='expired'){toast('Bitiş tarihi geçmiş bir indirim atanamaz.');return;}
        if(!fitsDiscountCap(sub,disc)){toast('Toplam indirim oranı %100’ü geçemez.');return;}
        state.discounts.push(disc);state.subscriptionDiscounts.push({subscription:sub.id,discount:disc.id});closeModal();render();toast(`${disc.name} tanımlandı ve aboneliğe atandı.`);
      }
    },
    on:{ init:()=>{ issueInvoices(); seedPayments(); } }
  });
})();
