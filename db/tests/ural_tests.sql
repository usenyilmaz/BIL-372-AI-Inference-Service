-- ural_tests.sql — sahibi: Ural Şenyılmaz. Tek bağlantıdan olumlu/olumsuz sorgular.
-- Seed'den sonra, atılabilir bir veritabanında çalışır; veri değiştirir. Eşzamanlılık: ural_concurrency.mjs.
-- Çıktı "PASS|ad" ve "FAIL|ad|gerçek|beklenen" satırlarıdır. Kurallar: docs/mysql-ural-is-kurallari.md.

DROP TEMPORARY TABLE IF EXISTS t_result;
CREATE TEMPORARY TABLE t_result (seq INT AUTO_INCREMENT PRIMARY KEY, line VARCHAR(400));

DROP PROCEDURE IF EXISTS t_eq;
DROP PROCEDURE IF EXISTS t_err;

DELIMITER $$

CREATE PROCEDURE t_eq(IN p_name VARCHAR(120), IN p_actual VARCHAR(120), IN p_expected VARCHAR(120))
BEGIN
  INSERT INTO t_result (line) VALUES (IF(p_actual <=> p_expected,
    CONCAT('PASS|', p_name),
    CONCAT('FAIL|', p_name, '|', COALESCE(p_actual, 'NULL'), '|', COALESCE(p_expected, 'NULL'))));
END$$

-- Deyimin verilen MySQL hata numarasıyla reddedildiğini doğrular.
CREATE PROCEDURE t_err(IN p_name VARCHAR(120), IN p_stmt TEXT, IN p_errno INT)
BEGIN
  DECLARE v_errno INT DEFAULT 0;
  BEGIN
    DECLARE EXIT HANDLER FOR SQLEXCEPTION
      GET DIAGNOSTICS CONDITION 1 v_errno = MYSQL_ERRNO;
    SET @t_stmt = p_stmt;
    PREPARE t_s FROM @t_stmt;
    EXECUTE t_s;
    DEALLOCATE PREPARE t_s;
  END;
  CALL t_eq(p_name, CAST(v_errno AS CHAR), CAST(p_errno AS CHAR));
END$$

DELIMITER ;

-- ---- Yapı ----
CALL t_eq('yapi: yedi tablo InnoDB ve utf8mb4_0900_ai_ci',
  (SELECT CAST(COUNT(*) AS CHAR) FROM information_schema.tables
   WHERE table_schema = DATABASE() AND engine = 'InnoDB' AND table_collation = 'utf8mb4_0900_ai_ci'
     AND table_name IN ('provider', 'ai_model', 'model_price', 'api_key', 'api_key_owner', 'mcp_connection', 'inference_request')), '7');
CALL t_eq('yapi: adlandirilmis CHECK sayisi',
  (SELECT CAST(COUNT(*) AS CHAR) FROM information_schema.table_constraints
   WHERE table_schema = DATABASE() AND constraint_type = 'CHECK'
     AND table_name IN ('provider', 'ai_model', 'model_price', 'api_key', 'api_key_owner', 'mcp_connection', 'inference_request')), '20');
CALL t_err('model baglam penceresi en az 512 token', 'UPDATE ai_model SET context_length=511 WHERE model_id=1', 3819);
CALL t_eq('yapi: adlandirilmis FK sayisi',
  (SELECT CAST(COUNT(*) AS CHAR) FROM information_schema.table_constraints
   WHERE table_schema = DATABASE() AND constraint_type = 'FOREIGN KEY'
     AND table_name IN ('ai_model', 'model_price', 'api_key', 'api_key_owner', 'mcp_connection', 'inference_request')), '9');
CALL t_eq('yapi: otomatik ad uretilmis kisit yok',
  (SELECT CAST(COUNT(*) AS CHAR) FROM information_schema.table_constraints
   WHERE table_schema = DATABASE() AND constraint_name REGEXP '_(chk|ibfk)_[0-9]+$'
     AND table_name IN ('provider', 'ai_model', 'model_price', 'api_key', 'api_key_owner', 'mcp_connection', 'inference_request')), '0');
CALL t_eq('yapi: fiyat DECIMAL(18,8)',
  (SELECT column_type FROM information_schema.columns WHERE table_schema = DATABASE()
   AND table_name = 'model_price' AND column_name = 'input_price'), 'decimal(18,8)');
CALL t_eq('yapi: cost DECIMAL(20,8)',
  (SELECT column_type FROM information_schema.columns WHERE table_schema = DATABASE()
   AND table_name = 'inference_request' AND column_name = 'cost'), 'decimal(20,8)');

-- ---- Seed ----
CALL t_eq('seed: alti saglayici', (SELECT CAST(COUNT(*) AS CHAR) FROM provider), '6');
CALL t_eq('seed: calisma alanindaki her model katalogda',
  (SELECT CAST(COUNT(*) AS CHAR) FROM ai_model
   WHERE name IN ('Claude Sonnet', 'GPT-4o', 'Gemini Flash', 'DeepSeek V3', 'Llama 3.3', 'Mistral Large')), '6');
CALL t_eq('seed: ayni saglayicida iki model', (SELECT CAST(COUNT(*) AS CHAR) FROM ai_model WHERE provider_id = 1), '2');
CALL t_eq('seed: iki fiyat donemi', (SELECT CAST(COUNT(*) AS CHAR) FROM model_price WHERE model_id = 1), '2');
CALL t_eq('seed: iptal edilmis anahtar', (SELECT CAST(COUNT(*) AS CHAR) FROM api_key WHERE revoked_at IS NOT NULL), '1');

