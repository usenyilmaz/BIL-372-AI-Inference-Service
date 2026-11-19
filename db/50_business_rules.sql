-- 50_business_rules.sql — koordinasyon: Yavuz Selim Oktar
-- Üç sahibin kontrollü yazma yordamları ve ortak kontroller burada birleştirilir; her yordamın içeriğini sahibi yazar.
-- Çakışmayı azaltmak için her sahip kendi bölümüne ekleme yapar; başka bölümü düzenlemez.
-- Bölümler: Ural (kapasite, fiyat, erişim) ve Yavuz (abonelik, indirim, fatura, ödeme). Anıl'ın müşteri oluşturma yordamı 10_identity.sql içindedir.

-- ==== Anıl Serdar Ünal: müşteri oluşturma ====

-- ==== Ural Şenyılmaz: kapasite ayırma / sonlandırma ====

-- Hata kodları (SQLSTATE 45000, API katmanı MYSQL_ERRNO ile eşler):
--   45101 CAPACITY_FULL         45105 MODEL_INACTIVE         45109 REQUEST_NOT_FOUND
--   45102 KEY_REVOKED           45106 NO_PRICE               45110 LIMIT_BELOW_ACTIVE
--   45103 KEY_NOT_FOUND         45107 IDEMPOTENCY_CONFLICT   45111 PROVIDER_NOT_FOUND
--   45104 MODEL_NOT_FOUND       45108 INVALID_ARGUMENT       45112 IMMUTABLE_RECORD
-- Yordamlar kendi transaction'ını açar. Açık transaction içinden çağrı SET TRANSACTION adımında 1568 ile reddedilir;
-- çağıranın transaction'ı bozulmaz. Dış AI isteği sp_inference_reserve commit ettikten sonra yapılır.
-- Kilit sırası her zaman provider -> inference_request -> api_key.

DROP TRIGGER IF EXISTS trg_provider_limit_guard;
DROP TRIGGER IF EXISTS trg_ai_model_provider_fixed;
DROP TRIGGER IF EXISTS trg_model_price_used_fixed;
DROP TRIGGER IF EXISTS trg_api_key_revocation_fixed;
DROP TRIGGER IF EXISTS trg_inference_request_guard;
DROP EVENT IF EXISTS ev_inference_reap_stale;
DROP FUNCTION IF EXISTS fn_inference_cost;
DROP FUNCTION IF EXISTS fn_price_id_at;
DROP PROCEDURE IF EXISTS sp_inference_reserve;
DROP PROCEDURE IF EXISTS sp_inference_finish;
DROP PROCEDURE IF EXISTS sp_inference_heartbeat;
DROP PROCEDURE IF EXISTS sp_inference_reap_stale;
DROP PROCEDURE IF EXISTS sp_provider_set_limit;
DROP PROCEDURE IF EXISTS sp_api_key_revoke;
DROP PROCEDURE IF EXISTS sp_mcp_connection_add;

DELIMITER $$

-- Tek yuvarlama noktası. "/ 1000000" yazılmaz: MySQL bölmede ölçeği div_precision_increment kadar kırpar ve
-- ikinci bir yuvarlama olur. 0.000001 ile çarpım tam sayısal kalır (ölçek 14), ROUND yalnızca burada uygulanır.
CREATE FUNCTION fn_inference_cost(
  p_input_tokens BIGINT UNSIGNED, p_output_tokens BIGINT UNSIGNED, p_cache_hit_tokens BIGINT UNSIGNED,
  p_input_price DECIMAL(18,8), p_output_price DECIMAL(18,8), p_cache_hit_price DECIMAL(18,8)
) RETURNS DECIMAL(20,8) DETERMINISTIC NO SQL
BEGIN
  IF p_cache_hit_tokens > p_input_tokens THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45108, MESSAGE_TEXT = 'INVALID_ARGUMENT: cache_hit_tokens > input_tokens';
  END IF;
  RETURN ROUND((
      (p_input_tokens - p_cache_hit_tokens) * p_input_price
      + p_output_tokens * p_output_price
      + p_cache_hit_tokens * p_cache_hit_price
    ) * 0.000001, 8);
END$$

-- valid_from değeri verilen anı aşmayan en yeni fiyat; yoksa NULL.
CREATE FUNCTION fn_price_id_at(p_model_id BIGINT UNSIGNED, p_at DATETIME(6))
RETURNS BIGINT UNSIGNED NOT DETERMINISTIC READS SQL DATA
BEGIN
  RETURN (SELECT price_id FROM model_price
          WHERE model_id = p_model_id AND valid_from <= p_at
          ORDER BY valid_from DESC LIMIT 1);
END$$

