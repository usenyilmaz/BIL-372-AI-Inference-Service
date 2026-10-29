/* All prices, statistics, people and responses are illustrative demo data. */
window.UKUS_DEMO = {
  // Customer is either an organization or an individual, never both (complete, disjoint subtypes).
  customers: [
    { id: 'org-ukus', type: 'organization', name: 'UKUŞ Workspace', email: 'billing@example.com', budget: 100 },
    { id: 'ind-demo', type: 'individual', name: 'Demo Kullanıcı', email: 'user@example.com', budget: 20 }
  ],
  // At most one active subscription (endedAt null) per customer; a plan change ends it and starts a new one.
  subscriptions: [
    { id: 'sub_org_1', customer: 'org-ukus', plan: 'Developer', startedAt: '2026-06-30T21:00:00.000Z', endedAt: '2026-08-31T21:00:00.000Z' },
    { id: 'sub_org_2', customer: 'org-ukus', plan: 'Team', startedAt: '2026-08-31T21:00:00.000Z', endedAt: null },
    { id: 'sub_ind_1', customer: 'ind-demo', plan: 'Developer', startedAt: '2026-07-31T21:00:00.000Z', endedAt: null }
  ],
  // Discount rates are percentages (0–100]; validTo is exclusive and optional.
  discounts: [
    { id: 'disc_student', name: 'Öğrenci indirimi', rate: 10, validFrom: '2026-06-30T21:00:00.000Z', validTo: null },
    { id: 'disc_launch', name: 'Lansman indirimi', rate: 5, validFrom: '2026-06-30T21:00:00.000Z', validTo: '2026-09-30T21:00:00.000Z' },
    { id: 'disc_academic', name: 'Akademik ortaklık', rate: 15, validFrom: '2026-06-30T21:00:00.000Z', validTo: null },
    { id: 'disc_volume', name: 'Hacim indirimi', rate: 80, validFrom: '2026-06-30T21:00:00.000Z', validTo: null }
  ],
  subscriptionDiscounts: [
    { subscription: 'sub_org_1', discount: 'disc_launch' },
    { subscription: 'sub_org_2', discount: 'disc_student' },
    { subscription: 'sub_org_2', discount: 'disc_launch' },
    { subscription: 'sub_ind_1', discount: 'disc_student' }
  ],
  // One active inference request occupies one instance in its provider's pool.
  // These are service demo capacities, not real vendor limits.
  providers: [
    { id: 'anthropic', name: 'Anthropic', email: 'partners@anthropic.example.com', maxInstances: 4 },
    { id: 'openai', name: 'OpenAI', email: 'partners@openai.example.com', maxInstances: 6 },
    { id: 'google', name: 'Google', email: 'partners@google.example.com', maxInstances: 8 },
    { id: 'deepseek', name: 'DeepSeek', email: 'partners@deepseek.example.com', maxInstances: 3 },
    { id: 'meta', name: 'Meta', email: 'partners@meta.example.com', maxInstances: 2 },
    { id: 'mistral', name: 'Mistral', email: 'partners@mistral.example.com', maxInstances: 2 }
  ],
  models: [
    { id: 'claude-sonnet', name: 'Claude Sonnet', version: 'claude-sonnet-demo', providerId: 'anthropic', letter: 'A', color: 'peach', desc: 'Kod, analiz ve günlük işler için dengeli bir model.', context: '200K', latency: '0.82 s', tags: ['Kod', 'Görsel', 'Araç kullanımı'] },
    { id: 'gpt-4o', name: 'GPT-4o', version: 'gpt-4o-demo', providerId: 'openai', letter: '◎', color: 'mint', desc: 'Metin ve görsellerle çok yönlü problem çözümü.', context: '128K', latency: '0.64 s', tags: ['Çok modlu', 'Görsel', 'Araç kullanımı'] },
    { id: 'gemini-flash', name: 'Gemini Flash', version: 'gemini-flash-demo', providerId: 'google', letter: '✦', color: 'blue', desc: 'Düşük gecikme, geniş bağlam ve hızlı yanıtlar.', context: '1M', latency: '0.42 s', tags: ['Hızlı', 'Görsel', 'Uzun bağlam'] },
    { id: 'deepseek', name: 'DeepSeek V3', version: 'deepseek-v3-demo', providerId: 'deepseek', letter: '≈', color: 'blue', desc: 'Kodlama ve metin görevlerinde verimli inference.', context: '128K', latency: '0.91 s', tags: ['Kod', 'Ekonomik', 'Açık ağırlık'] },
    { id: 'llama', name: 'Llama 3.3', version: 'llama-3.3-demo', providerId: 'meta', letter: '∞', color: 'violet', desc: 'Esnek geliştirme için açık ağırlıklı bir model.', context: '128K', latency: '0.58 s', tags: ['Açık ağırlık', 'Metin'] },
    { id: 'mistral', name: 'Mistral Large', version: 'mistral-large-demo', providerId: 'mistral', letter: 'M', color: 'orange', desc: 'Çok dilli uygulamalar ve yapılandırılmış çıktılar.', context: '128K', latency: '0.76 s', tags: ['Çok dilli', 'JSON', 'Araç kullanımı'] }
  ],
  // Price periods (USD / 1M tokens). A period applies from validFrom until the next period of the same model.
  // A used period is never edited; a price change opens a new period. Requests keep the priceId they were charged with.
  prices: [
    { id: 'price_claude-sonnet_1', model: 'claude-sonnet', input: 3.6, output: 18, cache: 0.36, validFrom: '2026-06-30T21:00:00.000Z' },
    { id: 'price_claude-sonnet_2', model: 'claude-sonnet', input: 3, output: 15, cache: 0.3, validFrom: '2026-09-30T21:00:00.000Z' },
    { id: 'price_gpt-4o_1', model: 'gpt-4o', input: 5, output: 15, cache: 2.5, validFrom: '2026-06-30T21:00:00.000Z' },
    { id: 'price_gpt-4o_2', model: 'gpt-4o', input: 2.5, output: 10, cache: 1.25, validFrom: '2026-09-30T21:00:00.000Z' },
    { id: 'price_gemini-flash_1', model: 'gemini-flash', input: 0.35, output: 3, cache: 0.09, validFrom: '2026-06-30T21:00:00.000Z' },
    { id: 'price_gemini-flash_2', model: 'gemini-flash', input: 0.3, output: 2.5, cache: 0.075, validFrom: '2026-09-30T21:00:00.000Z' },
    { id: 'price_deepseek_1', model: 'deepseek', input: 0.27, output: 1.1, cache: 0.07, validFrom: '2026-06-30T21:00:00.000Z' },
    { id: 'price_llama_1', model: 'llama', input: 0.59, output: 0.79, cache: 0.15, validFrom: '2026-06-30T21:00:00.000Z' },
    { id: 'price_mistral_1', model: 'mistral', input: 2, output: 6, cache: 0.5, validFrom: '2026-06-30T21:00:00.000Z' }
  ],
  // Organization users and teams. Membership (OrgUserTeam) and team projects (TeamProject) are many-to-many.
  teams: [
    { id: 'team_platform', organization: 'org-ukus', name: 'Platform' },
    { id: 'team_research', organization: 'org-ukus', name: 'Araştırma' }
  ],
  members: [
    { id: 'user_1', organization: 'org-ukus', name: 'Demo Kullanıcı', email: 'user@example.com', role: 'Yönetici', teams: ['team_platform', 'team_research'] },
    { id: 'user_2', organization: 'org-ukus', name: 'Platform Üyesi', email: 'platform@example.com', role: 'Geliştirici', teams: ['team_platform'] },
    { id: 'user_3', organization: 'org-ukus', name: 'Araştırma Üyesi', email: 'research@example.com', role: 'Geliştirici', teams: ['team_research'] }
  ],
  // Every project belongs to exactly one customer. Individual projects have no team.
  projects: [
    { id: 'inference', name: 'inference-service', desc: 'Ana uygulama ve model deneyleri', color: 'green', customer: 'org-ukus', teams: ['team_platform'] },
    { id: 'research', name: 'research-lab', desc: 'Model değerlendirme çalışmaları', color: 'purple', customer: 'org-ukus', teams: ['team_research', 'team_platform'] },
    { id: 'personal', name: 'personal-sandbox', desc: 'Kişisel denemeler', color: 'orange', customer: 'ind-demo', teams: [] }
  ],
  // Each key belongs to one project. Only the masked form is kept; a revoked key cannot start new requests.
  keys: [
    { id: 'key_demo_1', name: 'development-key', project: 'inference', masked: 'uk_demo_••••••••a9f2', createdAt: '2026-07-28T09:12:00.000Z', revokedAt: null },
    { id: 'key_demo_2', name: 'research-key', project: 'research', masked: 'uk_demo_••••••••b4c8', createdAt: '2026-07-30T13:40:00.000Z', revokedAt: null },
    { id: 'key_demo_3', name: 'sandbox-key', project: 'personal', masked: 'uk_demo_••••••••c71d', createdAt: '2026-07-31T18:05:00.000Z', revokedAt: null },
    { id: 'key_demo_4', name: 'old-ci-key', project: 'inference', masked: 'uk_demo_••••••••0e5b', createdAt: '2026-07-25T08:00:00.000Z', revokedAt: '2026-09-15T07:30:00.000Z' }
  ],
  // Times are stored in UTC (ISO 8601); the interface shows them in Europe/Istanbul time.
  // Status is one of running, success, error or cancelled. Only successful requests are charged.
  logs: [
    { id: 'req_8f2a91', project: 'inference', model: 'claude-sonnet', createdAt: '2026-10-25T11:32:08.000Z', input: 1248, output: 486, cache: 768, duration: 820, status: 'success' },
    { id: 'req_7c1b42', project: 'inference', model: 'gpt-4o', createdAt: '2026-10-25T11:30:42.000Z', input: 864, output: 312, cache: 256, duration: 640, status: 'success' },
    { id: 'req_6d3e18', project: 'research', model: 'gemini-flash', createdAt: '2026-10-25T11:28:16.000Z', input: 2104, output: 728, cache: 1024, duration: 420, status: 'success' },
    { id: 'req_5a9f03', project: 'personal', model: 'deepseek', createdAt: '2026-10-25T11:25:51.000Z', input: 0, output: 0, cache: 0, duration: 3000, status: 'error' },
    { id: 'req_4b8c77', project: 'inference', model: 'claude-sonnet', createdAt: '2026-10-25T11:24:03.000Z', input: 1820, output: 624, cache: 1024, duration: 910, status: 'success' },
    { id: 'req_3e2d61', project: 'research', model: 'llama', createdAt: '2026-10-25T11:21:19.000Z', input: 640, output: 218, cache: 0, duration: 580, status: 'success' },
    { id: 'req_2f1a84', project: 'inference', model: 'gpt-4o', createdAt: '2026-10-25T11:18:44.000Z', input: 948, output: 380, cache: 512, duration: 710, status: 'success' }
  ],
  connections: [
    { id: 'docs', name: 'Documentation', desc: 'Proje dokümantasyonunda ara', url: 'https://docs.example.com/mcp', icon: 'book', enabled: true, tools: 4, project: 'inference' },
    { id: 'files', name: 'Filesystem', desc: 'Çalışma alanındaki dosyaları keşfet', url: 'https://files.example.com/mcp', icon: 'folder', enabled: true, tools: 6, project: 'inference' },
    { id: 'research-docs', name: 'Research docs', desc: 'Araştırma notlarını keşfet', url: 'https://research.example.com/mcp', icon: 'book', enabled: true, tools: 3, project: 'research' }
  ]
};