-- ---- Satır kısıtları (olumsuz) ----
INSERT INTO account (account_type, email) VALUES ('provider', 'x@example.com');
SET @x_account = LAST_INSERT_ID();
CALL t_err('kisit: max_instances 0', "INSERT INTO provider (account_id, name, max_instances) VALUES (@x_account, 'X', 0)", 3819);
INSERT INTO customer (customer_type) VALUES ('individual');
SET @x_customer = LAST_INSERT_ID();
CALL t_err('kisit: saglayici hesabi bireysel kullaniciya baglanamaz', "INSERT INTO individual_user (customer_id, account_id, full_name) VALUES (@x_customer, @x_account, 'X')", 1452);
CALL t_err('kisit: e-posta butun hesaplarda tek', "INSERT INTO account (account_type, email) VALUES ('org_user', 'X@EXAMPLE.COM')", 1062);
-- Deneme kayıtları geri alınır: sonraki testler (ve kimlik testleri) alt türsüz müşteri ya da sahipsiz hesap görmesin.
DELETE FROM customer WHERE customer_id = @x_customer;
DELETE FROM account WHERE account_id = @x_account;
CALL t_err('kisit: ayni saglayicida ayni model adi', "INSERT INTO ai_model (provider_id, name) VALUES (1, 'Claude Sonnet')", 1062);
CALL t_err('kisit: ayni model ve valid_from', "INSERT INTO model_price (model_id, input_price, output_price, cache_hit_price, valid_from) VALUES (1, 1, 1, 1, '2026-09-30 21:00:00')", 1062);
CALL t_err('kisit: negatif fiyat', "INSERT INTO model_price (model_id, input_price, output_price, cache_hit_price, valid_from) VALUES (1, -1, 1, 1, '2020-01-01')", 3819);
CALL t_err('kisit: olmayan projeye anahtar', "INSERT INTO api_key (project_id, label, key_hash, key_hint) VALUES (999, 'x', SHA2('x', 256), 'x')", 1452);
CALL t_err('kisit: duz metin anahtar (hash uzunlugu)', "INSERT INTO api_key (project_id, label, key_hash, key_hint) VALUES (1, 'x', 'uk_live_plain', 'x')", 3819);
CALL t_err('kisit: modeli olan saglayici silinemez', 'DELETE FROM provider WHERE provider_id = 1', 1451);
CALL t_err('kisit: kullanilmis fiyat silinemez', 'DELETE FROM model_price WHERE price_id = 1', 1451);
CALL t_err('kisit: basarisiz istege ucret', "INSERT INTO inference_request (idempotency_key, key_id, price_id, status, cost, finished_at, max_instances_at_request, served_by, local_model) VALUES ('bad-err-cost', 1, 2, 'error', 1, UTC_TIMESTAMP(6), 4, 'local', 'm')", 3819);
CALL t_err('kisit: dogrudan satirda cache > input', "INSERT INTO inference_request (idempotency_key, key_id, price_id, input_tokens, cache_hit_tokens, max_instances_at_request, served_by, local_model) VALUES ('bad-cache', 1, 2, 1, 2, 4, 'local', 'm')", 3819);
CALL t_err('kisit: dogrudan satirda negatif token', "INSERT INTO inference_request (idempotency_key, key_id, price_id, input_tokens, max_instances_at_request, served_by, local_model) VALUES ('bad-neg', 1, 2, -1, 4, 'local', 'm')", 1264);
CALL t_err('kisit: running satirda ucret/bitis tutarsiz', "INSERT INTO inference_request (idempotency_key, key_id, price_id, cost, max_instances_at_request, served_by, local_model) VALUES ('bad-cost', 1, 2, 1, 4, 'local', 'm')", 3819);
CALL t_err('kisit: bitmemis durum finished_at tasir', "INSERT INTO inference_request (idempotency_key, key_id, price_id, finished_at, max_instances_at_request, served_by, local_model) VALUES ('bad-fin', 1, 2, UTC_TIMESTAMP(6), 4, 'local', 'm')", 3819);
CALL t_err('kisit: bilinmeyen durum', "INSERT INTO inference_request (idempotency_key, key_id, price_id, status, finished_at, max_instances_at_request, served_by, local_model) VALUES ('bad-st', 1, 2, 'queued', UTC_TIMESTAMP(6), 4, 'local', 'm')", 3819);

-- ---- Maliyet: tek yuvarlama, 8 ondalık ----
CALL t_eq('maliyet: arayuz formulu', CAST(fn_inference_cost(1248, 486, 768, 3, 15, 0.3) AS CHAR), '0.00896040');
CALL t_eq('maliyet: tam yarim yukari', CAST(fn_inference_cost(1, 0, 0, 0.005, 0, 0) AS CHAR), '0.00000001');
CALL t_eq('maliyet: cift yuvarlama yok', CAST(fn_inference_cost(1, 0, 0, 0.00499999, 0, 0) AS CHAR), '0.00000000');
CALL t_eq('maliyet: tamami cache', CAST(fn_inference_cost(1000000, 0, 1000000, 3, 15, 0.3) AS CHAR), '0.30000000');
CALL t_err('maliyet: cache > input', 'SELECT fn_inference_cost(1, 0, 2, 1, 1, 1)', 45108);

-- ---- Fiyat seçimi ----
CALL t_eq('fiyat: eski donem', CAST(fn_price_id_at(1, '2026-08-01 00:00:00') AS CHAR), '1');
CALL t_eq('fiyat: sinir ani yeni doneme ait', CAST(fn_price_id_at(1, '2026-09-30 21:00:00') AS CHAR), '2');
CALL t_eq('fiyat: sinirdan hemen once eski donem', CAST(fn_price_id_at(1, '2026-09-30 20:59:59.999999') AS CHAR), '1');
CALL t_eq('fiyat: ilk donemden once yok', fn_price_id_at(1, '2020-01-01 00:00:00'), NULL);

