/* Genel bakış: kullanım ve maliyet paneli — sahibi: Yavuz Selim Oktar.
   Yalnızca InferenceRequest kayıtlarını okur; kendi tablosu yoktur. Toplamlar sunucudaki kullanım özetinden
   (U.usageOf), seçili ayın günlük sayıları ve son istekler gerektiğinde sunucudan gelir (#66). */
(() => {
  'use strict';
  const U = window.UKUS;
  const { D, state, escape, money, num, pct, compact, icon, ist, monthKey, MONTHS, monthLabel, currentPeriod, shiftMonth, notice, emptyRow, pageHeader, render } = U;
  const { usageOf, usageRows, logMonths, logsTable, providerMark } = U;
  const repaint = () => { if (state.page === 'overview') render(); };

  function overview(){
    const f=state.filters, months=[...new Set([currentPeriod(),...logMonths()])].sort().reverse();
    const scope=month=>({month,project:f.overviewProject}), u=usageOf(scope(f.overviewMonth));
    const prevKey=f.overviewMonth==='all'?null:shiftMonth(f.overviewMonth,-1), prev=prevKey&&months.includes(prevKey)?usageOf(scope(prevKey)):null;
    const filter=new URLSearchParams(f.overviewProject==='all'?{}:{projectId:f.overviewProject});
    if(f.overviewMonth!=='all') filter.set('month',f.overviewMonth);
    const recentUrl=`/api/requests?pageSize=5&${filter}`, recent=U.remote('overview-recent',recentUrl,recentUrl,repaint);
    state.recentLogs=(recent?.items||[]).map(U.toLog);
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
    if(f.overviewMonth==='all') buckets=months.slice().reverse().map(k=>[MONTHS[Number(k.slice(5))-1].slice(0,3),monthLabel(k),usageOf(scope(k)).requests]);
    else { const [y,m]=f.overviewMonth.split('-').map(Number), days=new Date(Date.UTC(y,m,0)).getUTCDate(), counts=Array(days).fill(0);
      const dailyUrl=`/api/requests/daily?${filter}`;
      for(const d of U.remote('overview-daily',dailyUrl,dailyUrl,repaint)||[]) counts[Number(d.day.slice(8))-1]=d.requests;
      buckets=counts.map((c,i)=>[String(i+1),`${i+1} ${MONTHS[m-1]}`,c]); }
    const peak=Math.max(1,...buckets.map(b=>b[2])), every=Math.ceil(buckets.length/8);
    const byModel=D.models.map(m=>{const mu=usageOf({...scope(f.overviewMonth),model:m.id});return [m,mu.input+mu.output];}).filter(([,t])=>t>0).sort((a,b)=>b[1]-a[1]);
    const totalTokens=byModel.reduce((s,[,t])=>s+t,0);
    const byProject=U.visibleProjects().filter(p=>f.overviewProject==='all'||p.id===f.overviewProject).map(p=>[p,usageOf({month:f.overviewMonth,project:p.id})]).filter(([,pu])=>pu.requests||f.overviewProject==='all');
    const periodLabel=f.overviewMonth==='all'?'Tüm dönemler':monthLabel(f.overviewMonth);
    const granularity=f.overviewMonth==='all'?'Aylık':'Günlük';
    return [
      pageHeader('KONSOL / GENEL BAKIŞ','Kullanım ve maliyetler','Kullanımını, maliyetlerini ve modellerini tek bakışta takip et.',`<span class="tag mono muted" data-overview-period>${periodLabel}${f.overviewProject==='all'?'':` · ${escape(U.project(f.overviewProject).name)}`}</span>`),
      '\n      ',notice('Tüm göstergeler bu müşterinin inference kayıtlarından hesaplanır. Maliyete yalnızca başarılı istekler dahildir.'),
      `\n      <div class="filter-bar"><select id="overview-month" aria-label="Dönem">${months.map(k=>`<option value="${k}" ${f.overviewMonth===k?'selected':''}>${monthLabel(k)}${k===currentPeriod()?' (bu dönem)':''}</option>`).join('')}<option value="all" ${f.overviewMonth==='all'?'selected':''}>Tüm dönemler</option></select>`,
      `<select id="overview-project" aria-label="Proje"><option value="all">Tüm projeler</option>${U.projectOptions(f.overviewProject)}</select>${prev?`<span class="result-count">${monthLabel(prevKey)} ile karşılaştırılıyor</span>`:''}</div>`,
      `\n      <div class="stats">${stats.map(([l,v,i,a,foot,key])=>`<div class="stat" data-overview-stat="${key}"><div class="stat-label">${icon(i)}${l}</div><div class="stat-value">${v}</div><div class="stat-foot">${a?`<span>${a}</span>`:''}${foot}</div></div>`).join('')}</div>`,
      `\n      <div class="grid-two"><section class="panel"><div class="panel-head"><h2>Inference aktivitesi</h2><span class="tag muted">${granularity} istek sayısı</span></div>`,
      `<div class="panel-body"><div class="chart" role="img" aria-label="${periodLabel} için ${granularity.toLocaleLowerCase('tr')} istek sayısı grafiği">${buckets.map(([short,long,c],i)=>`<div class="bar" style="height:${Math.max(c?4:1,c/peak*100)}%" title="${long}: ${num(c)} istek">${i%every===0?`<span>${short}</span>`:''}</div>`).join('')}</div>`,
      `<div class="row between muted small"><span><span class="dot" style="margin-right:6px"></span>En yoğun: ${num(Math.max(0,...buckets.map(b=>b[2])))} istek</span><span class="mono">${periodLabel}</span></div></div></section>`,
      '\n      <section class="panel"><div class="panel-head"><h2>Model dağılımı</h2><span class="muted small">Token bazında</span></div>',
      `<div class="panel-body distribution" data-model-distribution>${byModel.length?byModel.map(([m,t])=>{const p=t/totalTokens*100;return `<div><div class="distribution-label"><div class="row gap-sm">${providerMark(m)}${escape(m.name)}</div><span>${pct(p)}</span></div><div class="usage-track"><div class="usage-fill" style="width:${p}%;opacity:${p/65+.3}"></div></div></div>`;}).join(''):'<p class="muted small">Bu dönemde kullanım yok.</p>'}</div></section></div>`,
      `\n      <section class="panel" style="margin-bottom:24px"><div class="panel-head"><h2>Proje bazında kullanım</h2><span class="muted small">${periodLabel}</span></div>`,
      '<div class="table-wrap"><table><thead><tr><th>Proje</th><th>İstek</th><th>Giriş / çıkış token</th><th>Cache hit</th><th>Hata</th><th>Maliyet</th></tr></thead>',
      `<tbody>${byProject.map(([p,pu])=>`<tr data-project-usage="${escape(p.id)}"><td><div class="row"><span class="project-dot ${p.color}"></span>${escape(p.name)}</div></td><td class="mono">${num(pu.requests)}</td><td class="mono">${compact(pu.input)} <span class="muted">/</span> ${compact(pu.output)}</td><td class="mono">${compact(pu.cache)}</td><td class="mono">${num(pu.errors)}</td><td class="mono">${money(pu.cost)}</td></tr>`).join('')||emptyRow(6,'Bu dönemde kullanım yok.')}</tbody></table></div></section>`,
      `\n      <section class="panel"><div class="panel-head"><h2>Son inference istekleri</h2><button class="context-link" data-page="logs">Tüm kayıtlar ${icon('external')}</button></div>${recent?logsTable(state.recentLogs):'<p class="muted small" style="padding:16px 20px">Son istekler yükleniyor…</p>'}</section>`
    ].join('');
  }

  U.register({
    filters:{ overviewMonth:currentPeriod(), overviewProject:'all' },
    pages:[ {id:'overview', section:'inference', order:20, icon:'grid', label:'Genel bakış', render:overview} ],
    change:{ '#overview-month, #overview-project':el=>{state.filters[el.id==='overview-month'?'overviewMonth':'overviewProject']=el.value;render();} },
    on:{ account:()=>{ state.filters.overviewProject='all'; } }
  });
})();