CREATE PROCEDURE sp_inference_reserve(
  IN  p_key_id BIGINT UNSIGNED,
  IN  p_model_id BIGINT UNSIGNED,
  IN  p_idempotency_key VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin,
  OUT p_request_id BIGINT UNSIGNED,
  OUT p_status VARCHAR(16),
  OUT p_replayed BOOLEAN
)
BEGIN
  SET p_request_id = NULL, p_status = NULL, p_replayed = FALSE;
  IF p_key_id IS NULL OR p_model_id IS NULL OR p_idempotency_key IS NULL OR p_idempotency_key = '' THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45108, MESSAGE_TEXT = 'INVALID_ARGUMENT: key, model and idempotency key are required';
  END IF;

  SET TRANSACTION ISOLATION LEVEL READ COMMITTED;

  body: BEGIN
    DECLARE v_provider_id, v_project_id, v_price_id, v_existing_model BIGINT UNSIGNED DEFAULT NULL;
    DECLARE v_max_instances, v_running INT UNSIGNED DEFAULT 0;
    DECLARE v_is_active BOOLEAN DEFAULT FALSE;
    DECLARE v_revoked_at, v_now DATETIME(6) DEFAULT NULL;
    DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;
    DECLARE CONTINUE HANDLER FOR NOT FOUND BEGIN END;

    SELECT provider_id, is_active INTO v_provider_id, v_is_active FROM ai_model WHERE model_id = p_model_id;
    IF v_provider_id IS NULL THEN
      SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45104, MESSAGE_TEXT = 'MODEL_NOT_FOUND';
    END IF;

    START TRANSACTION;
    SELECT max_instances INTO v_max_instances FROM provider WHERE provider_id = v_provider_id FOR UPDATE;
    SET v_now = UTC_TIMESTAMP(6);

    -- Tekrar gelen istek, kapasite dolu olsa da mevcut kaydı döndürür: ikinci slot ve ikinci ücret oluşmaz.
    SELECT r.request_id, r.status, p.model_id INTO p_request_id, p_status, v_existing_model
      FROM inference_request r JOIN model_price p ON p.price_id = r.price_id
      WHERE r.key_id = p_key_id AND r.idempotency_key = p_idempotency_key;
    IF p_request_id IS NOT NULL THEN
      IF v_existing_model <> p_model_id THEN
        SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45107, MESSAGE_TEXT = 'IDEMPOTENCY_CONFLICT: key already used for another model';
      END IF;
      SET p_replayed = TRUE;
      COMMIT;
      LEAVE body;
    END IF;

    SELECT COUNT(*) INTO v_running
      FROM inference_request r
      JOIN model_price p ON p.price_id = r.price_id
      JOIN ai_model m ON m.model_id = p.model_id
      WHERE r.status = 'running' AND m.provider_id = v_provider_id;
    IF v_running >= v_max_instances THEN
      SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45101, MESSAGE_TEXT = 'CAPACITY_FULL';
    END IF;

    IF NOT v_is_active THEN
      SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45105, MESSAGE_TEXT = 'MODEL_INACTIVE';
    END IF;
    SET v_price_id = fn_price_id_at(p_model_id, v_now);
    IF v_price_id IS NULL THEN
      SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45106, MESSAGE_TEXT = 'NO_PRICE';
    END IF;
    -- FOR SHARE: eşzamanlı iptal bu kontrolden sonra, ekleme commit olana kadar araya giremez.
    SELECT project_id, revoked_at INTO v_project_id, v_revoked_at FROM api_key WHERE key_id = p_key_id FOR SHARE;
    IF v_project_id IS NULL THEN
      SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45103, MESSAGE_TEXT = 'KEY_NOT_FOUND';
    END IF;
    IF v_revoked_at IS NOT NULL THEN
      SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45102, MESSAGE_TEXT = 'KEY_REVOKED';
    END IF;

    INSERT INTO inference_request
      (idempotency_key, key_id, price_id, status, max_instances_at_request, created_at, started_at, last_heartbeat_at)
      VALUES (p_idempotency_key, p_key_id, v_price_id, 'running', v_max_instances, v_now, v_now, v_now);
    SET p_request_id = LAST_INSERT_ID(), p_status = 'running';
    COMMIT;
  END;
END$$

-- p_status: success | error | cancelled. Yalnızca success ücretlenir; ücret isteğe yazılmış price_id ile hesaplanır.
-- Bitmiş isteğe tekrar çağrı hiçbir şey değiştirmez ve 'already_finished' ile mevcut durumu döndürür.
CREATE PROCEDURE sp_inference_finish(
  IN  p_request_id BIGINT UNSIGNED,
  IN  p_status VARCHAR(16),
  IN  p_input_tokens BIGINT UNSIGNED,
  IN  p_output_tokens BIGINT UNSIGNED,
  IN  p_cache_hit_tokens BIGINT UNSIGNED,
  IN  p_error_code VARCHAR(32),
  OUT p_outcome VARCHAR(16),
  OUT p_final_status VARCHAR(16),
  OUT p_cost DECIMAL(20,8)
)
BEGIN
  DECLARE v_input, v_output, v_cache BIGINT UNSIGNED DEFAULT 0;

  SET p_outcome = NULL, p_final_status = NULL, p_cost = NULL;
  IF p_status IS NULL OR p_status NOT IN ('success', 'error', 'cancelled') THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45108, MESSAGE_TEXT = 'INVALID_ARGUMENT: status must be success, error or cancelled';
  END IF;
  IF p_status = 'success' AND (p_input_tokens IS NULL OR p_output_tokens IS NULL OR p_cache_hit_tokens IS NULL) THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45108, MESSAGE_TEXT = 'INVALID_ARGUMENT: token counts are required for success';
  END IF;
  SET v_input = COALESCE(p_input_tokens, 0), v_output = COALESCE(p_output_tokens, 0), v_cache = COALESCE(p_cache_hit_tokens, 0);
  IF v_cache > v_input THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45108, MESSAGE_TEXT = 'INVALID_ARGUMENT: cache_hit_tokens > input_tokens';
  END IF;

  SET TRANSACTION ISOLATION LEVEL READ COMMITTED;

  body: BEGIN
    DECLARE v_provider_id, v_locked BIGINT UNSIGNED DEFAULT NULL;
    DECLARE v_input_price, v_output_price, v_cache_price DECIMAL(18,8);
    DECLARE v_current_status VARCHAR(16);
    DECLARE v_current_cost DECIMAL(20,8);
    DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;
    DECLARE CONTINUE HANDLER FOR NOT FOUND BEGIN END;

    SELECT m.provider_id INTO v_provider_id
      FROM inference_request r
      JOIN model_price p ON p.price_id = r.price_id
      JOIN ai_model m ON m.model_id = p.model_id
      WHERE r.request_id = p_request_id;
    IF v_provider_id IS NULL THEN
      SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45109, MESSAGE_TEXT = 'REQUEST_NOT_FOUND';
    END IF;

    START TRANSACTION;
    SELECT provider_id INTO v_locked FROM provider WHERE provider_id = v_provider_id FOR UPDATE;
    SELECT r.status, r.cost, p.input_price, p.output_price, p.cache_hit_price
      INTO v_current_status, v_current_cost, v_input_price, v_output_price, v_cache_price
      FROM inference_request r JOIN model_price p ON p.price_id = r.price_id
      WHERE r.request_id = p_request_id
      FOR UPDATE OF r;

    IF v_current_status <> 'running' THEN
      SET p_outcome = 'already_finished', p_final_status = v_current_status, p_cost = v_current_cost;
      COMMIT;
      LEAVE body;
    END IF;

    SET p_cost = IF(p_status = 'success',
                    fn_inference_cost(v_input, v_output, v_cache, v_input_price, v_output_price, v_cache_price), 0);
    UPDATE inference_request
      SET status = p_status, error_code = IF(p_status = 'success', NULL, p_error_code),
          input_tokens = v_input, output_tokens = v_output, cache_hit_tokens = v_cache,
          cost = p_cost, finished_at = UTC_TIMESTAMP(6)
      WHERE request_id = p_request_id;
    SET p_outcome = 'finished', p_final_status = p_status;
    COMMIT;
  END;
END$$