-- ---- Mutlu yol ve eski fiyatın korunması ----
CALL sp_inference_reserve(1, 1, 'price-old', 'local', 'qwen3-0.6b', @r1, @s1, @rep1);
CALL t_eq('ayirma: running', @s1, 'running');
CALL t_eq('ayirma: guncel fiyat', (SELECT CAST(price_id AS CHAR) FROM inference_request WHERE request_id = @r1), '2');
CALL t_eq('ayirma: limit anlik goruntusu', (SELECT CAST(max_instances_at_request AS CHAR) FROM inference_request WHERE request_id = @r1), '4');
CALL t_eq('bitis oncesi running satirin ucreti 0', (SELECT CAST(cost AS CHAR) FROM inference_request WHERE request_id = @r1), '0.00000000');
CALL sp_inference_finish(@r1, 'success', 1248, 486, 768, NULL, @o1, @fs1, @c1);
CALL t_eq('bitis: ilk cagri finished', @o1, 'finished');
CALL t_eq('bitis: maliyet', CAST(@c1 AS CHAR), '0.00896040');

INSERT INTO model_price (model_id, input_price, output_price, cache_hit_price, valid_from)
  VALUES (1, 30, 150, 3, UTC_TIMESTAMP(6));
SET @new_price = LAST_INSERT_ID();
INSERT INTO model_price (model_id, input_price, output_price, cache_hit_price, valid_from)
  VALUES (1, 300, 1500, 30, UTC_TIMESTAMP(6) + INTERVAL 30 DAY);
SET @future_price = LAST_INSERT_ID();

CALL t_eq('eski fiyat: biten istegin fiyati ayni', (SELECT CAST(price_id AS CHAR) FROM inference_request WHERE request_id = @r1), '2');
CALL t_eq('eski fiyat: biten istegin maliyeti ayni', (SELECT CAST(cost AS CHAR) FROM inference_request WHERE request_id = @r1), '0.00896040');
CALL t_eq('eski fiyat: seed gecmisi ayni', (SELECT CAST(cost AS CHAR) FROM inference_request WHERE request_id = 1),
  CAST(fn_inference_cost(1248, 486, 768, 3.6, 18, 0.36) AS CHAR));

CALL sp_inference_reserve(1, 1, 'price-new', 'local', 'qwen3-0.6b', @r2, @s2, @rep2);
CALL t_eq('yeni istek yeni fiyati alir, gelecektekini almaz', (SELECT CAST(price_id AS CHAR) FROM inference_request WHERE request_id = @r2), CAST(@new_price AS CHAR));

-- Çalışırken yeni dönem açılsa da istek başladığı fiyatla ücretlenir.
CALL sp_inference_reserve(1, 2, 'price-midflight', 'local', 'qwen3-0.6b', @r3, @s3, @rep3);
INSERT INTO model_price (model_id, input_price, output_price, cache_hit_price, valid_from) VALUES (2, 100, 100, 100, UTC_TIMESTAMP(6));
CALL sp_inference_finish(@r3, 'success', 1000000, 0, 0, NULL, @o3, @fs3, @c3);
CALL t_eq('eski fiyat: calisirken gelen zam uygulanmaz', CAST(@c3 AS CHAR), '1.00000000');
CALL sp_inference_finish(@r2, 'cancelled', 0, 0, 0, NULL, @o2, @fs2, @c2);

CALL t_err('fiyat: kullanilmis donem degistirilemez', 'UPDATE model_price SET input_price = 1 WHERE price_id = 2', 45112);
UPDATE model_price SET input_price = 301 WHERE price_id = @future_price;
CALL t_eq('fiyat: kullanilmamis donem degistirilebilir', (SELECT CAST(input_price AS CHAR) FROM model_price WHERE price_id = @future_price), '301.00000000');
CALL t_err('model: istekleri varken saglayici degismez', 'UPDATE ai_model SET provider_id = 2 WHERE model_id = 1', 45112);

-- ---- Erişim ----
CALL t_err('erisim: iptal anahtar reddedilir', "CALL sp_inference_reserve(3, 1, 'revoked-1', 'local', 'qwen3-0.6b', @x, @y, @z)", 45102);
CALL t_eq('erisim: iptal anahtarla kayit olusmadi', (SELECT CAST(COUNT(*) AS CHAR) FROM inference_request WHERE idempotency_key = 'revoked-1'), '0');
CALL t_eq('erisim: iptal anahtarin eski kaydi duruyor', (SELECT status FROM inference_request WHERE request_id = 2), 'success');
CALL t_err('erisim: olmayan anahtar', "CALL sp_inference_reserve(999, 1, 'nokey', 'local', 'qwen3-0.6b', @x, @y, @z)", 45103);
CALL t_err('erisim: olmayan model', "CALL sp_inference_reserve(1, 999, 'nomodel', 'local', 'qwen3-0.6b', @x, @y, @z)", 45104);
CALL t_err('erisim: bos idempotency anahtari', "CALL sp_inference_reserve(1, 1, '', 'local', 'qwen3-0.6b', @x, @y, @z)", 45108);
CALL t_err('erisim: iptal geri alinamaz', 'UPDATE api_key SET revoked_at = NULL WHERE key_id = 3', 45112);
SET @rev_before = (SELECT revoked_at FROM api_key WHERE key_id = 3);
CALL sp_api_key_revoke(3);
CALL t_eq('erisim: tekrar iptal ilk zamani korur', (SELECT CAST(revoked_at = @rev_before AS CHAR) FROM api_key WHERE key_id = 3), '1');

UPDATE ai_model SET is_active = FALSE WHERE model_id = 3;
CALL t_err('erisim: pasif model', "CALL sp_inference_reserve(2, 3, 'inactive', 'local', 'qwen3-0.6b', @x, @y, @z)", 45105);
UPDATE ai_model SET is_active = TRUE WHERE model_id = 3;

INSERT INTO ai_model (model_id, provider_id, name) VALUES (4, 2, 'Fiyatsiz');
CALL t_err('erisim: fiyati olmayan model', "CALL sp_inference_reserve(2, 4, 'noprice', 'local', 'qwen3-0.6b', @x, @y, @z)", 45106);

