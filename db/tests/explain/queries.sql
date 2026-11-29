-- docs/sorgu-planlari.md sorguları (Q1–Q9). load.sql sonrası: mysql ... ukus_explain --table < db/tests/explain/queries.sql
SET @k = (SELECT MIN(key_id) FROM api_key WHERE label LIKE 'load-%');
SELECT '## Q1 running count';
EXPLAIN SELECT COUNT(*) FROM inference_request r JOIN model_price p ON p.price_id = r.price_id
  JOIN ai_model m ON m.model_id = p.model_id WHERE r.status = 'running' AND m.provider_id = 1;
SELECT '## Q2 idempotency';
EXPLAIN SELECT r.request_id, r.status, p.model_id FROM inference_request r JOIN model_price p ON p.price_id = r.price_id
  WHERE r.key_id = @k AND r.idempotency_key = 'load-40';
SELECT '## Q3 reap';
EXPLAIN SELECT request_id FROM inference_request WHERE status = 'running' AND last_heartbeat_at < UTC_TIMESTAMP(6) - INTERVAL 300 SECOND;
SELECT '## Q4 key by hash';
EXPLAIN SELECT key_id, revoked_at FROM api_key WHERE key_hash = SHA2('load-key-5', 256);
SELECT '## Q5 price at';
EXPLAIN SELECT price_id FROM model_price WHERE model_id = 1 AND valid_from <= UTC_TIMESTAMP(6) ORDER BY valid_from DESC LIMIT 1;
SELECT '## Q6 credit charged';
EXPLAIN SELECT COALESCE(SUM(r.cost), 0) FROM inference_request r JOIN api_key k ON k.key_id = r.key_id
  JOIN project p ON p.project_id = k.project_id WHERE p.customer_id = 2 AND r.status = 'success' AND r.invoice_id IS NULL;
SELECT '## Q6b credit held';
EXPLAIN SELECT COALESCE(SUM(r.reserved_amount), 0) FROM inference_request r JOIN api_key k ON k.key_id = r.key_id
  JOIN project p ON p.project_id = k.project_id WHERE p.customer_id = 2 AND r.status = 'running';
SELECT '## Q7 usage view';
EXPLAIN SELECT usage_date, SUM(requests), SUM(cost) FROM v_usage_daily
  WHERE customer_id = 1 AND usage_date BETWEEN '2026-03-01' AND '2026-03-31' GROUP BY usage_date;
SELECT '## Q8 workspace key';
EXPLAIN SELECT k.key_id FROM api_key k JOIN project p ON p.project_id = k.project_id
  WHERE p.customer_id = 1 AND k.revoked_at IS NULL ORDER BY k.key_id LIMIT 1;
SELECT '## Q9 provider running per model';
EXPLAIN SELECT m.model_id, (SELECT COUNT(*) FROM inference_request r JOIN model_price mp ON mp.price_id = r.price_id
  WHERE r.status = 'running' AND mp.model_id = m.model_id) FROM ai_model m WHERE m.provider_id = 1;