-- Kapasite değiştirmediği için sağlayıcı kilidi almaz; yalnızca çalışan kaydın zamanını ilerletir.
CREATE PROCEDURE sp_inference_heartbeat(IN p_request_id BIGINT UNSIGNED, OUT p_alive BOOLEAN)
BEGIN
  UPDATE inference_request SET last_heartbeat_at = UTC_TIMESTAMP(6)
    WHERE request_id = p_request_id AND status = 'running';
  SET p_alive = ROW_COUNT() > 0;
END$$

-- Heartbeat'i kesilmiş istekleri error/TIMEOUT ile kapatır (ücret 0). Süreç çökse de slot böyle geri döner.
-- Her sağlayıcı kendi kısa transaction'ındadır. Geç gelen sp_inference_finish 'already_finished' alır.
CREATE PROCEDURE sp_inference_reap_stale(IN p_timeout_seconds INT UNSIGNED, OUT p_reaped INT UNSIGNED)
BEGIN
  IF p_timeout_seconds IS NULL OR p_timeout_seconds = 0 THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45108, MESSAGE_TEXT = 'INVALID_ARGUMENT: timeout must be positive';
  END IF;
  SET p_reaped = 0;

  SET TRANSACTION ISOLATION LEVEL READ COMMITTED;

  body: BEGIN
    DECLARE v_cutoff DATETIME(6) DEFAULT (UTC_TIMESTAMP(6) - INTERVAL p_timeout_seconds SECOND);
    DECLARE v_last BIGINT UNSIGNED DEFAULT 0;
    DECLARE v_provider_id, v_locked BIGINT UNSIGNED DEFAULT NULL;
    DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;

    reap: LOOP
      SET v_provider_id = (
        SELECT MIN(m.provider_id)
        FROM inference_request r
        JOIN model_price p ON p.price_id = r.price_id
        JOIN ai_model m ON m.model_id = p.model_id
        WHERE r.status = 'running' AND r.last_heartbeat_at < v_cutoff AND m.provider_id > v_last);
      IF v_provider_id IS NULL THEN
        LEAVE reap;
      END IF;

      SET TRANSACTION ISOLATION LEVEL READ COMMITTED;
      START TRANSACTION;
      SELECT provider_id INTO v_locked FROM provider WHERE provider_id = v_provider_id FOR UPDATE;
      UPDATE inference_request r
        JOIN model_price p ON p.price_id = r.price_id
        JOIN ai_model m ON m.model_id = p.model_id
        SET r.status = 'error', r.error_code = 'TIMEOUT', r.finished_at = UTC_TIMESTAMP(6)
        WHERE r.status = 'running' AND r.last_heartbeat_at < v_cutoff AND m.provider_id = v_provider_id;
      SET p_reaped = p_reaped + ROW_COUNT();
      COMMIT;
      SET v_last = v_provider_id;
    END LOOP;
  END;
END$$

CREATE PROCEDURE sp_provider_set_limit(IN p_provider_id BIGINT UNSIGNED, IN p_max_instances INT UNSIGNED)
BEGIN
  IF p_max_instances IS NULL OR p_max_instances = 0 THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45108, MESSAGE_TEXT = 'INVALID_ARGUMENT: max_instances must be positive';
  END IF;

  SET TRANSACTION ISOLATION LEVEL READ COMMITTED;

  body: BEGIN
    DECLARE v_locked BIGINT UNSIGNED DEFAULT NULL;
    DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;
    DECLARE CONTINUE HANDLER FOR NOT FOUND BEGIN END;

    START TRANSACTION;
    SELECT provider_id INTO v_locked FROM provider WHERE provider_id = p_provider_id FOR UPDATE;
    IF v_locked IS NULL THEN
      SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45111, MESSAGE_TEXT = 'PROVIDER_NOT_FOUND';
    END IF;
    -- Aktif sayı kontrolü trg_provider_limit_guard içindedir; doğrudan UPDATE de aynı kurala takılır.
    UPDATE provider SET max_instances = p_max_instances WHERE provider_id = p_provider_id;
    COMMIT;
  END;
END$$

-- Tekrar çağrı ilk iptal zamanını korur.
CREATE PROCEDURE sp_api_key_revoke(IN p_key_id BIGINT UNSIGNED)
BEGIN
  IF NOT EXISTS (SELECT 1 FROM api_key WHERE key_id = p_key_id) THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45103, MESSAGE_TEXT = 'KEY_NOT_FOUND';
  END IF;
  UPDATE api_key SET revoked_at = UTC_TIMESTAMP(6) WHERE key_id = p_key_id AND revoked_at IS NULL;
END$$

CREATE PROCEDURE sp_mcp_connection_add(
  IN p_project_id BIGINT UNSIGNED, IN p_name VARCHAR(120), IN p_server_url VARCHAR(2048), OUT p_mcp_id BIGINT UNSIGNED
)
BEGIN
  IF p_server_url IS NULL
     OR NOT REGEXP_LIKE(p_server_url, '^https?://[^/@?#\\s]+(/[^\\s]*)?$')
     OR REGEXP_LIKE(p_server_url, '[?&](token|api[_-]?key|password|secret)=', 'i') THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45108, MESSAGE_TEXT = 'INVALID_ARGUMENT: server_url must be http(s) without credentials';
  END IF;
  INSERT INTO mcp_connection (project_id, name, server_url) VALUES (p_project_id, p_name, p_server_url);
  SET p_mcp_id = LAST_INSERT_ID();
END$$

-- Tetikleyiciler: yordamları atlayan doğrudan yazmalara karşı son savunma.
CREATE TRIGGER trg_provider_limit_guard BEFORE UPDATE ON provider FOR EACH ROW
BEGIN
  IF NEW.max_instances < OLD.max_instances AND NEW.max_instances < (
       SELECT COUNT(*) FROM inference_request r
       JOIN model_price p ON p.price_id = r.price_id
       JOIN ai_model m ON m.model_id = p.model_id
       WHERE r.status = 'running' AND m.provider_id = OLD.provider_id) THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45110, MESSAGE_TEXT = 'LIMIT_BELOW_ACTIVE';
  END IF;
END$$

CREATE TRIGGER trg_ai_model_provider_fixed BEFORE UPDATE ON ai_model FOR EACH ROW
BEGIN
  IF NEW.provider_id <> OLD.provider_id AND EXISTS (
       SELECT 1 FROM inference_request r JOIN model_price p ON p.price_id = r.price_id
       WHERE p.model_id = OLD.model_id) THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45112, MESSAGE_TEXT = 'IMMUTABLE_RECORD: model has requests, open a new model';
  END IF;