-- ---- Idempotency ----
CALL sp_inference_reserve(1, 1, 'idem-1', 'local', 'qwen3-0.6b', @i1, @is1, @irep1);
SET @running_before = (SELECT COUNT(*) FROM inference_request WHERE status = 'running');
CALL sp_inference_reserve(1, 1, 'idem-1', 'local', 'qwen3-0.6b', @i2, @is2, @irep2);
CALL t_eq('idempotency: ayni kayit doner', CAST(@i2 AS CHAR), CAST(@i1 AS CHAR));
CALL t_eq('idempotency: tekrar isaretli', CAST(@irep2 AS CHAR), '1');
CALL t_eq('idempotency: ikinci slot yok', (SELECT CAST(COUNT(*) AS CHAR) FROM inference_request WHERE status = 'running'), CAST(@running_before AS CHAR));
CALL sp_inference_reserve(1, 1, 'IDEM-1', 'local', 'qwen3-0.6b', @i3, @is3, @irep3);
CALL t_eq('idempotency: buyuk/kucuk harf ayri anahtar', CAST(@irep3 AS CHAR), '0');
CALL sp_inference_reserve(2, 1, 'idem-1', 'local', 'qwen3-0.6b', @i4, @is4, @irep4);
CALL t_eq('idempotency: baska anahtarin kaydi dondurulmez', CAST(@irep4 AS CHAR), '0');
CALL t_err('idempotency: ayni anahtar baska model', "CALL sp_inference_reserve(1, 2, 'idem-1', 'local', 'qwen3-0.6b', @x, @y, @z)", 45107);

CALL sp_inference_finish(@i1, 'success', 1000000, 0, 0, NULL, @o, @f, @first_cost);
CALL sp_inference_reserve(1, 1, 'idem-1', 'local', 'qwen3-0.6b', @i5, @is5, @irep5);
CALL t_eq('idempotency: bitmis istek tekrar baslamaz', @is5, 'success');
CALL t_eq('idempotency: tek kayit, tek ucret', (SELECT CONCAT(COUNT(*), '/', SUM(cost)) FROM inference_request WHERE key_id = 1 AND idempotency_key = 'idem-1'), CONCAT('1/', @first_cost));
CALL sp_inference_finish(@i3, 'cancelled', NULL, NULL, NULL, NULL, @o, @f, @c);
CALL sp_inference_finish(@i4, 'error', NULL, NULL, NULL, 'UPSTREAM_500', @o, @f, @c);

-- ---- Kapasite: limit, ortak havuz, hata/iptal/zaman aşımı ----
CALL sp_provider_set_limit(1, 1);
CALL sp_inference_reserve(1, 1, 'cap-1', 'local', 'qwen3-0.6b', @c1r, @c1s, @c1p);
CALL t_err('kapasite: limit dolu (baska model, ortak havuz)', "CALL sp_inference_reserve(1, 2, 'cap-2', 'local', 'qwen3-0.6b', @x, @y, @z)", 45101);
CALL t_err('kapasite: limit dolu (baska proje, ortak havuz)', "CALL sp_inference_reserve(2, 2, 'cap-2b', 'local', 'qwen3-0.6b', @x, @y, @z)", 45101);
CALL t_eq('kapasite: reddedilen istek kayit birakmaz', (SELECT CAST(COUNT(*) AS CHAR) FROM inference_request WHERE idempotency_key IN ('cap-2', 'cap-2b')), '0');
CALL sp_inference_reserve(1, 1, 'cap-1', 'local', 'qwen3-0.6b', @c1rr, @c1rs, @c1rp);
CALL t_eq('kapasite: doluyken de tekrar istek ayni kaydi alir', CAST(@c1rr AS CHAR), CAST(@c1r AS CHAR));
CALL sp_inference_reserve(2, 3, 'cap-other', 'local', 'qwen3-0.6b', @o1r, @o1s, @o1p);
CALL t_eq('kapasite: baska saglayici etkilenmez', @o1s, 'running');

CALL t_err('limit: aktif sayinin altina indirilemez', 'CALL sp_provider_set_limit(2, 0)', 45108);
CALL sp_inference_reserve(2, 3, 'cap-other-2', 'local', 'qwen3-0.6b', @o2r, @o2s, @o2p);
CALL t_err('limit: 2 aktifken 1 yapilamaz', 'CALL sp_provider_set_limit(2, 1)', 45110);
CALL t_err('limit: dogrudan UPDATE de reddedilir', 'UPDATE provider SET max_instances = 1 WHERE provider_id = 2', 45110);
CALL t_eq('limit: deger degismedi', (SELECT CAST(max_instances AS CHAR) FROM provider WHERE provider_id = 2), '6');
CALL sp_provider_set_limit(2, 2);
CALL t_eq('limit: aktif sayiya kadar inebilir', (SELECT CAST(max_instances AS CHAR) FROM provider WHERE provider_id = 2), '2');
CALL t_err('limit: olmayan saglayici', 'CALL sp_provider_set_limit(999, 1)', 45111);

CALL sp_inference_finish(@c1r, 'error', 10, 0, 0, 'UPSTREAM_500', @fo, @fs, @fc);
CALL t_eq('hata: ucret 0', CAST(@fc AS CHAR), '0.00000000');
CALL sp_inference_reserve(1, 2, 'cap-after-error', 'local', 'qwen3-0.6b', @ae, @aes, @aep);
CALL t_eq('hata: slot birakildi', @aes, 'running');
CALL t_eq('hata: yeni istek guncel limit goruntusu', (SELECT CAST(max_instances_at_request AS CHAR) FROM inference_request WHERE request_id = @ae), '1');
CALL sp_inference_finish(@ae, 'cancelled', 0, 0, 0, NULL, @fo, @fs, @fc);
CALL sp_inference_reserve(1, 1, 'cap-after-cancel', 'local', 'qwen3-0.6b', @ac, @acs, @acp);
CALL t_eq('iptal: slot birakildi', @acs, 'running');

