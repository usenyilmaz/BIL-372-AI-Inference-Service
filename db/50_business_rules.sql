-- 50_business_rules.sql — koordinasyon: Yavuz Selim Oktar
-- Üç sahibin kontrollü yazma yordamları ve ortak kontroller burada birleştirilir; her yordamın içeriğini sahibi yazar.
-- Çakışmayı azaltmak için her sahip kendi bölümüne ekleme yapar; başka bölümü düzenlemez.
-- Bölümler: Ural (kapasite, fiyat, erişim). Yavuz'un faturalama/ödeme kuralları 51_rules_billing.sql içindedir; Anıl'ın müşteri oluşturma yordamı 10_identity.sql içindedir.

-- ==== Anıl Serdar Ünal: müşteri oluşturma ====

-- ==== Ural Şenyılmaz: kapasite ayırma / sonlandırma ====

-- Hata kodları (SQLSTATE 45000, API katmanı MYSQL_ERRNO ile eşler):
--   45101 CAPACITY_FULL         45105 MODEL_INACTIVE         45109 REQUEST_NOT_FOUND
--   45102 KEY_REVOKED           45106 NO_PRICE               45110 LIMIT_BELOW_ACTIVE
--   45103 KEY_NOT_FOUND         45107 IDEMPOTENCY_CONFLICT   45111 PROVIDER_NOT_FOUND
--   45104 MODEL_NOT_FOUND       45108 INVALID_ARGUMENT       45112 IMMUTABLE_RECORD
--   45113 INSUFFICIENT_CREDIT   45114 KEY_OWNER_MISMATCH
-- Yordamlar kendi transaction'ını açar. Açık transaction içinden çağrı SET TRANSACTION adımında 1568 ile reddedilir;
-- çağıranın transaction'ı bozulmaz. Dış AI isteği sp_inference_reserve commit ettikten sonra yapılır.
-- Kilit sırası her zaman customer -> provider -> inference_request -> api_key. Müşteri satırı yalnızca ön ödemeli
-- (bireysel) hesapta kilitlenir; Yavuz'un sp_topup ve sp_invoice_generate yordamları da önce müşteriyi kilitler.

DROP TRIGGER IF EXISTS trg_provider_limit_guard;
DROP TRIGGER IF EXISTS trg_ai_model_provider_fixed;
DROP TRIGGER IF EXISTS trg_model_price_used_fixed;
DROP TRIGGER IF EXISTS trg_api_key_revocation_fixed;
DROP TRIGGER IF EXISTS trg_api_key_owner_insert;
DROP TRIGGER IF EXISTS trg_api_key_owner_update;
DROP TRIGGER IF EXISTS trg_api_key_owner_delete;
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
DROP PROCEDURE IF EXISTS sp_ai_model_add;
DROP PROCEDURE IF EXISTS sp_ai_model_add_context;
DROP PROCEDURE IF EXISTS sp_mcp_connection_delete;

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