END$$

CREATE TRIGGER trg_model_price_used_fixed BEFORE UPDATE ON model_price FOR EACH ROW
BEGIN
  IF EXISTS (SELECT 1 FROM inference_request WHERE price_id = OLD.price_id) THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45112, MESSAGE_TEXT = 'IMMUTABLE_RECORD: price is used, open a new period';
  END IF;
END$$

CREATE TRIGGER trg_api_key_revocation_fixed BEFORE UPDATE ON api_key FOR EACH ROW
BEGIN
  IF OLD.revoked_at IS NOT NULL AND NOT (NEW.revoked_at <=> OLD.revoked_at) THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45112, MESSAGE_TEXT = 'IMMUTABLE_RECORD: revocation cannot be undone';
  END IF;
END$$

-- Bitmiş istekte yalnızca invoice_id değişebilir; anahtar, fiyat ve kapasite anlık görüntüsü hiç değişmez.
CREATE TRIGGER trg_inference_request_guard BEFORE UPDATE ON inference_request FOR EACH ROW
BEGIN
  IF NEW.key_id <> OLD.key_id OR NEW.price_id <> OLD.price_id OR NEW.idempotency_key <> OLD.idempotency_key
     OR NEW.max_instances_at_request <> OLD.max_instances_at_request
     OR (OLD.status <> 'running' AND (
          NEW.status <> OLD.status OR NEW.cost <> OLD.cost
          OR NEW.input_tokens <> OLD.input_tokens OR NEW.output_tokens <> OLD.output_tokens
          OR NEW.cache_hit_tokens <> OLD.cache_hit_tokens
          OR NOT (NEW.error_code <=> OLD.error_code) OR NOT (NEW.finished_at <=> OLD.finished_at))) THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45112, MESSAGE_TEXT = 'IMMUTABLE_RECORD: finished request cannot change';
  END IF;
END$$

DELIMITER ;

-- event_scheduler 8.4'te varsayılan olarak açıktır; kapalıysa sunucu aynı yordamı periyodik çağırmalıdır.
CREATE EVENT ev_inference_reap_stale ON SCHEDULE EVERY 1 MINUTE
  DO CALL sp_inference_reap_stale(300, @ev_inference_reaped);

-- ==== Yavuz Selim Oktar: faturalama / ödeme ====

-- Hata kodları (SQLSTATE 45000, API katmanı MYSQL_ERRNO ile eşler):
--   45301 INVALID_ARGUMENT          45306 DISCOUNT_LIMIT            45311 PAYMENT_REFERENCE_CONFLICT
--   45302 CUSTOMER_NOT_FOUND        45307 PERIOD_NOT_CLOSED         45312 IMMUTABLE_RECORD
--   45303 SUBSCRIPTION_NOT_ACTIVE   45308 INVOICE_NOT_FOUND         45313 INVOICE_MISMATCH
--   45304 DISCOUNT_NOT_FOUND        45309 REQUESTS_STILL_RUNNING    45314 ALREADY_INVOICED
--   45305 DISCOUNT_EXPIRED          45310 OVERPAYMENT
-- Yordamlar Ural'ınkiler gibi kendi READ COMMITTED transaction'ını açar; açık transaction içinden çağrı 1568 ile reddedilir.
-- Kilit sırası her zaman customer -> subscription -> invoice -> inference_request -> payment.
-- Dönemler Europe/Istanbul takvim ayıdır. Türkiye 2016'dan beri sabit UTC+03:00 kullandığından dönüşüm
-- saat dilimi tablosu gerektirmeyen sabit ofsetle yapılır (CONVERT_TZ '+03:00').

DROP TRIGGER IF EXISTS trg_subscription_guard;
DROP TRIGGER IF EXISTS trg_subscription_no_delete;
DROP TRIGGER IF EXISTS trg_discount_guard;
DROP TRIGGER IF EXISTS trg_discount_no_delete;
DROP TRIGGER IF EXISTS trg_subscription_discount_cap;
DROP TRIGGER IF EXISTS trg_invoice_guard;
DROP TRIGGER IF EXISTS trg_invoice_no_delete;
DROP TRIGGER IF EXISTS trg_payment_overpayment_guard;
DROP TRIGGER IF EXISTS trg_payment_no_update;
DROP TRIGGER IF EXISTS trg_payment_no_delete;
DROP TRIGGER IF EXISTS trg_inference_request_invoice_link;
DROP FUNCTION IF EXISTS fn_billing_period_start;
DROP FUNCTION IF EXISTS fn_billing_period_end;
DROP PROCEDURE IF EXISTS sp_subscription_change;
DROP PROCEDURE IF EXISTS sp_discount_create;
DROP PROCEDURE IF EXISTS sp_subscription_discount_add;
DROP PROCEDURE IF EXISTS sp_subscription_discount_remove;
DROP PROCEDURE IF EXISTS sp_invoice_generate;
DROP PROCEDURE IF EXISTS sp_payment_record;

DELIMITER $$

-- '2026-10' -> 2026-09-30 21:00:00 UTC. Biçim hatalıysa 45301.
CREATE FUNCTION fn_billing_period_start(p_period CHAR(7))
RETURNS DATETIME(6) DETERMINISTIC NO SQL
BEGIN
  IF p_period IS NULL OR NOT REGEXP_LIKE(p_period, '^[0-9]{4}-(0[1-9]|1[0-2])$') THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45301, MESSAGE_TEXT = 'INVALID_ARGUMENT: period must be YYYY-MM';
  END IF;
  RETURN CONVERT_TZ(CAST(CONCAT(p_period, '-01 00:00:00') AS DATETIME(6)), '+03:00', '+00:00');
END$$

-- Ay ekleme yerel saatte yapılır: UTC başlangıca 1 ay eklemek (09-30 + 1 ay = 10-30) yanlış sınır verir.
CREATE FUNCTION fn_billing_period_end(p_period CHAR(7))
RETURNS DATETIME(6) DETERMINISTIC NO SQL
BEGIN
  RETURN CONVERT_TZ(CONVERT_TZ(fn_billing_period_start(p_period), '+00:00', '+03:00') + INTERVAL 1 MONTH,
                    '+03:00', '+00:00');
END$$