-- Tekrar bitirme: slot iki kez bırakılmaz, ücret değişmez, ilk sonuç korunur.
CALL sp_inference_finish(@ae, 'success', 1000000, 1000000, 0, NULL, @fo, @fs, @fc);
CALL t_eq('tekrar bitirme: already_finished', @fo, 'already_finished');
CALL t_eq('tekrar bitirme: ilk durum korunur', @fs, 'cancelled');
CALL t_eq('tekrar bitirme: ucret eklenmez', (SELECT CAST(cost AS CHAR) FROM inference_request WHERE request_id = @ae), '0.00000000');
CALL t_err('tekrar bitirme: slot acilmadi, limit hala dolu', "CALL sp_inference_reserve(1, 2, 'cap-still-full', 'local', 'qwen3-0.6b', @x, @y, @z)", 45101);

-- Bitirme doğrulamaları: reddedilen çağrı slotu bırakmaz.
CALL t_err('bitis: cache > input', "CALL sp_inference_finish(@ac, 'success', 1, 1, 2, NULL, @x, @y, @z)", 45108);
CALL t_err('bitis: negatif token', "CALL sp_inference_finish(@ac, 'success', -1, 1, 0, NULL, @x, @y, @z)", 1264);
CALL t_err('bitis: gecersiz durum', "CALL sp_inference_finish(@ac, 'running', 1, 1, 0, NULL, @x, @y, @z)", 45108);
CALL t_err('bitis: basarida token zorunlu', "CALL sp_inference_finish(@ac, 'success', NULL, 1, 0, NULL, @x, @y, @z)", 45108);
CALL t_err('bitis: olmayan istek', "CALL sp_inference_finish(999999, 'error', 0, 0, 0, NULL, @x, @y, @z)", 45109);
CALL t_eq('bitis: reddedilen cagridan sonra hala running', (SELECT status FROM inference_request WHERE request_id = @ac), 'running');

-- Zaman aşımı / heartbeat.
CALL sp_inference_heartbeat(@ac, @alive);
CALL t_eq('heartbeat: calisan istek', CAST(@alive AS CHAR), '1');
CALL sp_inference_heartbeat(@ae, @alive);
CALL t_eq('heartbeat: bitmis istek', CAST(@alive AS CHAR), '0');
UPDATE inference_request SET last_heartbeat_at = UTC_TIMESTAMP(6) - INTERVAL 1 HOUR WHERE request_id = @ac;
CALL sp_inference_reap_stale(300, @reaped);
CALL t_eq('zaman asimi: taze olan etkilenmez', (SELECT status FROM inference_request WHERE request_id = @o1r), 'running');
CALL t_eq('zaman asimi: durum ve kod', (SELECT CONCAT(status, '/', error_code, '/', cost) FROM inference_request WHERE request_id = @ac), 'error/TIMEOUT/0.00000000');
CALL sp_inference_finish(@ac, 'success', 1000000, 0, 0, NULL, @fo, @fs, @fc);
CALL t_eq('zaman asimi: gec gelen bitis ucretlendirmez', CONCAT(@fo, '/', @fs, '/', @fc), 'already_finished/error/0.00000000');
CALL sp_inference_reserve(1, 1, 'cap-after-timeout', 'local', 'qwen3-0.6b', @at, @ats, @atp);
CALL t_eq('zaman asimi: slot birakildi', @ats, 'running');
CALL sp_inference_reap_stale(300, @reaped_again);
CALL t_err('zaman asimi: gecersiz sure', 'CALL sp_inference_reap_stale(0, @x)', 45108);
CALL sp_inference_finish(@at, 'cancelled', 0, 0, 0, NULL, @fo, @fs, @fc);

-- Bitmiş kayıt değişmezliği; invoice yalnızca başarılı isteğe bağlanır.
CALL t_err('degismezlik: bitmis istegin maliyeti', 'UPDATE inference_request SET cost = 99 WHERE request_id = 1', 45112);
CALL t_err('degismezlik: bitmis istegin durumu', "UPDATE inference_request SET status = 'cancelled', cost = 0 WHERE request_id = 1", 45112);
CALL t_err('degismezlik: istegin fiyati', 'UPDATE inference_request SET price_id = 2 WHERE request_id = 1', 45112);
CALL t_err('fatura: basarisiz istek baglanamaz', 'UPDATE inference_request SET invoice_id = 1 WHERE request_id = @ac', 3819);
UPDATE inference_request SET invoice_id = 1 WHERE request_id = 1;
CALL t_eq('fatura: basarili istek baglanir', (SELECT CAST(invoice_id AS CHAR) FROM inference_request WHERE request_id = 1), '1');
CALL t_err('fatura: olmayan fatura', 'UPDATE inference_request SET invoice_id = 999 WHERE request_id = 2', 1452);

-- Açık transaction içinden çağrı reddedilir ve çağıranın işi bozulmaz.
START TRANSACTION;
INSERT INTO account (account_type, email) VALUES ('provider', 'tx@example.com');
INSERT INTO provider (account_id, name, max_instances) VALUES (LAST_INSERT_ID(), 'Tx', 1);
CALL t_err('transaction: acik transaction icinden cagri', "CALL sp_inference_reserve(2, 3, 'in-tx', 'local', 'qwen3-0.6b', @x, @y, @z)", 1568);
CALL t_eq('transaction: cagiranin isi durur', (SELECT CAST(COUNT(*) AS CHAR) FROM provider WHERE name = 'Tx'), '1');
ROLLBACK;
CALL t_eq('transaction: rollback calisir', (SELECT CAST(COUNT(*) AS CHAR) FROM provider WHERE name = 'Tx'), '0');

