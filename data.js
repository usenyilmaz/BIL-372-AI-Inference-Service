/* All prices, statistics, people and responses are illustrative demo data. */
window.UKUS_DEMO = {
  // Customer is either an organization or an individual, never both (complete, disjoint subtypes).
  customers: [
    { id: 'org-ukus', type: 'organization', name: 'UKUŞ Workspace', email: 'billing@example.com', plan: 'Team' },
    { id: 'ind-demo', type: 'individual', name: 'Demo Kullanıcı', email: 'user@example.com', plan: 'Developer' }
  ],
  // One active inference request occupies one instance in its provider's pool.
  // These are service demo capacities, not real vendor limits.
  providers: [
    { id: 'anthropic', name: 'Anthropic', maxInstances: 4 },
    { id: 'openai', name: 'OpenAI', maxInstances: 6 },
    { id: 'google', name: 'Google', maxInstances: 8 },
    { id: 'deepseek', name: 'DeepSeek', maxInstances: 3 },
    { id: 'meta', name: 'Meta', maxInstances: 2 },
    { id: 'mistral', name: 'Mistral', maxInstances: 2 }
  ],
  models: [
    { id: 'claude-sonnet', name: 'Claude Sonnet', version: 'claude-sonnet-demo', providerId: 'anthropic', letter: 'A', color: 'peach', desc: 'Kod, analiz ve günlük işler için dengeli bir model.', input: 3, output: 15, cache: 0.3, context: '200K', latency: '0.82 s', tags: ['Kod', 'Görsel', 'Araç kullanımı'] },
    { id: 'gpt-4o', name: 'GPT-4o', version: 'gpt-4o-demo', providerId: 'openai', letter: '◎', color: 'mint', desc: 'Metin ve görsellerle çok yönlü problem çözümü.', input: 2.5, output: 10, cache: 1.25, context: '128K', latency: '0.64 s', tags: ['Çok modlu', 'Görsel', 'Araç kullanımı'] },
    { id: 'gemini-flash', name: 'Gemini Flash', version: 'gemini-flash-demo', providerId: 'google', letter: '✦', color: 'blue', desc: 'Düşük gecikme, geniş bağlam ve hızlı yanıtlar.', input: 0.3, output: 2.5, cache: 0.075, context: '1M', latency: '0.42 s', tags: ['Hızlı', 'Görsel', 'Uzun bağlam'] },
    { id: 'deepseek', name: 'DeepSeek V3', version: 'deepseek-v3-demo', providerId: 'deepseek', letter: '≈', color: 'blue', desc: 'Kodlama ve metin görevlerinde verimli inference.', input: 0.27, output: 1.1, cache: 0.07, context: '128K', latency: '0.91 s', tags: ['Kod', 'Ekonomik', 'Açık ağırlık'] },
    { id: 'llama', name: 'Llama 3.3', version: 'llama-3.3-demo', providerId: 'meta', letter: '∞', color: 'violet', desc: 'Esnek geliştirme için açık ağırlıklı bir model.', input: 0.59, output: 0.79, cache: 0.15, context: '128K', latency: '0.58 s', tags: ['Açık ağırlık', 'Metin'] },
    { id: 'mistral', name: 'Mistral Large', version: 'mistral-large-demo', providerId: 'mistral', letter: 'M', color: 'orange', desc: 'Çok dilli uygulamalar ve yapılandırılmış çıktılar.', input: 2, output: 6, cache: 0.5, context: '128K', latency: '0.76 s', tags: ['Çok dilli', 'JSON', 'Araç kullanımı'] }
  ],
  // Every project belongs to exactly one customer. Individual projects have no team.
  projects: [
    { id: 'inference', name: 'inference-service', desc: 'Ana uygulama ve model deneyleri', color: 'green', customer: 'org-ukus', team: 'Platform', requests: '12.840', cost: 24.68 },
    { id: 'research', name: 'research-lab', desc: 'Model değerlendirme çalışmaları', color: 'purple', customer: 'org-ukus', team: 'Araştırma', requests: '4.216', cost: 12.4 },
    { id: 'personal', name: 'personal-sandbox', desc: 'Kişisel denemeler', color: 'orange', customer: 'ind-demo', team: null, requests: '1.204', cost: 3.12 }
  ],
  logs: [
    { id: 'req_8f2a91', project: 'inference', model: 'claude-sonnet', time: '14:32:08', input: 1248, output: 486, cache: 768, duration: 820, status: 'success' },
    { id: 'req_7c1b42', project: 'inference', model: 'gpt-4o', time: '14:30:42', input: 864, output: 312, cache: 256, duration: 640, status: 'success' },
    { id: 'req_6d3e18', project: 'research', model: 'gemini-flash', time: '14:28:16', input: 2104, output: 728, cache: 1024, duration: 420, status: 'success' },
    { id: 'req_5a9f03', project: 'personal', model: 'deepseek', time: '14:25:51', input: 0, output: 0, cache: 0, duration: 3000, status: 'error' },
    { id: 'req_4b8c77', project: 'inference', model: 'claude-sonnet', time: '14:24:03', input: 1820, output: 624, cache: 1024, duration: 910, status: 'success' },
    { id: 'req_3e2d61', project: 'research', model: 'llama', time: '14:21:19', input: 640, output: 218, cache: 0, duration: 580, status: 'success' },
    { id: 'req_2f1a84', project: 'inference', model: 'gpt-4o', time: '14:18:44', input: 948, output: 380, cache: 512, duration: 710, status: 'success' }
  ],
  connections: [
    { id: 'docs', name: 'Documentation', desc: 'Proje dokümantasyonunda ara', url: 'https://docs.example.com/mcp', icon: 'book', enabled: true, tools: 4, project: 'inference' },
    { id: 'files', name: 'Filesystem', desc: 'Çalışma alanındaki dosyaları keşfet', url: 'https://files.example.com/mcp', icon: 'folder', enabled: true, tools: 6, project: 'inference' },
    { id: 'research-docs', name: 'Research docs', desc: 'Araştırma notlarını keşfet', url: 'https://research.example.com/mcp', icon: 'book', enabled: true, tools: 3, project: 'research' }
  ]
};
