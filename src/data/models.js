/* Sağlayıcı, model ve fiyat seed verisi — sahibi: Ural Şenyılmaz. All prices, statistics, people and responses are illustrative demo data. */
window.UKUS_DEMO = window.UKUS_DEMO || {};
Object.assign(window.UKUS_DEMO, {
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
  ]
});
