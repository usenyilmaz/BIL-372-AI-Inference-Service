-- sample_data.sql: siteyi bütün özellikleriyle göstermek için örnek veri.
--
-- Yükleme:  python -m tools.db_setup --reset --sample
-- Sıra:     şema dosyaları -> seed'ler (anil, ural, yavuz) -> bu dosya. Yalnızca taze kurulumda çalışır.
--
-- Tarihler kurulum anına göredir: istekler son ~90 güne yayılır, faturalar kapanmış son üç ay için kesilir.
-- Bütün kişiler, e-postalar ve tutarlar örnektir. Örnek hesapların hepsinin parolası: ukus-sample-2026
-- (platform yöneticisi .env'deki ADMIN_EMAIL / ADMIN_PASSWORD_HASH ile girer).

-- ---- Güvenlik: yalnızca seed'li ve örnek veri yüklenmemiş şemaya ----------------------------------------------------
DELIMITER $$
CREATE PROCEDURE sp_sample_guard()
BEGIN
  IF NOT EXISTS (SELECT 1 FROM org_user WHERE user_id = 3) OR EXISTS (SELECT 1 FROM org_user WHERE user_id = 4) THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45202,
      MESSAGE_TEXT = 'SAMPLE_REQUIRES_FRESH_SEED: run python -m tools.db_setup --reset --sample';
  END IF;
END$$
DELIMITER ;
CALL sp_sample_guard();
DROP PROCEDURE sp_sample_guard;

-- Argon2id özeti: 'ukus-sample-2026'. Uygulama girişte bu özeti doğrular; düz parola hiçbir yerde saklanmaz.
SET @sample_pw = '$argon2id$v=19$m=65536,t=3,p=4$aqu/FafYorAc+7NVynLpHw$e0lPM6FbnfmelAa/UhTJbro009XR9DZWH5RODZakhqA';

-- ---- Kimlik: kurum ekibi, takımlar, projeler ---------------------------------------------------------------------------
-- Kurumu göstermek için ayrı bir yönetici (Elif) ve ekip eklenir. Giriş bilgileri hesaplarındadır (account).
INSERT INTO account (account_type, email) VALUES
  ('org_user', 'elif@workspace.example'),
  ('org_user', 'mert@workspace.example'),
  ('org_user', 'zeynep@workspace.example'),
  ('org_user', 'can@workspace.example');
INSERT INTO org_user (user_id, organization_id, account_id, full_name, role)
  SELECT 4, 1, account_id, 'Elif Kaya', 'admin' FROM account WHERE email = 'elif@workspace.example'
  UNION ALL SELECT 5, 1, account_id, 'Mert Demir', 'developer' FROM account WHERE email = 'mert@workspace.example'
  UNION ALL SELECT 6, 1, account_id, 'Zeynep Aydın', 'developer' FROM account WHERE email = 'zeynep@workspace.example'
  UNION ALL SELECT 7, 1, account_id, 'Can Öztürk', 'viewer' FROM account WHERE email = 'can@workspace.example';
-- Demo parolası bireysel hesaba, örnek kurum üyelerine ve iki seed sağlayıcıya atanır.
INSERT INTO account_credential (account_id, password_hash)
SELECT a.account_id, @sample_pw
FROM account a
LEFT JOIN org_user u ON u.account_id = a.account_id
LEFT JOIN individual_user i ON i.account_id = a.account_id
LEFT JOIN provider p ON p.account_id = a.account_id
WHERE u.user_id <= 7 OR i.customer_id = 2 OR p.provider_id IN (1, 2);

INSERT INTO team (team_id, organization_id, name) VALUES (3, 1, 'Destek');
INSERT INTO project (project_id, customer_id, name) VALUES
  (4, 1, 'support-bot'),
  (5, 2, 'thesis-experiments');
INSERT INTO org_user_team (user_id, team_id, organization_id) VALUES
  (4, 1, 1), (4, 3, 1), (5, 3, 1), (6, 2, 1), (7, 1, 1);
INSERT INTO team_project (team_id, project_id, organization_id) VALUES (3, 4, 1);

-- ---- Sağlayıcılar ve modeller ------------------------------------------------------------------------------------------
INSERT INTO account (account_type, email) VALUES ('provider', 'ops@openlab.example');
INSERT INTO account_credential (account_id, password_hash) VALUES (LAST_INSERT_ID(), @sample_pw);
INSERT INTO provider (provider_id, account_id, name, max_instances)
  SELECT 3, account_id, 'Açık Model Lab', 8 FROM account WHERE email = 'ops@openlab.example';
-- Açık Model Lab kendi sunucusunu bağlamış gibi: adres yerel llama-server'ı gösterir (OpenAI uyumlu). Böylece yerel
-- kurulumda da sağlayıcı sunucusuna yönlendirme görülür; llama-server kapalıysa istekler yine yerel yedeğe düşer.
INSERT INTO provider_endpoint (provider_id, endpoint_url) VALUES (3, 'http://127.0.0.1:8080/v1');
INSERT INTO ai_model (model_id, provider_id, name, is_active, context_length) VALUES
  (4, 3, 'Qwen3 0.6B', TRUE, 32768),
  (5, 3, 'Llama 3.1 8B', TRUE, 131072),
  (6, 3, 'Deneysel 70B', FALSE, 32768);          -- yayından kaldırılmış: katalogda görünmez, sağlayıcı panelinde görünür

-- Geçmişten başlayan dönemler istekleri ücretlendirir; gelecekteki dönemler katalogda "sonraki fiyat" olarak görünür.
INSERT INTO model_price (price_id, model_id, input_price, output_price, cache_hit_price, valid_from) VALUES
  (6, 4, 0.10000000, 0.40000000, 0.01000000, '2026-06-30 21:00:00.000000'),
  (7, 5, 0.30000000, 0.90000000, 0.03000000, '2026-06-30 21:00:00.000000'),
  (8, 6, 2.00000000, 6.00000000, 0.20000000, '2026-06-30 21:00:00.000000'),
  (9, 2, 0.80000000, 4.00000000, 0.08000000, DATE(UTC_TIMESTAMP()) + INTERVAL 45 DAY),
  (10, 4, 0.08000000, 0.32000000, 0.01000000, DATE(UTC_TIMESTAMP()) + INTERVAL 20 DAY);

-- ---- API anahtarları ve MCP bağlantıları -----------------------------------------------------------------------------
-- Kurumsal anahtarların sahibi bir üyedir (en çok harcayanlar raporu buna dayanır); bireysel anahtar için sahiplik satırı yoktur.
INSERT INTO api_key (key_id, project_id, label, key_hash, key_hint) VALUES
  (10, 1, 'prod-gateway', SHA2('sample-prod-gateway', 256), 'p9k2'),
  (11, 1, 'platform-ci', SHA2('sample-platform-ci', 256), 'c41x'),
  (12, 2, 'notebooks', SHA2('sample-notebooks', 256), 'n7b3'),
  (13, 4, 'support-bot', SHA2('sample-support-bot', 256), 's2t8'),
  (14, 2, 'eval-runner', SHA2('sample-eval-runner', 256), 'e5v1'),
  (15, 3, 'laptop', SHA2('sample-laptop', 256), 'l0p4'),
  (16, 5, 'thesis', SHA2('sample-thesis', 256), 't6h9');
INSERT INTO api_key_owner (key_id, owner_user_id) VALUES
  (10, 4), (11, 2), (12, 3), (13, 5), (14, 6);

INSERT INTO mcp_connection (project_id, name, server_url, is_enabled) VALUES
  (4, 'Yardım merkezi', 'https://help.workspace.example/mcp', TRUE),
  (4, 'Sipariş durumu', 'https://orders.workspace.example/mcp', FALSE),
  (3, 'Kişisel notlar', 'https://notes.example.net/mcp', TRUE);

-- ---- İstekler: son ~90 güne yayılmış ~1400 kayıt ---------------------------------------------------------------------
-- Değerler i'den türetilir (asal çarpanlarla), böylece her kurulum aynı dağılımı verir ama veri düzenli görünmez.
-- Fiyat, isteğin anındaki dönemden seçilir (fn_price_id_at); maliyet uygulamanın kullandığı fn_inference_cost ile.
SET SESSION cte_max_recursion_depth = 2000;
INSERT INTO inference_request
  (idempotency_key, key_id, price_id, status, error_code, input_tokens, output_tokens, cache_hit_tokens, cost,
   max_instances_at_request, served_by, local_model, created_at, last_heartbeat_at, finished_at)
WITH RECURSIVE n (i) AS (
  SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 1400
), shaped AS (
  SELECT i,
         ELT(1 + (i * 13) % 10, 10, 10, 11, 12, 13, 14, 10, 11, 15, 16)                      AS key_id,
         ELT(1 + (i * 7) % 10, 1, 1, 1, 2, 2, 3, 3, 4, 5, 1)                                  AS model_id,
         UTC_TIMESTAMP(6) - INTERVAL (5 + (i * 7919) % (89 * 24 * 60)) MINUTE                 AS at,
         500 + (i * 7919) % 24000                                                              AS input_tokens,
         100 + (i * 104729) % 3000                                                             AS output_tokens,
         CASE WHEN i % 29 = 0 THEN 'error' WHEN i % 41 = 0 THEN 'cancelled' ELSE 'success' END AS status
  FROM n
), priced AS (
  SELECT s.*, fn_price_id_at(s.model_id, s.at) AS price_id,
         CASE WHEN s.i % 3 = 0 THEN s.input_tokens DIV 2 ELSE 0 END AS cache_hit_tokens
  FROM shaped s
)
SELECT CONCAT('req-', p.i), p.key_id, p.price_id, p.status,
       IF(p.status = 'error', 'llm_timeout', NULL),
       IF(p.status = 'success', p.input_tokens, 0), IF(p.status = 'success', p.output_tokens, 0),
       IF(p.status = 'success', p.cache_hit_tokens, 0),
       IF(p.status = 'success',
          fn_inference_cost(p.input_tokens, p.output_tokens, p.cache_hit_tokens, mp.input_price, mp.output_price, mp.cache_hit_price),
          0),
       -- Açık Model Lab'ın (3) modellerini kendi sunucusu, diğerlerini yerel model yanıtlamış gibi.
       pr.max_instances, IF(pr.provider_id = 3, 'provider', 'local'), IF(pr.provider_id = 3, NULL, 'qwen3-0.6b'),
       p.at, p.at, p.at + INTERVAL (300000 + (p.i * 7919) % 4000000) MICROSECOND
FROM priced p
JOIN model_price mp ON mp.price_id = p.price_id
JOIN ai_model m     ON m.model_id = mp.model_id
JOIN provider pr    ON pr.provider_id = m.provider_id;

-- ---- Faturalar (kurumsal): kapanmış son üç ay -------------------------------------------------------------------------
-- En eskisi tamamen ödenmiş, ortadaki kısmen ödenmiş, en yenisi açık. Dönemler Europe/Istanbul takvim ayıdır.
SET @sample_now_tr = CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+03:00');
CALL sp_invoice_generate(1, DATE_FORMAT(@sample_now_tr - INTERVAL 3 MONTH, '%Y-%m'), @sample_inv_old, @sample_out_old);
CALL sp_invoice_generate(1, DATE_FORMAT(@sample_now_tr - INTERVAL 2 MONTH, '%Y-%m'), @sample_inv_mid, @sample_out_mid);
CALL sp_invoice_generate(1, DATE_FORMAT(@sample_now_tr - INTERVAL 1 MONTH, '%Y-%m'), @sample_inv_new, @sample_out_new);

SET @sample_pay_old = (SELECT total FROM invoice WHERE invoice_id = @sample_inv_old);
SET @sample_pay_mid = (SELECT ROUND(total / 2, 2) FROM invoice WHERE invoice_id = @sample_inv_mid);
CALL sp_payment_record(@sample_inv_old, @sample_pay_old, 'saved', FALSE, CONCAT('inv-', @sample_inv_old), @a, @b, @c, @d);
CALL sp_payment_record(@sample_inv_mid, @sample_pay_mid, 'transfer', FALSE, CONCAT('inv-', @sample_inv_mid), @a, @b, @c, @d);
CALL sp_payment_record(@sample_inv_mid, 1.00, 'saved', TRUE, CONCAT('inv-fail-', @sample_inv_mid), @a, @b, @c, @d);

-- ---- Bakiye (bireysel): yüklemeler -----------------------------------------------------------------------------------
-- Başarısız yükleme bakiyeye eklenmez ve hareketlerde görünmez.
CALL sp_topup(2, 25.00, 'saved', FALSE, 'topup-1', @a, @b, @c);
CALL sp_topup(2, 15.00, 'transfer', FALSE, 'topup-2', @a, @b, @c);
CALL sp_topup(2, 40.00, 'saved', TRUE, 'topup-3', @a, @b, @c);

-- ---- İndirim kataloğu ----------------------------------------------------------------------------------------------
INSERT INTO discount (name, rate, valid_from, valid_to) VALUES
  ('Kış kampanyası', 20.00, DATE(UTC_TIMESTAMP()) - INTERVAL 10 DAY, DATE(UTC_TIMESTAMP()) + INTERVAL 60 DAY);