// Deterministic demo history (1 Aug – 24 Oct 2026) so usage, logs and invoices have several periods.
(function seedHistory(D) {
  let seed = 372;
  const rand = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pick = list => list[Math.floor(rand() * list.length)];
  const plan = { inference: [2, 4, ['claude-sonnet', 'claude-sonnet', 'gpt-4o', 'gemini-flash']], research: [1, 2, ['gemini-flash', 'llama', 'mistral', 'gpt-4o']], personal: [0, 1, ['deepseek', 'gemini-flash']] };
  const history = [];
  let n = 0;
  for (let day = Date.UTC(2026, 7, 1); day < Date.UTC(2026, 9, 25); day += 864e5) {
    for (const [project, [min, max, models]] of Object.entries(plan)) {
      const count = min + Math.floor(rand() * (max - min + 1));
      for (let i = 0; i < count; i++) {
        const roll = rand(), status = roll < 0.04 ? 'error' : roll < 0.06 ? 'cancelled' : 'success';
        const input = 800 + Math.floor(rand() * 23000), cache = Math.floor(input * rand() * 0.6);
        // Istanbul 08:00–22:00 is 05:00–19:00 UTC.
        const createdAt = new Date(day + (5 * 3600 + Math.floor(rand() * 14 * 3600)) * 1000).toISOString();
        history.push({ id: 'req_' + (++n).toString(16).padStart(6, '0'), project, model: pick(models), createdAt,
          input: status === 'error' ? 0 : input, output: status === 'success' ? 150 + Math.floor(rand() * 2900) : 0,
          cache: status === 'error' ? 0 : cache, duration: 300 + Math.floor(rand() * 3700), status });
      }
    }
  }
  D.logs = [...D.logs, ...history].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  // Each request is made with one of its project's keys; the CI key was used until it was revoked.
  const keyFor = { inference: 'key_demo_1', research: 'key_demo_2', personal: 'key_demo_3' };
  // A request uses the latest price period that started before it.
  const priceAt = (model, at) => D.prices.filter(p => p.model === model && p.validFrom <= at).sort((a, b) => b.validFrom.localeCompare(a.validFrom))[0];
  for (const log of D.logs) log.priceId = priceAt(log.model, log.createdAt).id;
  for (const log of D.logs) log.key = log.project === 'inference' && log.createdAt < '2026-09-15' && rand() < 0.35 ? 'key_demo_4' : keyFor[log.project];
})(window.UKUS_DEMO);