-- Plan değişimi: etkin abonelik şimdi sona erer, yenisi aynı anda başlar; süresi dolmamış indirimler yeni aboneliğe taşınır.
-- Etkin abonelik yoksa ilk abonelik açılır. Aynı plan seçilirse hiçbir şey değişmez (p_changed = FALSE).
CREATE PROCEDURE sp_subscription_change(
  IN  p_customer_id BIGINT UNSIGNED,
  IN  p_plan VARCHAR(32),
  OUT p_subscription_id BIGINT UNSIGNED,
  OUT p_changed BOOLEAN
)
BEGIN
  SET p_subscription_id = NULL, p_changed = FALSE;
  IF p_customer_id IS NULL OR p_plan IS NULL
     OR CAST(p_plan AS BINARY) NOT IN (_binary'Developer', _binary'Team', _binary'Enterprise') THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45301, MESSAGE_TEXT = 'INVALID_ARGUMENT: plan must be Developer, Team or Enterprise';
  END IF;

  SET TRANSACTION ISOLATION LEVEL READ COMMITTED;

  body: BEGIN
    DECLARE v_locked, v_old_id BIGINT UNSIGNED DEFAULT NULL;
    DECLARE v_old_plan VARCHAR(32) DEFAULT NULL;
    DECLARE v_now DATETIME(6) DEFAULT NULL;
    DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;
    DECLARE CONTINUE HANDLER FOR NOT FOUND BEGIN END;

    START TRANSACTION;
    SELECT customer_id INTO v_locked FROM customer WHERE customer_id = p_customer_id FOR UPDATE;
    IF v_locked IS NULL THEN
      SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45302, MESSAGE_TEXT = 'CUSTOMER_NOT_FOUND';
    END IF;
    SELECT subscription_id, plan INTO v_old_id, v_old_plan
      FROM subscription WHERE customer_id = p_customer_id AND ended_at IS NULL FOR UPDATE;

    IF v_old_id IS NOT NULL AND CAST(v_old_plan AS BINARY) = CAST(p_plan AS BINARY) THEN
      SET p_subscription_id = v_old_id;
      COMMIT;
      LEAVE body;
    END IF;

    SET v_now = UTC_TIMESTAMP(6);
    IF v_old_id IS NOT NULL THEN
      UPDATE subscription SET ended_at = v_now WHERE subscription_id = v_old_id;
    END IF;
    INSERT INTO subscription (customer_id, plan, started_at) VALUES (p_customer_id, p_plan, v_now);
    SET p_subscription_id = LAST_INSERT_ID(), p_changed = TRUE;
    IF v_old_id IS NOT NULL THEN
      INSERT INTO subscription_discount (subscription_id, discount_id)
        SELECT p_subscription_id, sd.discount_id
        FROM subscription_discount sd JOIN discount d ON d.discount_id = sd.discount_id
        WHERE sd.subscription_id = v_old_id AND (d.valid_to IS NULL OR d.valid_to > v_now);
    END IF;
    COMMIT;
  END;
END$$

-- Kataloğa indirim ekler. p_attach_subscription_id verilirse aynı transaction içinde o etkin aboneliğe de atar
-- (arayüzdeki "Yeni indirim" formu). Oran en çok iki ondalıklıdır; DECIMAL(5,2) sessizce yuvarlamasın diye burada denetlenir.
CREATE PROCEDURE sp_discount_create(
  IN  p_name VARCHAR(120),
  IN  p_rate DECIMAL(10,4),
  IN  p_valid_from DATETIME(6),
  IN  p_valid_to DATETIME(6),
  IN  p_attach_subscription_id BIGINT UNSIGNED,
  OUT p_discount_id BIGINT UNSIGNED
)
BEGIN
  SET p_discount_id = NULL;
  IF p_name IS NULL OR CHAR_LENGTH(TRIM(p_name)) = 0 OR p_valid_from IS NULL
     OR p_rate IS NULL OR p_rate <= 0 OR p_rate > 100 OR p_rate <> ROUND(p_rate, 2)
     OR (p_valid_to IS NOT NULL AND p_valid_to <= p_valid_from) THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45301,
      MESSAGE_TEXT = 'INVALID_ARGUMENT: name required, 0 < rate <= 100 with 2 decimals, valid_to after valid_from';
  END IF;

  SET TRANSACTION ISOLATION LEVEL READ COMMITTED;

  body: BEGIN
    DECLARE v_locked BIGINT UNSIGNED DEFAULT NULL;
    DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;
    DECLARE CONTINUE HANDLER FOR NOT FOUND BEGIN END;

    START TRANSACTION;
    IF p_attach_subscription_id IS NOT NULL THEN
      SELECT subscription_id INTO v_locked FROM subscription
        WHERE subscription_id = p_attach_subscription_id AND ended_at IS NULL FOR UPDATE;
      IF v_locked IS NULL THEN
        SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45303, MESSAGE_TEXT = 'SUBSCRIPTION_NOT_ACTIVE';
      END IF;
      IF p_valid_to IS NOT NULL AND p_valid_to <= UTC_TIMESTAMP(6) THEN
        SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45305, MESSAGE_TEXT = 'DISCOUNT_EXPIRED';
      END IF;
    END IF;
    INSERT INTO discount (name, rate, valid_from, valid_to) VALUES (TRIM(p_name), p_rate, p_valid_from, p_valid_to);
    SET p_discount_id = LAST_INSERT_ID();
    IF p_attach_subscription_id IS NOT NULL THEN
      -- %100 sınırı trg_subscription_discount_cap içindedir; aşılırsa indirim kaydı da geri alınır.
      INSERT INTO subscription_discount (subscription_id, discount_id) VALUES (p_attach_subscription_id, p_discount_id);
    END IF;
    COMMIT;
  END;
END$$

