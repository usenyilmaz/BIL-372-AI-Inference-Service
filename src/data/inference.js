/* Inference isteği seed verisi — sahibi: Ural Şenyılmaz. All prices, statistics, people and responses are illustrative demo data. */
window.UKUS_DEMO = window.UKUS_DEMO || {};
Object.assign(window.UKUS_DEMO, {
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
  ]
});

// Needs models.js (prices) and access.js (key ids) to be loaded first.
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