-- ---- MCP ----
CALL sp_mcp_connection_add(1, 'Files', 'https://files.example.com/mcp', @mcp);
CALL t_eq('mcp: gecerli url', (SELECT server_url FROM mcp_connection WHERE mcp_id = @mcp), 'https://files.example.com/mcp');
CALL t_err('mcp: url icinde kullanici/parola', "CALL sp_mcp_connection_add(1, 'A', 'https://user:pw@example.com/mcp', @x)", 45108);
CALL t_err('mcp: url icinde token', "CALL sp_mcp_connection_add(1, 'B', 'https://example.com/mcp?token=abc', @x)", 45108);
CALL t_err('mcp: http(s) disi', "CALL sp_mcp_connection_add(1, 'C', 'ftp://example.com/mcp', @x)", 45108);
CALL t_err('mcp: projede ayni ad', "CALL sp_mcp_connection_add(1, 'Files', 'https://other.example.com/mcp', @x)", 1062);

-- Temizlik: eşzamanlılık testi için hiçbir istek running kalmaz, limit başlangıca döner.
CALL sp_inference_finish(@o1r, 'cancelled', 0, 0, 0, NULL, @fo, @fs, @fc);
CALL sp_inference_finish(@o2r, 'cancelled', 0, 0, 0, NULL, @fo, @fs, @fc);
CALL t_eq('temizlik: running kalmadi', (SELECT CAST(COUNT(*) AS CHAR) FROM inference_request WHERE status = 'running'), '0');

-- ---- Ön ödemeli bakiye ve ayırma (U2: D2, C3) ----
-- Bu bölüme ait yeni bir bireysel müşteri, projesi ve anahtarı; bakiye sıfırdan başlar. Seed'deki bireysel müşteri
-- kullanılmaz: run_yavuz.mjs bu dosyayı aynı veritabanında kendi testlerinden önce çalıştırır.
-- Önceki bölümler sağlayıcı 1'in limitini 1'e indirdi; aynı anda iki çalışan istek için yükseltilir.
CALL sp_provider_set_limit(1, 4);
CALL sp_customer_create('u2-individual@example.test', 'individual', 'U2 Bireysel', @ind_cust);
INSERT INTO project (customer_id, name) VALUES (@ind_cust, 'u2-personal');
SET @ind_proj = LAST_INSERT_ID();
INSERT INTO api_key (project_id, label, key_hash, key_hint) VALUES (@ind_proj, 'u2-individual', SHA2('u2-individual-key', 256), 'u2ik');
SET @k_ind = LAST_INSERT_ID();
CALL t_eq('bakiye: bireysel baslangic sifir', CAST(fn_customer_available_credit(@ind_cust) AS CHAR), '0.00000000');
CALL t_err('bakiye: bakiyesiz istek reddedilir', "CALL sp_inference_reserve(@k_ind, 1, 'ind-empty', 'local', 'qwen3-0.6b', @x, @y, @z)", 45113);
CALL t_eq('bakiye: reddedilen istek kayit acmaz',
  (SELECT CAST(COUNT(*) AS CHAR) FROM inference_request WHERE key_id = @k_ind), '0');
CALL t_err('ayirma: yerel model adi zorunlu', "CALL sp_inference_reserve(@k_ind, 1, 'ind-nomodel', 'local', '  ', @x, @y, @z)", 45108);
CALL t_err('ayirma: saglayici yanitliyorsa yerel model yazilmaz', "CALL sp_inference_reserve(@k_ind, 1, 'ind-prov', 'provider', 'qwen3-0.6b', @x, @y, @z)", 45108);
CALL t_err('ayirma: yanitlayan gecerli olmali', "CALL sp_inference_reserve(@k_ind, 1, 'ind-who', 'elsewhere', 'qwen3-0.6b', @x, @y, @z)", 45108);

CALL sp_topup(@ind_cust, 1.50, 'saved', FALSE, 'u2-topup-1', @tu_inv, @tu_st, @tu_rep);
CALL sp_inference_reserve(@k_ind, 1, 'ind-1', 'local', 'qwen3-0.6b', @ind1, @ind1s, @ind1p);
CALL t_eq('ayirma: ilk istek 1 USD ayirir', (SELECT CAST(reserved_amount AS CHAR) FROM inference_request WHERE request_id = @ind1), '1.00000000');
CALL t_eq('ayirma: yanitlayan yazilir', (SELECT CONCAT_WS('|', served_by, local_model) FROM inference_request WHERE request_id = @ind1), 'local|qwen3-0.6b');
CALL t_eq('ayirma: bakiye ayrilan kadar duser', CAST(fn_customer_available_credit(@ind_cust) AS CHAR), '0.50000000');
CALL sp_inference_reserve(@k_ind, 1, 'ind-1', 'local', 'qwen3-0.6b', @ind1b, @ind1bs, @ind1bp);
CALL t_eq('ayirma: tekrar gelen istek ikinci kez ayirmaz', CAST(fn_customer_available_credit(@ind_cust) AS CHAR), '0.50000000');
CALL t_eq('ayirma: tekrar ayni kayit', CAST(@ind1b AS CHAR), CAST(@ind1 AS CHAR));
CALL sp_inference_reserve(@k_ind, 1, 'ind-2', 'local', 'qwen3-0.6b', @ind2, @ind2s, @ind2p);
CALL t_eq('ayirma: kalan bakiye kadar ayirir', (SELECT CAST(reserved_amount AS CHAR) FROM inference_request WHERE request_id = @ind2), '0.50000000');
CALL t_err('bakiye: tamami ayrilinca yeni istek reddedilir', "CALL sp_inference_reserve(@k_ind, 1, 'ind-3', 'local', 'qwen3-0.6b', @x, @y, @z)", 45113);