-- Yalnızca etkin aboneliğe, süresi dolmamış indirim atanır. Yinelenen atama PK ile 1062 alır.
-- Abonelik satırı kilitlendiği için aynı aboneliğe eşzamanlı iki atama %100 sınırını birlikte aşamaz.
CREATE PROCEDURE sp_subscription_discount_add(IN p_subscription_id BIGINT UNSIGNED, IN p_discount_id BIGINT UNSIGNED)
BEGIN
  IF p_subscription_id IS NULL OR p_discount_id IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45301, MESSAGE_TEXT = 'INVALID_ARGUMENT: subscription and discount are required';
  END IF;

  SET TRANSACTION ISOLATION LEVEL READ COMMITTED;

  body: BEGIN
    DECLARE v_locked, v_discount BIGINT UNSIGNED DEFAULT NULL;
    DECLARE v_valid_to DATETIME(6) DEFAULT NULL;
    DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;
    DECLARE CONTINUE HANDLER FOR NOT FOUND BEGIN END;

    START TRANSACTION;
    SELECT subscription_id INTO v_locked FROM subscription
      WHERE subscription_id = p_subscription_id AND ended_at IS NULL FOR UPDATE;
    IF v_locked IS NULL THEN
      SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45303, MESSAGE_TEXT = 'SUBSCRIPTION_NOT_ACTIVE';
    END IF;
    SELECT discount_id, valid_to INTO v_discount, v_valid_to FROM discount WHERE discount_id = p_discount_id;
    IF v_discount IS NULL THEN
      SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45304, MESSAGE_TEXT = 'DISCOUNT_NOT_FOUND';
    END IF;
    IF v_valid_to IS NOT NULL AND v_valid_to <= UTC_TIMESTAMP(6) THEN
      SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45305, MESSAGE_TEXT = 'DISCOUNT_EXPIRED';
    END IF;
    INSERT INTO subscription_discount (subscription_id, discount_id) VALUES (p_subscription_id, p_discount_id);
    COMMIT;
  END;
END$$

-- Etkin abonelikten indirimi kaldırır. Kesilmiş faturalar oranı anlık görüntü olarak tuttuğu için etkilenmez.
CREATE PROCEDURE sp_subscription_discount_remove(IN p_subscription_id BIGINT UNSIGNED, IN p_discount_id BIGINT UNSIGNED)
BEGIN
  SET TRANSACTION ISOLATION LEVEL READ COMMITTED;

  body: BEGIN
    DECLARE v_locked BIGINT UNSIGNED DEFAULT NULL;
    DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;
    DECLARE CONTINUE HANDLER FOR NOT FOUND BEGIN END;

    START TRANSACTION;
    SELECT subscription_id INTO v_locked FROM subscription
      WHERE subscription_id = p_subscription_id AND ended_at IS NULL FOR UPDATE;
    IF v_locked IS NULL THEN
      SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45303, MESSAGE_TEXT = 'SUBSCRIPTION_NOT_ACTIVE';
    END IF;
    DELETE FROM subscription_discount WHERE subscription_id = p_subscription_id AND discount_id = p_discount_id;
    IF ROW_COUNT() = 0 THEN
      SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45304, MESSAGE_TEXT = 'DISCOUNT_NOT_FOUND: not attached to this subscription';
    END IF;
    COMMIT;
  END;
END$$

-- Kapanmış bir dönem için müşterinin faturalanmamış başarılı isteklerinden fatura keser ve istekleri aynı transaction'da bağlar.
-- p_outcome: created | existing (aynı müşteri+dönem için tekrar çağrı aynı faturayı döndürür) | empty (istek yok, fatura kesilmez).
-- İsteğin müşterisi api_key -> project -> customer ile bulunur; dönem isteğin created_at anına göredir, [start, end).
-- İndirim oranı dönem başlangıcında etkin olan aboneliğin o anda geçerli indirimlerinin toplamıdır (arayüzle aynı).
-- Yuvarlama yalnızca indirim tutarında, 8 ondalığa yapılır; total = subtotal - discount_amount tam eşitliktir.
CREATE PROCEDURE sp_invoice_generate(
  IN  p_customer_id BIGINT UNSIGNED,
  IN  p_period CHAR(7),
  OUT p_invoice_id BIGINT UNSIGNED,
  OUT p_outcome VARCHAR(16)
)
BEGIN
  DECLARE v_start, v_end DATETIME(6) DEFAULT NULL;

  SET p_invoice_id = NULL, p_outcome = NULL;
  IF p_customer_id IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45301, MESSAGE_TEXT = 'INVALID_ARGUMENT: customer is required';
  END IF;
  SET v_start = fn_billing_period_start(p_period), v_end = fn_billing_period_end(p_period);
  IF v_end > UTC_TIMESTAMP(6) THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45307, MESSAGE_TEXT = 'PERIOD_NOT_CLOSED';
  END IF;

  SET TRANSACTION ISOLATION LEVEL READ COMMITTED;

  body: BEGIN
    DECLARE v_locked BIGINT UNSIGNED DEFAULT NULL;
    DECLARE v_count BIGINT UNSIGNED DEFAULT 0;
    DECLARE v_subtotal, v_discount DECIMAL(20,8) DEFAULT 0;
    DECLARE v_rate DECIMAL(5,2) DEFAULT 0;
    DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;
    DECLARE CONTINUE HANDLER FOR NOT FOUND BEGIN END;

    START TRANSACTION;
    -- Müşteri satırı kilidi aynı müşteri için eşzamanlı faturalamayı sıraya sokar.
    SELECT customer_id INTO v_locked FROM customer WHERE customer_id = p_customer_id FOR UPDATE;
    IF v_locked IS NULL THEN
      SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45302, MESSAGE_TEXT = 'CUSTOMER_NOT_FOUND';
    END IF;

    SELECT invoice_id INTO p_invoice_id FROM invoice
      WHERE customer_id = p_customer_id AND period = p_period AND currency = 'USD';
    IF p_invoice_id IS NOT NULL THEN
      SET p_outcome = 'existing';
      COMMIT;
      LEAVE body;
    END IF;

    -- Dönem içinde başlamış ama bitmemiş istek varsa fatura kesilmez; aksi halde sonradan başarılı olan istek hiçbir faturaya giremezdi.
    -- Heartbeat'i kesilen istekler sp_inference_reap_stale ile kapanır; ardından yeniden denenebilir.
    IF EXISTS (SELECT 1 FROM inference_request r
               JOIN api_key k ON k.key_id = r.key_id
               JOIN project p ON p.project_id = k.project_id
               WHERE p.customer_id = p_customer_id AND r.status = 'running' AND r.created_at < v_end) THEN
      SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45309, MESSAGE_TEXT = 'REQUESTS_STILL_RUNNING';
    END IF;

    SELECT COUNT(*), COALESCE(SUM(r.cost), 0) INTO v_count, v_subtotal
      FROM inference_request r
      JOIN api_key k ON k.key_id = r.key_id
      JOIN project p ON p.project_id = k.project_id
      WHERE p.customer_id = p_customer_id AND r.status = 'success' AND r.invoice_id IS NULL
        AND r.created_at >= v_start AND r.created_at < v_end;
    IF v_count = 0 THEN
      SET p_outcome = 'empty';
      COMMIT;
      LEAVE body;
    END IF;

    SELECT LEAST(COALESCE(SUM(d.rate), 0), 100) INTO v_rate
      FROM subscription s
      JOIN subscription_discount sd ON sd.subscription_id = s.subscription_id
      JOIN discount d ON d.discount_id = sd.discount_id
      WHERE s.customer_id = p_customer_id
        AND s.started_at <= v_start AND (s.ended_at IS NULL OR s.ended_at > v_start)
        AND d.valid_from <= v_start AND (d.valid_to IS NULL OR d.valid_to > v_start);
    SET v_discount = ROUND(v_subtotal * v_rate * 0.01, 8);

    INSERT INTO invoice (customer_id, period, period_start, period_end, subtotal, discount_rate, discount_amount, total, status)
      VALUES (p_customer_id, p_period, v_start, v_end, v_subtotal, v_rate, v_discount, v_subtotal - v_discount,
              IF(v_subtotal - v_discount = 0, 'paid', 'open'));
    SET p_invoice_id = LAST_INSERT_ID();

    UPDATE inference_request r
      JOIN api_key k ON k.key_id = r.key_id
      JOIN project p ON p.project_id = k.project_id
      SET r.invoice_id = p_invoice_id
      WHERE p.customer_id = p_customer_id AND r.status = 'success' AND r.invoice_id IS NULL
        AND r.created_at >= v_start AND r.created_at < v_end;
    -- Sayım ile bağlama arasında başka bir yazma araya girdiyse tutar yanlış olur: hepsi geri alınır.
    IF ROW_COUNT() <> v_count THEN
      SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45313, MESSAGE_TEXT = 'INVOICE_MISMATCH: requests changed during invoicing';
    END IF;
    SET p_outcome = 'created';
    COMMIT;
  END;
