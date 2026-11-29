-- docs/sorgu-planlari.md için yük verisi. YALNIZCA atılabilir bir veritabanında (ör. ukus_explain) çalıştırın.
-- Synthetic load for EXPLAIN: 40 projects/keys per org customer, 100k requests over a year; ~0.5% running.
SET SESSION cte_max_recursion_depth = 200000;
INSERT INTO project (customer_id, name)
  WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 40)
  SELECT 1, CONCAT('load-', i) FROM n;
INSERT INTO api_key (project_id, label, key_hash, key_hint)
  SELECT project_id, CONCAT('load-', project_id), SHA2(CONCAT('load-key-', project_id), 256), 'load'
  FROM project WHERE name LIKE 'load-%';
INSERT INTO inference_request (idempotency_key, key_id, price_id, status, input_tokens, output_tokens, cache_hit_tokens,
  cost, max_instances_at_request, created_at, started_at, last_heartbeat_at, finished_at)
  WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 100000)
  SELECT CONCAT('load-', i),
         (SELECT MIN(key_id) FROM api_key WHERE label LIKE 'load-%') + (i % 40),
         1 + (i % 5),
         ELT(1 + (i % 200 = 0) + 2 * (i % 37 = 0 AND i % 200 <> 0), 'success', 'running', 'error'),
         1000, 200, 100,
         IF(i % 200 = 0 OR (i % 37 = 0), 0, 0.001),
         4,
         '2025-12-01' + INTERVAL i * 5 MINUTE, '2025-12-01' + INTERVAL i * 5 MINUTE, '2025-12-01' + INTERVAL i * 5 MINUTE,
         IF(i % 200 = 0, NULL, '2025-12-01' + INTERVAL i * 5 MINUTE + INTERVAL 1 SECOND)
  FROM n;
ANALYZE TABLE inference_request, api_key, project, model_price, ai_model, customer;
