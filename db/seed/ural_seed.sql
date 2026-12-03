-- ural_seed.sql — sahibi: Ural Şenyılmaz. 50_business_rules.sql'den sonra çalışır.
-- Beklenti: project_id 1 ve 2 kimlik seed'inden gelir (Anıl ile netleştirilecek). Yoksa FK hatasıyla durur.
-- key_hash değerleri örnek metinlerin özetidir; gerçek anahtar veya kimlik bilgisi yoktur.

-- Sağlayıcının e-postası giriş hesabındadır (account); hesaplar parolasızdır (giriş yapamaz).
INSERT INTO account (account_type, email) VALUES
  ('provider', 'partners@anthropic.example.com'),
  ('provider', 'partners@openai.example.com');
INSERT INTO provider (provider_id, account_id, name, max_instances)
  SELECT 1, account_id, 'Anthropic', 4 FROM account WHERE email = 'partners@anthropic.example.com'
  UNION ALL SELECT 2, account_id, 'OpenAI', 6 FROM account WHERE email = 'partners@openai.example.com';

-- Aynı sağlayıcıda iki model: ortak kapasite havuzu.
-- context_length: modelin bağlam penceresi (token, #52).
INSERT INTO ai_model (model_id, provider_id, name, context_length) VALUES
  (1, 1, 'Claude Sonnet', 200000),
  (2, 1, 'Claude Haiku', 200000),
  (3, 2, 'GPT-4o', 128000);

-- İki fiyat dönemi (arayüzdeki dönemlerle aynı: 1 Temmuz ve 1 Ekim 2026, Europe/Istanbul).
INSERT INTO model_price (price_id, model_id, input_price, output_price, cache_hit_price, valid_from) VALUES
  (1, 1, 3.60000000, 18.00000000, 0.36000000, '2026-06-30 21:00:00.000000'),
  (2, 1, 3.00000000, 15.00000000, 0.30000000, '2026-09-30 21:00:00.000000'),
  (3, 2, 1.00000000,  5.00000000, 0.10000000, '2026-06-30 21:00:00.000000'),
  (4, 3, 5.00000000, 15.00000000, 2.50000000, '2026-06-30 21:00:00.000000'),
  (5, 3, 2.50000000, 10.00000000, 1.25000000, '2026-09-30 21:00:00.000000');

-- Çalışma alanındaki diğer modeller. Arayüz isteği model adıyla gönderir; ad katalogda
-- yoksa 404 döner (#39). Adlar, sağlayıcılar, kapasiteler ve fiyatlar arayüzdekiyle aynıdır. Beta: yanıtı bütün
-- modeller için yerel model üretir. Kimlikler 11'den başlar; örnek verinin (db/sample) 3–10 aralığıyla çakışmaz.
INSERT INTO account (account_type, email) VALUES
  ('provider', 'partners@google.example.com'),
  ('provider', 'partners@deepseek.example.com'),
  ('provider', 'partners@meta.example.com'),
  ('provider', 'partners@mistral.example.com');
INSERT INTO provider (provider_id, account_id, name, max_instances)
  SELECT 11, account_id, 'Google', 8 FROM account WHERE email = 'partners@google.example.com'
  UNION ALL SELECT 12, account_id, 'DeepSeek', 3 FROM account WHERE email = 'partners@deepseek.example.com'
  UNION ALL SELECT 13, account_id, 'Meta', 2 FROM account WHERE email = 'partners@meta.example.com'
  UNION ALL SELECT 14, account_id, 'Mistral', 2 FROM account WHERE email = 'partners@mistral.example.com';

INSERT INTO ai_model (model_id, provider_id, name, context_length) VALUES
  (11, 11, 'Gemini Flash', 1000000),
  (12, 12, 'DeepSeek V3', 128000),
  (13, 13, 'Llama 3.3', 128000),
  (14, 14, 'Mistral Large', 128000);

INSERT INTO model_price (price_id, model_id, input_price, output_price, cache_hit_price, valid_from) VALUES
  (11, 11, 0.35000000, 3.00000000, 0.09000000, '2026-06-30 21:00:00.000000'),
  (12, 11, 0.30000000, 2.50000000, 0.07500000, '2026-09-30 21:00:00.000000'),
  (13, 12, 0.27000000, 1.10000000, 0.07000000, '2026-06-30 21:00:00.000000'),
  (14, 13, 0.59000000, 0.79000000, 0.15000000, '2026-06-30 21:00:00.000000'),
  (15, 14, 2.00000000, 6.00000000, 0.50000000, '2026-06-30 21:00:00.000000');

-- key_id 3 iptal edilmiş anahtardır.
INSERT INTO api_key (key_id, project_id, label, key_hash, key_hint, created_at, revoked_at) VALUES
  (1, 1, 'development-key', SHA2('seed-development-key', 256), 'a9f2', '2026-07-28 09:12:00.000000', NULL),
  (2, 2, 'research-key', SHA2('seed-research-key', 256), 'b4c8', '2026-07-30 13:40:00.000000', NULL),
  (3, 1, 'old-ci-key', SHA2('seed-old-ci-key', 256), '0e5b', '2026-07-25 08:00:00.000000', '2026-09-15 07:30:00.000000');

INSERT INTO mcp_connection (mcp_id, project_id, name, server_url) VALUES
  (1, 1, 'Documentation', 'https://docs.example.com/mcp'),
  (2, 2, 'Research docs', 'https://research.example.com/mcp');

-- Geçmiş kayıtlar: eski fiyat döneminde başarılı bir istek ve iptal edilmiş anahtarın eski kullanımı.
INSERT INTO inference_request
  (request_id, idempotency_key, key_id, price_id, status, input_tokens, output_tokens, cache_hit_tokens, cost,
   max_instances_at_request, served_by, local_model, created_at, last_heartbeat_at, finished_at)
VALUES
  (1, 'seed-old-price', 1, 1, 'success', 1248, 486, 768, fn_inference_cost(1248, 486, 768, 3.6, 18, 0.36), 4, 'local', 'qwen3-0.6b',
   '2026-08-15 10:00:00.000000', '2026-08-15 10:00:00.000000', '2026-08-15 10:00:01.000000'),
  (2, 'seed-revoked-key', 3, 1, 'success', 100, 50, 0, fn_inference_cost(100, 50, 0, 3.6, 18, 0.36), 4, 'local', 'qwen3-0.6b',
   '2026-09-01 10:00:00.000000', '2026-09-01 10:00:00.000000', '2026-09-01 10:00:01.000000');