END$$

-- Ödeme kaydı. Durum arayüzdeki gibi yöntemden türetilir: 'fail' -> failed, diğerleri -> success.
-- Aynı reference ile tekrar çağrı yeni kayıt açmaz, ilk kaydı döndürür (p_replayed = TRUE);
-- aynı reference farklı fatura/tutar/yöntemle gelirse 45311. Başarılı ödemeler fatura tutarını aşamaz.
-- Fatura satırı kilitlenir; aynı faturaya eşzamanlı iki ödeme birlikte fazla ödeme oluşturamaz.
CREATE PROCEDURE sp_payment_record(
  IN  p_invoice_id BIGINT UNSIGNED,
  IN  p_amount DECIMAL(20,8),
  IN  p_method VARCHAR(16),
  IN  p_reference VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin,
  OUT p_payment_id BIGINT UNSIGNED,
  OUT p_payment_status VARCHAR(16),
  OUT p_invoice_status VARCHAR(16),
  OUT p_replayed BOOLEAN
)
BEGIN
  SET p_payment_id = NULL, p_payment_status = NULL, p_invoice_status = NULL, p_replayed = FALSE;
  IF p_invoice_id IS NULL OR p_amount IS NULL OR p_amount <= 0 OR p_reference IS NULL OR p_reference = ''
     OR p_method IS NULL OR CAST(p_method AS BINARY) NOT IN (_binary'saved', _binary'transfer', _binary'fail') THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45301,
      MESSAGE_TEXT = 'INVALID_ARGUMENT: invoice, positive amount, reference and method (saved|transfer|fail) are required';
  END IF;

  SET TRANSACTION ISOLATION LEVEL READ COMMITTED;

  body: BEGIN
    DECLARE v_total, v_paid, v_existing_amount DECIMAL(20,8) DEFAULT NULL;
    DECLARE v_status, v_existing_method VARCHAR(16) DEFAULT NULL;
    DECLARE v_existing_invoice BIGINT UNSIGNED DEFAULT NULL;
    DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;
    DECLARE CONTINUE HANDLER FOR NOT FOUND BEGIN END;

    START TRANSACTION;
    SELECT total, status INTO v_total, v_status FROM invoice WHERE invoice_id = p_invoice_id FOR UPDATE;
    IF v_total IS NULL THEN
      SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45308, MESSAGE_TEXT = 'INVOICE_NOT_FOUND';
    END IF;

    SELECT payment_id, invoice_id, amount, method, status
      INTO p_payment_id, v_existing_invoice, v_existing_amount, v_existing_method, p_payment_status
      FROM payment WHERE reference = p_reference;
    IF p_payment_id IS NOT NULL THEN
      IF v_existing_invoice <> p_invoice_id OR v_existing_amount <> p_amount
         OR CAST(v_existing_method AS BINARY) <> CAST(p_method AS BINARY) THEN
        SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45311, MESSAGE_TEXT = 'PAYMENT_REFERENCE_CONFLICT';
      END IF;
      SET p_replayed = TRUE, p_invoice_status = v_status;
      COMMIT;
      LEAVE body;
    END IF;

    IF v_status = 'paid' THEN
      SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45310, MESSAGE_TEXT = 'OVERPAYMENT: invoice is already paid';
    END IF;
    SELECT COALESCE(SUM(amount), 0) INTO v_paid FROM payment WHERE invoice_id = p_invoice_id AND status = 'success';
    SET p_payment_status = IF(p_method = 'fail', 'failed', 'success');
    IF p_payment_status = 'success' AND v_paid + p_amount > v_total THEN
      SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45310, MESSAGE_TEXT = 'OVERPAYMENT';
    END IF;

    INSERT INTO payment (invoice_id, amount, method, reference, status)
      VALUES (p_invoice_id, p_amount, p_method, p_reference, p_payment_status);
    SET p_payment_id = LAST_INSERT_ID();
    IF p_payment_status = 'success' THEN
      SET v_paid = v_paid + p_amount;
    END IF;
    SET p_invoice_status = IF(v_paid >= v_total, 'paid', IF(v_paid > 0, 'partial', 'open'));
    IF p_invoice_status <> v_status THEN
      UPDATE invoice SET status = p_invoice_status WHERE invoice_id = p_invoice_id;
    END IF;
    COMMIT;
  END;
END$$