CALL t_err('degismezlik: ayrilan tutar', 'UPDATE inference_request SET reserved_amount = 5 WHERE request_id = @ind1', 45112);
CALL t_err('degismezlik: yerel model', "UPDATE inference_request SET local_model = 'other' WHERE request_id = @ind1", 45112);
CALL t_err('degismezlik: yanitlayan', "UPDATE inference_request SET served_by = 'fallback' WHERE request_id = @ind1", 45112);
CALL t_err('kisit: negatif ayirma', "INSERT INTO inference_request (idempotency_key, key_id, price_id, max_instances_at_request, served_by, local_model, reserved_amount) VALUES ('bad-res', 1, 2, 4, 'local', 'm', -1)", 3819);
CALL t_err('kisit: maliyet ayrilani asamaz', "INSERT INTO inference_request (idempotency_key, key_id, price_id, status, cost, finished_at, max_instances_at_request, served_by, local_model, reserved_amount) VALUES ('bad-over', 1, 2, 'success', 2, UTC_TIMESTAMP(6), 4, 'local', 'm', 1)", 3819);

-- Ayrılandan pahalı yanıt: ücret 1 USD'de kesilir (tam ücret 1 USD'nin üstündedir).
CALL sp_inference_finish(@ind1, 'success', 100000000, 0, 0, NULL, @f1o, @f1s, @f1c);
CALL t_eq('sinir: tam ucret ayrilandan buyuk', (SELECT CAST(fn_inference_cost(100000000, 0, 0, p.input_price, p.output_price, p.cache_hit_price) > 1 AS CHAR)
  FROM inference_request r JOIN model_price p ON p.price_id = r.price_id WHERE r.request_id = @ind1), '1');
CALL t_eq('sinir: ucret ayrilanla sinirli', CAST(@f1c AS CHAR), '1.00000000');
CALL t_eq('sinir: yazilan maliyet ayrilan kadar', (SELECT CAST(cost AS CHAR) FROM inference_request WHERE request_id = @ind1), '1.00000000');
CALL sp_inference_finish(@ind2, 'cancelled', 0, 0, 0, NULL, @f2o, @f2s, @f2c);
CALL t_eq('bakiye: iptal ayrimi geri verir', CAST(fn_customer_available_credit(@ind_cust) AS CHAR), '0.50000000');

-- Ayrılandan ucuz yanıt: gerçek maliyet kesilir.
CALL sp_inference_reserve(@k_ind, 1, 'ind-4', 'local', 'qwen3-0.6b', @ind4, @ind4s, @ind4p);
CALL sp_inference_finish(@ind4, 'success', 10, 5, 0, NULL, @f4o, @f4s, @f4c);
CALL t_eq('sinir: ucuz yanitta gercek maliyet', CAST(@f4c AS CHAR), (SELECT CAST(fn_inference_cost(10, 5, 0, p.input_price, p.output_price, p.cache_hit_price) AS CHAR)
  FROM inference_request r JOIN model_price p ON p.price_id = r.price_id WHERE r.request_id = @ind4));
CALL t_eq('bakiye: gercek maliyet duser', CAST(fn_customer_available_credit(@ind_cust) AS CHAR), CAST(CAST(0.5 - @f4c AS DECIMAL(20,8)) AS CHAR));

-- Kurumsal hesap: ayırma yok, bakiye kontrolü yok, ücret sınırlanmaz.
CALL sp_inference_reserve(1, 1, 'org-no-hold', 'local', 'qwen3-0.6b', @org1, @org1s, @org1p);
CALL t_eq('kurumsal: ayirma yok', (SELECT CAST(reserved_amount AS CHAR) FROM inference_request WHERE request_id = @org1), '0.00000000');
CALL sp_inference_finish(@org1, 'success', 100000000, 0, 0, NULL, @fo1o, @fo1s, @fo1c);
CALL t_eq('kurumsal: ucret sinirlanmaz', CAST(@fo1c > 1 AS CHAR), '1');

-- ---- Anahtar sahibi (U2: B11) ----
SET @org_cust = (SELECT customer_id FROM project WHERE project_id = 1);
SET @org_member = (SELECT user_id FROM org_user WHERE organization_id = @org_cust ORDER BY user_id LIMIT 1);
SET @org_member2 = (SELECT user_id FROM org_user WHERE organization_id = @org_cust ORDER BY user_id LIMIT 1 OFFSET 1);
INSERT INTO api_key (project_id, label, key_hash, key_hint) VALUES (1, 'u2-owned', SHA2('u2-owned-key', 256), 'u2ow');
SET @k_owned = LAST_INSERT_ID();
INSERT INTO api_key_owner (key_id, owner_user_id) VALUES (@k_owned, @org_member);
CALL t_eq('sahip: uye anahtari eklenir', (SELECT CAST(owner_user_id AS CHAR) FROM api_key_owner WHERE key_id = @k_owned), CAST(@org_member AS CHAR));
CALL t_err('sahip: bireysel projede sahip olamaz', "INSERT INTO api_key_owner (key_id, owner_user_id) VALUES (@k_ind, @org_member)", 45114);
CALL t_err('sahip: olmayan uye', "INSERT INTO api_key_owner (key_id, owner_user_id) VALUES (@k_owned, 999999)", 45114);
CALL t_err('sahip: sahip degistirilemez', 'UPDATE api_key_owner SET owner_user_id = @org_member2 WHERE key_id = @k_owned', 45112);
INSERT INTO api_key (project_id, label, key_hash, key_hint) VALUES (1, 'u2-later', SHA2('u2-later-key', 256), 'u2lt');
SET @k_later = LAST_INSERT_ID();
INSERT INTO api_key_owner (key_id, owner_user_id) VALUES (@k_later, @org_member);
CALL t_eq('sahip: sahipsiz anahtar sonradan baglanir', (SELECT CAST(owner_user_id AS CHAR) FROM api_key_owner WHERE key_id = @k_later), CAST(@org_member AS CHAR));
CALL t_err('sahip: baska organizasyonun projesine baglanamaz', 'INSERT INTO api_key_owner (key_id, owner_user_id) VALUES (@k_ind, @org_member)', 45114);
CALL t_eq('temizlik: U2 sonrasi running kalmadi', (SELECT CAST(COUNT(*) AS CHAR) FROM inference_request WHERE status = 'running'), '0');

