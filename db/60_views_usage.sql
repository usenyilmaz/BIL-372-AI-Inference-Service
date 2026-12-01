-- 60_views_usage.sql — sahibi: Ural Şenyılmaz. Raporlama view'ları (Sprint 2, E4).
-- Bağımlılık: 10_identity.sql (project), 20_models_access.sql, 40_inference.sql. Tablo eklemez (19 tablo korunur).
-- Not: sağlayıcı istatistikleri ve istek kayıtları doğrudan tablolardan sorgulanır (backend/catalog/queries.py);
-- bu view onların yerine kullanılmaz (sprint kararı, 29 Kasım 2026).

-- Günlük kullanım: müşteri, proje, model ve Europe/Istanbul takvim günü başına istek sayıları, tokenlar ve maliyet.
-- Genel bakış ekranı (Yavuz) bu view'dan beslenir. Türkiye 2016'dan beri sabit UTC+03:00 kullandığından gün dönüşümü
-- saat dilimi tablosu gerektirmeyen sabit ofsetle yapılır (51_rules_billing.sql ile aynı kural).
-- Tokenlar ve maliyet yalnızca başarılı isteklerden; durum sayıları bütün isteklerden.
CREATE OR REPLACE VIEW v_usage_daily AS
SELECT
  p.customer_id,
  k.project_id,
  m.model_id,
  m.provider_id,
  DATE(CONVERT_TZ(r.created_at, '+00:00', '+03:00'))                       AS usage_date,
  CAST(COUNT(*) AS UNSIGNED)                                               AS requests,
  CAST(SUM(r.status = 'success') AS UNSIGNED)                              AS success,
  CAST(SUM(r.status = 'error') AS UNSIGNED)                                AS errors,
  CAST(SUM(r.status = 'cancelled') AS UNSIGNED)                            AS cancelled,
  CAST(SUM(r.status = 'running') AS UNSIGNED)                              AS running,
  CAST(SUM(IF(r.status = 'success', r.input_tokens, 0)) AS UNSIGNED)       AS input_tokens,
  CAST(SUM(IF(r.status = 'success', r.output_tokens, 0)) AS UNSIGNED)      AS output_tokens,
  CAST(SUM(IF(r.status = 'success', r.cache_hit_tokens, 0)) AS UNSIGNED)   AS cache_hit_tokens,
  CAST(SUM(r.cost) AS DECIMAL(20,8))                                       AS cost
FROM inference_request r
JOIN api_key k     ON k.key_id = r.key_id
JOIN project p     ON p.project_id = k.project_id
JOIN model_price mp ON mp.price_id = r.price_id
JOIN ai_model m    ON m.model_id = mp.model_id
GROUP BY p.customer_id, k.project_id, m.model_id, m.provider_id, DATE(CONVERT_TZ(r.created_at, '+00:00', '+03:00'));