-- Tetikleyiciler: yordamları atlayan doğrudan yazmalara karşı son savunma.
-- Abonelikte yalnızca etkin aboneliği sonlandırmak (ended_at NULL -> değer) serbesttir.
CREATE TRIGGER trg_subscription_guard BEFORE UPDATE ON subscription FOR EACH ROW
BEGIN
  IF NEW.customer_id <> OLD.customer_id OR CAST(NEW.plan AS BINARY) <> CAST(OLD.plan AS BINARY)
     OR NEW.started_at <> OLD.started_at
     OR (OLD.ended_at IS NOT NULL AND NOT (NEW.ended_at <=> OLD.ended_at)) THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45312, MESSAGE_TEXT = 'IMMUTABLE_RECORD: subscription can only be ended';
  END IF;
END$$

CREATE TRIGGER trg_subscription_no_delete BEFORE DELETE ON subscription FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45312, MESSAGE_TEXT = 'IMMUTABLE_RECORD: subscriptions are not deleted';
END$$

-- Oran ve başlangıç değişmez; bitiş yalnızca öne çekilebilir (indirimi erken sonlandırma). Uzatma %100 sınırını atlatabilirdi.
CREATE TRIGGER trg_discount_guard BEFORE UPDATE ON discount FOR EACH ROW
BEGIN
  IF NEW.rate <> OLD.rate OR NEW.valid_from <> OLD.valid_from
     OR (NOT (NEW.valid_to <=> OLD.valid_to)
         AND (NEW.valid_to IS NULL OR (OLD.valid_to IS NOT NULL AND NEW.valid_to > OLD.valid_to))) THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45312, MESSAGE_TEXT = 'IMMUTABLE_RECORD: discount rate/start fixed, end can only move earlier';
  END IF;
END$$

CREATE TRIGGER trg_discount_no_delete BEFORE DELETE ON discount FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45312, MESSAGE_TEXT = 'IMMUTABLE_RECORD: discounts are not deleted';
END$$

-- Etkin + başlamamış (süresi dolmamış) indirimlerin toplamı %100'ü geçemez. Süresi dolmuş indirim toplamı etkilemez;
-- bu yüzden seed'deki geçmiş atamalar da kurulabilir. İndirim yoksa toplam NULL olur ve FK 1452 hatası verir.
CREATE TRIGGER trg_subscription_discount_cap BEFORE INSERT ON subscription_discount FOR EACH ROW
BEGIN
  DECLARE v_now DATETIME(6) DEFAULT UTC_TIMESTAMP(6);
  IF (SELECT COALESCE(SUM(d.rate), 0) FROM subscription_discount sd
      JOIN discount d ON d.discount_id = sd.discount_id
      WHERE sd.subscription_id = NEW.subscription_id AND (d.valid_to IS NULL OR d.valid_to > v_now))
     + (SELECT IF(valid_to IS NULL OR valid_to > v_now, rate, 0) FROM discount WHERE discount_id = NEW.discount_id) > 100 THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45306, MESSAGE_TEXT = 'DISCOUNT_LIMIT: valid and upcoming discounts exceed 100%';
  END IF;
END$$

-- Kesilmiş faturada yalnızca durum (ödemelerden türetilen) değişebilir.
CREATE TRIGGER trg_invoice_guard BEFORE UPDATE ON invoice FOR EACH ROW
BEGIN
  IF NEW.customer_id <> OLD.customer_id OR NEW.period <> OLD.period
     OR NEW.period_start <> OLD.period_start OR NEW.period_end <> OLD.period_end
     OR NEW.subtotal <> OLD.subtotal OR NEW.discount_rate <> OLD.discount_rate
     OR NEW.discount_amount <> OLD.discount_amount OR NEW.total <> OLD.total
     OR NEW.currency <> OLD.currency OR NEW.issued_at <> OLD.issued_at THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45312, MESSAGE_TEXT = 'IMMUTABLE_RECORD: issued invoice cannot change';
  END IF;
END$$

CREATE TRIGGER trg_invoice_no_delete BEFORE DELETE ON invoice FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45312, MESSAGE_TEXT = 'IMMUTABLE_RECORD: invoices are not deleted';
END$$

CREATE TRIGGER trg_payment_overpayment_guard BEFORE INSERT ON payment FOR EACH ROW
BEGIN
  IF NEW.status = 'success' AND (SELECT COALESCE(SUM(amount), 0) FROM payment
                                 WHERE invoice_id = NEW.invoice_id AND status = 'success') + NEW.amount
                                > (SELECT total FROM invoice WHERE invoice_id = NEW.invoice_id) THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45310, MESSAGE_TEXT = 'OVERPAYMENT';
  END IF;
END$$

CREATE TRIGGER trg_payment_no_update BEFORE UPDATE ON payment FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45312, MESSAGE_TEXT = 'IMMUTABLE_RECORD: payments cannot change';
END$$

CREATE TRIGGER trg_payment_no_delete BEFORE DELETE ON payment FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45312, MESSAGE_TEXT = 'IMMUTABLE_RECORD: payments are not deleted';
END$$

-- İstek yalnızca kendi müşterisinin, created_at anını kapsayan dönemin faturasına bir kez bağlanır.
-- Başarısız istek (CHECK 3819) ve olmayan fatura (FK 1452) Ural'ın tanımladığı hatalarla reddedilmeye devam eder.
CREATE TRIGGER trg_inference_request_invoice_link BEFORE UPDATE ON inference_request FOR EACH ROW
FOLLOWS trg_inference_request_guard
BEGIN
  DECLARE v_invoice_customer, v_request_customer BIGINT UNSIGNED DEFAULT NULL;
  DECLARE v_start, v_end DATETIME(6) DEFAULT NULL;
  IF NOT (NEW.invoice_id <=> OLD.invoice_id) THEN
    IF OLD.invoice_id IS NOT NULL THEN
      SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45314, MESSAGE_TEXT = 'ALREADY_INVOICED';
    END IF;
    IF NEW.status = 'success' THEN
      SELECT customer_id, period_start, period_end INTO v_invoice_customer, v_start, v_end
        FROM invoice WHERE invoice_id = NEW.invoice_id;
      IF v_invoice_customer IS NOT NULL THEN
        SET v_request_customer = (SELECT p.customer_id FROM api_key k JOIN project p ON p.project_id = k.project_id
                                  WHERE k.key_id = NEW.key_id);
        IF NOT (v_request_customer <=> v_invoice_customer) OR NEW.created_at < v_start OR NEW.created_at >= v_end THEN
          SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45313,
            MESSAGE_TEXT = 'INVOICE_MISMATCH: request belongs to another customer or period';
        END IF;
      END IF;
    END IF;
  END IF;
END$$

DELIMITER ;