-- ---- Sağlayıcı paneli: model ekleme (U6) ----
CALL sp_ai_model_add(2, '  U6 Model  ', 1.5, 6, 0.15, @u6m, @u6p);
CALL t_eq('model ekle: ad kirpilir', (SELECT name FROM ai_model WHERE model_id = @u6m), 'U6 Model');
CALL t_eq('model ekle: yayinda baslar', (SELECT CAST(is_active AS CHAR) FROM ai_model WHERE model_id = @u6m), '1');
CALL t_eq('model ekle: ilk fiyat donemi', (SELECT CONCAT_WS('|', model_id, input_price, output_price, cache_hit_price) FROM model_price WHERE price_id = @u6p),
  CONCAT_WS('|', @u6m, '1.50000000', '6.00000000', '0.15000000'));
CALL t_eq('model ekle: fiyat simdi gecerli', CAST(fn_price_id_at(@u6m, UTC_TIMESTAMP(6)) AS CHAR), CAST(@u6p AS CHAR));
CALL t_err('model ekle: ayni saglayicida ayni ad', "CALL sp_ai_model_add(2, 'U6 Model', 1, 1, 1, @x, @y)", 1062);
CALL t_err('model ekle: negatif fiyat', "CALL sp_ai_model_add(2, 'U6 Negatif', -1, 1, 1, @x, @y)", 3819);
CALL t_eq('model ekle: hata yarim model birakmaz', (SELECT CAST(COUNT(*) AS CHAR) FROM ai_model WHERE name = 'U6 Negatif'), '0');
CALL t_err('model ekle: olmayan saglayici', "CALL sp_ai_model_add(999, 'U6 Yok', 1, 1, 1, @x, @y)", 45111);
CALL t_err('model ekle: bos ad', "CALL sp_ai_model_add(2, '   ', 1, 1, 1, @x, @y)", 45108);

-- ---- MCP silme (U8) ----
CALL sp_mcp_connection_add(1, 'U8 Silinecek', 'https://u8.example.com/mcp', @u8mcp);
CALL sp_mcp_connection_delete(@u8mcp);
CALL t_eq('mcp: silinir', (SELECT CAST(COUNT(*) AS CHAR) FROM mcp_connection WHERE mcp_id = @u8mcp), '0');
CALL t_err('mcp: olmayan baglanti silinemez', 'CALL sp_mcp_connection_delete(@u8mcp)', 45108);

-- ---- Günlük kullanım view'ı (U8, E4) ----
-- Seed isteği 1: 15 Ağustos 2026, müşteri 1, proje 1, model 1, başarılı.
CALL t_eq('view: seed gunu',
  (SELECT CONCAT_WS('|', requests, success, input_tokens, output_tokens, cache_hit_tokens, cost) FROM v_usage_daily
   WHERE customer_id = 1 AND project_id = 1 AND model_id = 1 AND usage_date = '2026-08-15'),
  (SELECT CONCAT_WS('|', 1, 1, input_tokens, output_tokens, cache_hit_tokens, cost) FROM inference_request WHERE request_id = 1));
-- İstanbul gün sınırı: 31 Mart 2025 21:30 UTC = 1 Nisan 00:30 İstanbul (Yavuz'un fatura dönemlerinden uzak). Başarısız istek sayılır ama token/maliyet eklemez.
INSERT INTO inference_request (idempotency_key, key_id, price_id, status, input_tokens, output_tokens, cache_hit_tokens, cost,
  max_instances_at_request, served_by, local_model, created_at, last_heartbeat_at, finished_at) VALUES
  ('u8-view-a', 2, 4, 'success', 100, 10, 40, 0.25, 6, 'local', 'm', '2025-03-31 21:30:00', '2025-03-31 21:30:00', '2025-03-31 21:30:01'),
  ('u8-view-b', 2, 4, 'error', 900, 0, 0, 0, 6, 'local', 'm', '2025-03-31 22:00:00', '2025-03-31 22:00:00', '2025-03-31 22:00:01'),
  ('u8-view-c', 2, 4, 'success', 1, 1, 0, 0.01, 6, 'local', 'm', '2025-03-31 20:59:59', '2025-03-31 20:59:59', '2025-03-31 21:00:00');
CALL t_eq('view: istanbul gunu ve durumlar',
  (SELECT CONCAT_WS('|', requests, success, errors, input_tokens, output_tokens, cache_hit_tokens, cost) FROM v_usage_daily
   WHERE project_id = 2 AND model_id = 3 AND usage_date = '2025-04-01'), '2|1|1|100|10|40|0.25000000');
CALL t_eq('view: sinirdan once onceki gun',
  (SELECT CONCAT_WS('|', requests, cost) FROM v_usage_daily WHERE project_id = 2 AND model_id = 3 AND usage_date = '2025-03-31'), '1|0.01000000');
CALL t_eq('view: saglayici kolonu', (SELECT CAST(provider_id AS CHAR) FROM v_usage_daily WHERE model_id = 3 LIMIT 1), '2');

SELECT line FROM t_result ORDER BY seq;

-- Sorgu planı: running sayımı indeks kullanmalı.
EXPLAIN SELECT COUNT(*)
  FROM inference_request r
  JOIN model_price p ON p.price_id = r.price_id
  JOIN ai_model m ON m.model_id = p.model_id
  WHERE r.status = 'running' AND m.provider_id = 1;

DROP PROCEDURE t_eq;
DROP PROCEDURE t_err;
DROP TEMPORARY TABLE t_result;