-- p_served_by: yanıtı kim verir (provider | local | fallback); p_local_model: yerel model yanıtlıyorsa adı, sağlayıcıda NULL.
-- İkisi de istek açılmadan seçilir (backend.inference.llm.choose) ve kayıtta sonradan değişmez. Ücret seçilen katalog modelinin fiyatıdır.
-- Ön ödemeli (bireysel) hesapta müşteri satırı kilitlenir ve bakiyeden en çok 1 USD ayrılır; bakiye yoksa 45113 (D2).
CREATE PROCEDURE sp_inference_reserve(
  IN  p_key_id BIGINT UNSIGNED,
  IN  p_model_id BIGINT UNSIGNED,
  IN  p_idempotency_key VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin,
  IN  p_served_by VARCHAR(16),
  IN  p_local_model VARCHAR(64),
  OUT p_request_id BIGINT UNSIGNED,
  OUT p_status VARCHAR(16),
  OUT p_replayed BOOLEAN
)
BEGIN
  SET p_request_id = NULL, p_status = NULL, p_replayed = FALSE;
  IF p_key_id IS NULL OR p_model_id IS NULL OR p_idempotency_key IS NULL OR p_idempotency_key = ''
     OR p_served_by IS NULL OR CAST(p_served_by AS BINARY) NOT IN (_binary'provider', _binary'local', _binary'fallback')
     OR ((p_served_by = 'provider') <> (NULLIF(TRIM(p_local_model), '') IS NULL)) THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45108,
      MESSAGE_TEXT = 'INVALID_ARGUMENT: key, model, idempotency key and who serves (local model unless provider) are required';
  END IF;

  SET TRANSACTION ISOLATION LEVEL READ COMMITTED;

  body: BEGIN
    DECLARE v_provider_id, v_project_id, v_price_id, v_existing_model BIGINT UNSIGNED DEFAULT NULL;
    DECLARE v_customer_id, v_customer_locked BIGINT UNSIGNED DEFAULT NULL;
    DECLARE v_customer_type VARCHAR(16) DEFAULT NULL;
    DECLARE v_available, v_reserved DECIMAL(20,8) DEFAULT 0;
    DECLARE v_max_instances, v_running INT UNSIGNED DEFAULT 0;
    DECLARE v_is_active BOOLEAN DEFAULT FALSE;
    DECLARE v_revoked_at, v_now DATETIME(6) DEFAULT NULL;
    DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;
    DECLARE CONTINUE HANDLER FOR NOT FOUND BEGIN END;

    SELECT provider_id, is_active INTO v_provider_id, v_is_active FROM ai_model WHERE model_id = p_model_id;
    IF v_provider_id IS NULL THEN
      SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45104, MESSAGE_TEXT = 'MODEL_NOT_FOUND';
    END IF;

    -- Anahtarın müşterisi ve müşteri türü değişmez (trg_project_customer_fixed), bu yüzden transaction dışında okunur.
    -- Transaction içinde kilitlerden önce kilitsiz okuma yapılmaz: ilk okuma görüntüyü sabitler ve running sayımı
    -- sağlayıcı kilidini bekleyen diğer çağrının commit'ini görmezdi.
    SELECT p.customer_id, c.customer_type INTO v_customer_id, v_customer_type
      FROM api_key k JOIN project p ON p.project_id = k.project_id JOIN customer c ON c.customer_id = p.customer_id
      WHERE k.key_id = p_key_id;

    START TRANSACTION;
    -- Ön ödemeli hesapta müşteri kilidi sağlayıcıdan önce alınır: aynı müşterinin eşzamanlı istekleri ve
    -- yüklemeleri bakiyeyi sırayla görür. Anahtar yoksa kilit alınmaz; KEY_NOT_FOUND aşağıda verilir.
    IF v_customer_type = 'individual' THEN
      SELECT customer_id INTO v_customer_locked FROM customer WHERE customer_id = v_customer_id FOR UPDATE;
    END IF;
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

    -- Bakiye müşteri kilidi altında okunur (fn_customer_available_credit, 51_rules_billing.sql): başarılı yüklemeler
    -- − başarılı isteklerin maliyeti − çalışan isteklerin ayrılmış tutarı. Bu istek için en çok 1 USD ayrılır.
    IF v_customer_type = 'individual' THEN
      SET v_available = COALESCE(fn_customer_available_credit(v_customer_id), 0);
      IF v_available <= 0 THEN
        SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45113, MESSAGE_TEXT = 'INSUFFICIENT_CREDIT';
      END IF;
      SET v_reserved = LEAST(1.00000000, v_available);
    END IF;

    INSERT INTO inference_request
      (idempotency_key, key_id, price_id, status, max_instances_at_request, served_by, local_model, reserved_amount,
       created_at, last_heartbeat_at)
      VALUES (p_idempotency_key, p_key_id, v_price_id, 'running', v_max_instances, p_served_by,
              NULLIF(TRIM(p_local_model), ''), v_reserved, v_now, v_now);
    SET p_request_id = LAST_INSERT_ID(), p_status = 'running';
    COMMIT;
  END;
END$$

-- p_status: success | error | cancelled. Yalnızca success ücretlenir; ücret isteğe yazılmış price_id ile hesaplanır.
-- Ön ödemeli istekte ücret ayrılan tutarla sınırlanır: ayrılandan fazlası bakiyeden kesilemez (D2).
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
    DECLARE v_current_cost, v_reserved DECIMAL(20,8);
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
    SELECT r.status, r.cost, r.reserved_amount, p.input_price, p.output_price, p.cache_hit_price
      INTO v_current_status, v_current_cost, v_reserved, v_input_price, v_output_price, v_cache_price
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
    IF v_reserved > 0 AND p_cost > v_reserved THEN
      SET p_cost = v_reserved;
    END IF;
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

-- MCP bağlantısını siler (U8). Bağlantının geçmişi tutulmaz, başka tablo ona bağlı değildir; uygulama hesabının
-- mcp_connection'da DELETE izni yoktur, silme yalnızca bu yordamla yapılır. Sahiplik denetimi API'dedir.
CREATE PROCEDURE sp_mcp_connection_delete(IN p_mcp_id BIGINT UNSIGNED)
BEGIN
  IF NOT EXISTS (SELECT 1 FROM mcp_connection WHERE mcp_id = p_mcp_id) THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45108, MESSAGE_TEXT = 'INVALID_ARGUMENT: MCP connection not found';
  END IF;
  DELETE FROM mcp_connection WHERE mcp_id = p_mcp_id;
END$$

