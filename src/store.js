/* Hesabın verilerini API'den alır ve ekranların okuduğu `state` / `D` biçimine çevirir — sahibi: Yavuz Selim Oktar.

   U.load()   girişten sonra bir kez: hesap türüne göre gereken bütün uçları paralel çağırır.
   U.reload() bir yazmadan sonra: aynı yükleme, ardından sayfa yeniden çizilir. Yazmalar az ve küçük olduğu için
              tek tek kayıt yamamak yerine tümünü yeniden okumak, ekranın veritabanıyla aynı kalmasını garanti eder.

   Kimlikler ekranlarda metindir ("12"); API'ye geri gönderilirken Number() ile çevrilir. Tutarlar API'den metin olarak
   gelir ("1.25000000") ve burada sayıya çevrilir; yalnızca gösterim içindir, hesap veritabanında yapılır. */
(() => {
  'use strict';
  const U = window.UKUS;
  const { D, state, api } = U;

  const id = value => (value == null ? null : String(value));
  const amount = value => Number(value || 0);
  const COLORS = ['peach', 'mint', 'blue', 'violet', 'orange'];
  const PROJECT_COLORS = ['green', 'purple', 'orange'];
  const ROLE = { admin: 'Yönetici', developer: 'Geliştirici', viewer: 'Görüntüleyici' };
  const optional = promise => promise.catch(() => null);   // yetkinin yetmediği ek bilgi (ör. görüntüleyici) boş kalır

  // İstek satırları toplu indirilmez (#66): genel bakış, kartlar ve anahtarlar sunucudaki özetten (/api/requests/summary)
  // hesaplanır; kayıt listesi ve son istekler gerektiğinde sayfa sayfa istenir (U.remote).
  const remotes = new Map();
  // slot için key'e ait yanıt geldiyse onu döner; gelmediyse isteği bir kez başlatır, yanıt gelince onData çağrılır.
  function remote(slot, key, url, onData) {
    const r = remotes.get(slot) || {};
    remotes.set(slot, r);
    if (r.key === key) return r.data;
    if (r.pending !== key) {
      r.pending = key;
      api(url).then(data => {
        if (r.pending !== key || remotes.get(slot) !== r) return;
        Object.assign(r, { key, data, pending: null });
        onData(data);
      }).catch(error => { if (r.pending === key) r.pending = null; if (U.user) U.toast(error.message || 'Kayıtlar alınamadı.'); });
    }
    return undefined;
  }
  // Sunucu kaydı → ekran kaydı (istek kayıtları ve son istekler).
  const toLog = r => {
    const modelId = id(r.modelId);
    return {
      id: id(r.id), project: id(r.projectId), key: id(r.keyId), keyLabel: r.keyLabel, model: modelId,
      providerId: D.models.find(m => m.id === modelId)?.providerId, createdAt: r.createdAt, finishedAt: r.finishedAt,
      input: r.inputTokens, output: r.outputTokens, cache: r.cacheHitTokens, duration: r.durationMs,
      status: r.status, errorCode: r.errorCode, served: r.servedModel, realCost: amount(r.cost),
      priceId: periodAt(modelId, r.createdAt)?.id
    };
  };
  const toUsage = r => ({
    period: r.period, key: id(r.keyId), project: id(r.projectId), model: id(r.modelId), requests: r.requests, success: r.success,
    errors: r.errors, cancelled: r.cancelled, input: r.inputTokens, output: r.outputTokens, cache: r.cacheHitTokens,
    cost: amount(r.cost), lastAt: r.lastAt
  });

  // Katalog modeli → ekran modeli. Sağlayıcı rengi ve harfi kimlikten türetilir (aynı sağlayıcı hep aynı renk).
  const toModel = (m, active = true) => ({
    id: id(m.id), name: m.name, providerId: id(m.providerId), active, servedBy: m.servedBy || 'local', contextLength: m.contextLength || null,
    letter: (m.providerName || m.name || '?').trim()[0].toLocaleUpperCase('tr'), color: COLORS[Number(m.providerId) % COLORS.length]
  });
  const toPeriod = (modelId, p) => ({ id: id(p.id), model: id(modelId), input: amount(p.inputPrice), output: amount(p.outputPrice), cache: amount(p.cacheHitPrice), validFrom: p.validFrom });
  async function catalog(models, pricesOf) {
    D.models.splice(0, Infinity, ...models);
    const periods = await Promise.all(models.map(m => pricesOf(m.id).catch(() => [])));
    D.prices.splice(0, Infinity, ...periods.flatMap((list, i) => list.map(p => toPeriod(models[i].id, p))));
  }
  // Kayıtta geçen ama katalogda olmayan (yayından kalkmış) modeller kayıtların okunabilmesi için eklenir.
  function rememberRetired(requests) {
    for (const r of requests) {
      if (D.models.some(m => m.id === id(r.modelId))) continue;
      D.models.push({ id: id(r.modelId), name: r.modelName, providerId: `name:${r.providerName}`, active: false, letter: r.providerName[0], color: 'violet' });
      if (!state.providers.some(p => p.id === `name:${r.providerName}`)) state.providers.push({ id: `name:${r.providerName}`, name: r.providerName });
    }
  }
  // Fiyat dönemi kayıtta yok; isteğin başladığı anda geçerli olan dönem bulunur (fiyat ayrıntısı penceresi için).
  const periodAt = (modelId, at) => D.prices.filter(p => p.model === modelId && p.validFrom <= at).sort((a, b) => b.validFrom.localeCompare(a.validFrom))[0];

  async function customer(user) {
    const org = user.kind === 'organization', admin = user.role === 'admin';
    const [projects, keys, connections, models, summary, config] = await Promise.all([
      api('/api/projects'), api('/api/keys'), api('/api/mcp/connections'), api('/api/models'), api('/api/requests/summary'),
      optional(api('/api/inference/config'))
    ]);
    const [orgInfo, teams, members, subscription, discounts, invoices, balance, history] = await Promise.all([
      org ? api('/api/org') : null, org ? api('/api/org/teams') : [], org ? api('/api/org/members') : [],
      org ? api('/api/subscription') : null, org ? optional(api('/api/discounts')) : [], org ? api('/api/invoices') : [],
      org ? null : api('/api/balance'), org ? [] : api('/api/balance/history')
    ]);
    const details = await Promise.all(invoices.map(i => optional(api(`/api/invoices/${i.id}`))));
    const customerId = id(user.customerId);

    state.account = user.kind;
    state.customers = [{ id: customerId, type: user.kind, name: org ? orgInfo.name : user.name, email: user.email }];
    state.teams = teams.map(t => ({ id: id(t.id), organization: customerId, name: t.name }));
    state.members = members.map(m => ({ id: id(m.id), organization: customerId, name: m.fullName, email: m.email, role: ROLE[m.role], roleKey: m.role, teams: m.teams.map(t => id(t.id)) }));
    state.projects = projects.map((p, i) => ({ id: id(p.id), name: p.name, color: PROJECT_COLORS[i % PROJECT_COLORS.length], customer: customerId, teams: (p.teamIds || []).map(id) }));
    if (!state.projects.some(p => p.id === state.project)) state.project = state.projects[0]?.id ?? null;
    state.keys = keys.map(k => ({ id: id(k.id), name: k.label, project: id(k.projectId), masked: `uk_••••••••${k.hint}`, owner: k.ownerName, ownerId: id(k.ownerUserId), createdAt: k.createdAt, revokedAt: k.revokedAt }));
    state.connections = connections.map(c => ({ id: id(c.id), name: c.name, url: c.serverUrl, project: id(c.projectId), icon: 'plug', enabled: c.isEnabled }));

    state.providers = [...new Map(models.map(m => [id(m.providerId), { id: id(m.providerId), name: m.providerName }])).values()];
    await catalog(models.map(m => toModel(m)), modelId => api(`/api/models/${modelId}/prices`));
    rememberRetired(summary);
    if (!D.models.some(m => m.id === state.model && m.active)) state.model = D.models.find(m => m.active)?.id ?? null;
    state.inference = config || { servedModel: null };

    state.usage = summary.map(toUsage);
    // state.logs yalnızca bu sekmede akmakta olan istekleri tutar; sunucudaki kayıtlar sayfa sayfa gelir.
    state.logs = [...state.pending.values()].map(p => p.log);

    const current = subscription?.current;
    state.subscriptions = (subscription?.history || []).map(s => ({ id: id(s.id), customer: customerId, plan: s.plan, startedAt: s.startedAt, endedAt: s.endedAt }));
    const known = new Map((discounts || []).map(d => [id(d.id), d]));
    for (const d of subscription?.discounts || []) known.set(id(d.id), d);
    state.discounts = [...known.values()].map(d => ({ id: id(d.id), name: d.name, rate: amount(d.rate), validFrom: d.validFrom, validTo: d.validTo }));
    state.subscriptionDiscounts = current ? subscription.discounts.map(d => ({ subscription: id(current.id), discount: id(d.id) })) : [];
    state.appliedRate = amount(subscription?.appliedRate);
    state.invoices = invoices.map((i, n) => ({
      id: id(i.id), number: `INV-${i.period}`, customer: customerId, period: i.period, issuedAt: i.issuedAt,
      subtotal: amount(i.subtotal), rate: amount(i.discountRate), discount: amount(i.discountAmount), total: amount(i.total),
      paid: amount(i.paid), remaining: amount(i.remaining), status: i.status,
      items: (details[n]?.items || []).map(x => ({ model: x.model, requests: x.requests, amount: amount(x.amount) }))
    }));
    state.payments = invoices.flatMap((i, n) => (details[n]?.payments || []).map(p => ({ id: id(p.id), invoice: id(i.id), amount: amount(p.amount), method: p.method, reference: p.reference, status: p.status, at: p.paidAt })));
    state.balance = balance ? { available: amount(balance.available), history: history.map(h => ({ at: h.at, kind: h.kind, amount: amount(h.amount), requests: h.requests })) } : null;
    state.canManage = !org || admin;
    state.spend = {};
    if (org) await U.spendReport(state.filters.spendMonth);
  }

  async function provider() {
    const [profile, models] = await Promise.all([api('/api/provider'), api('/api/provider/models')]);
    const pid = id(profile.id);
    state.providers = [{ id: pid, name: profile.name, email: profile.email, maxInstances: profile.maxInstances, running: profile.running,
      endpointUrl: profile.endpointUrl, hasEndpointKey: profile.hasEndpointKey }];
    state.managedProvider = pid;
    await catalog(models.map(m => ({ ...toModel({ ...m, providerId: profile.id, providerName: profile.name }, m.isActive), running: m.running })),
      modelId => api(`/api/provider/models/${modelId}/prices`));
    state.providerStats = {};
    await U.providerStats(state.filters.providerMonth);
  }

  async function admin() {
    const [models, discounts, applications] = await Promise.all([api('/api/models'), api('/api/discounts'), api('/api/admin/provider-applications')]);
    state.applications = applications;
    state.providers = [...new Map(models.map(m => [id(m.providerId), { id: id(m.providerId), name: m.providerName }])).values()];
    await catalog(models.map(m => toModel(m)), modelId => api(`/api/models/${modelId}/prices`));
    state.discounts = discounts.map(d => ({ id: id(d.id), name: d.name, rate: amount(d.rate), validFrom: d.validFrom, validTo: d.validTo, state: d.state }));
  }

  async function load() {
    const user = U.user;
    remotes.clear();   // yazmadan sonra kayıt sayfaları ve günlük sayılar yeniden istenir
    if (user.customerId) { await customer(user); await U.historyLoad(); }
    else if (user.kind === 'provider') await provider();
    else await admin();
    U.emit('load');
  }
  async function reload() {
    await load();
    if (U.user) U.render();
  }

  U.provide({ load, reload, remote, toLog });
})();