-- Sağlayıcı paneli (U6): yeni model ve ilk fiyat dönemi tek transaction'da; fiyatsız model katalogda görünmez.
-- Uygulama hesabının ai_model'e doğrudan INSERT izni yoktur (B10); model yalnızca bu yordamla eklenir.
-- Aynı sağlayıcıda aynı ad → 1062; negatif fiyat → 3819; olmayan sağlayıcı → 45111.
CREATE PROCEDURE sp_ai_model_add_context(
  IN  p_context_length INT UNSIGNED,
  IN  p_provider_id BIGINT UNSIGNED,
  IN  p_name VARCHAR(120),
  IN  p_input_price DECIMAL(18,8),
  IN  p_output_price DECIMAL(18,8),
  IN  p_cache_hit_price DECIMAL(18,8),
  OUT p_model_id BIGINT UNSIGNED,
  OUT p_price_id BIGINT UNSIGNED
)
BEGIN
  SET p_model_id = NULL, p_price_id = NULL;
  IF p_provider_id IS NULL OR p_name IS NULL OR TRIM(p_name) = ''
     OR p_input_price IS NULL OR p_output_price IS NULL OR p_cache_hit_price IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45108, MESSAGE_TEXT = 'INVALID_ARGUMENT: provider, name and three prices are required';
  END IF;
  SET TRANSACTION ISOLATION LEVEL READ COMMITTED;
  BEGIN
    DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;
    START TRANSACTION;
    IF NOT EXISTS (SELECT 1 FROM provider WHERE provider_id = p_provider_id FOR SHARE) THEN
      SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45111, MESSAGE_TEXT = 'PROVIDER_NOT_FOUND';
    END IF;
    INSERT INTO ai_model (provider_id, name, context_length) VALUES (p_provider_id, TRIM(p_name), p_context_length);
    SET p_model_id = LAST_INSERT_ID();
    INSERT INTO model_price (model_id, input_price, output_price, cache_hit_price, valid_from)
      VALUES (p_model_id, p_input_price, p_output_price, p_cache_hit_price, UTC_TIMESTAMP(6));
    SET p_price_id = LAST_INSERT_ID();
    COMMIT;
  END;
END$$

-- Tetikleyiciler: yordamları atlayan doğrudan yazmalara karşı son savunma.
CREATE PROCEDURE sp_ai_model_add(IN pid BIGINT UNSIGNED, IN model_name VARCHAR(120),
  IN input_price DECIMAL(18,8), IN output_price DECIMAL(18,8), IN cache_price DECIMAL(18,8),
  OUT model_id BIGINT UNSIGNED, OUT price_id BIGINT UNSIGNED)
BEGIN
  CALL sp_ai_model_add_context(8192, pid, model_name, input_price, output_price, cache_price, model_id, price_id);
END$$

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
  IF NEW.project_id <> OLD.project_id AND EXISTS (
       SELECT 1 FROM api_key_owner WHERE key_id = OLD.key_id) THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45112, MESSAGE_TEXT = 'IMMUTABLE_RECORD: owned key project cannot change';
  END IF;
END$$

-- Bir kurum üyesi yalnızca kendi kurumunun projesine ait bir anahtara atanabilir.
CREATE TRIGGER trg_api_key_owner_insert BEFORE INSERT ON api_key_owner FOR EACH ROW
BEGIN
  IF NOT EXISTS (
       SELECT 1 FROM api_key k JOIN project p USING (project_id)
       JOIN org_user u ON u.organization_id = p.customer_id
       WHERE k.key_id = NEW.key_id AND u.user_id = NEW.owner_user_id) THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45114, MESSAGE_TEXT = 'KEY_OWNER_MISMATCH: owner is not a member of the project organization';
  END IF;
END$$

CREATE TRIGGER trg_api_key_owner_update BEFORE UPDATE ON api_key_owner FOR EACH ROW
BEGIN
  IF NEW.key_id <> OLD.key_id OR NEW.owner_user_id <> OLD.owner_user_id THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45112, MESSAGE_TEXT = 'IMMUTABLE_RECORD: key owner cannot change';
  END IF;
END$$

CREATE TRIGGER trg_api_key_owner_delete BEFORE DELETE ON api_key_owner FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45112, MESSAGE_TEXT = 'IMMUTABLE_RECORD: key owner cannot be removed';
END$$

-- Bitmiş istekte yalnızca invoice_id değişebilir; anahtar, fiyat, kapasite anlık görüntüsü, yanıtlayan sunucu ve
-- ayrılan tutar hiç değişmez (ayrım istek bitince kendiliğinden düşer: bakiye yalnızca running istekleri sayar).
CREATE TRIGGER trg_inference_request_guard BEFORE UPDATE ON inference_request FOR EACH ROW
BEGIN
  IF NEW.key_id <> OLD.key_id OR NEW.price_id <> OLD.price_id OR NEW.idempotency_key <> OLD.idempotency_key
     OR NEW.max_instances_at_request <> OLD.max_instances_at_request
     OR NEW.reserved_amount <> OLD.reserved_amount OR NEW.served_by <> OLD.served_by
     OR NOT (NEW.local_model <=> OLD.local_model) OR NEW.created_at <> OLD.created_at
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
