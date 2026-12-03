-- 51_rules_billing.sql — sahibi: Yavuz Selim Oktar
-- Abonelik, indirim, fatura ve ödeme kuralları: yordamlar, fonksiyonlar, tetikleyiciler.
-- 50_business_rules.sql'den (Ural) sonra çalışır (trg_inference_request_invoice_link inference_request'e bağlanır).

-- ==== Yavuz Selim Oktar: faturalama / ödeme ====

-- Hata kodları (SQLSTATE 45000, API katmanı MYSQL_ERRNO ile eşler):
--   45301 INVALID_ARGUMENT          45306 DISCOUNT_LIMIT            45311 PAYMENT_REFERENCE_CONFLICT
--   45302 CUSTOMER_NOT_FOUND        45307 PERIOD_NOT_CLOSED         45312 IMMUTABLE_RECORD
--   45303 SUBSCRIPTION_NOT_ACTIVE   45308 INVOICE_NOT_FOUND         45313 INVOICE_MISMATCH
--   45304 DISCOUNT_NOT_FOUND        45309 REQUESTS_STILL_RUNNING    45314 ALREADY_INVOICED
--   45305 DISCOUNT_EXPIRED          45310 OVERPAYMENT               45315 NOT_PREPAID
-- Yordamlar Ural'ınkiler gibi kendi READ COMMITTED transaction'ını açar; açık transaction içinden çağrı 1568 ile reddedilir.
-- Kilit sırası her zaman customer -> subscription -> invoice -> inference_request -> payment.
-- Dönemler Europe/Istanbul takvim ayıdır. Türkiye 2016'dan beri sabit UTC+03:00 kullandığından dönüşüm
-- saat dilimi tablosu gerektirmeyen sabit ofsetle yapılır (CONVERT_TZ '+03:00').
--
-- Ödeme modeli müşteri türünden gelir (Sprint 2):
--   organization -> sonradan ödemeli: kapanan her ay için kullanım faturası (sp_invoice_generate), sonra ödeme.
--   individual   -> ön ödemeli: önce yükleme (sp_topup), istekler bakiyeden düşer; kullanım faturası kesilmez.
-- Bakiye saklanmaz, değişmeyen kayıtlardan hesaplanır (fn_customer_available_credit):
--   başarılı yüklemeler − faturaya bağlanmamış başarılı isteklerin maliyeti − çalışan isteklerin ayrılmış tutarı.
-- Faturaya bağlı istekler (beta öncesi sonradan ödemeli geçmiş) bakiyeden düşmez.

DROP TRIGGER IF EXISTS trg_subscription_guard;
DROP TRIGGER IF EXISTS trg_subscription_no_delete;
DROP TRIGGER IF EXISTS trg_discount_guard;
DROP TRIGGER IF EXISTS trg_discount_no_delete;
DROP TRIGGER IF EXISTS trg_subscription_discount_cap;
DROP TRIGGER IF EXISTS trg_invoice_no_update;
DROP TRIGGER IF EXISTS trg_invoice_no_delete;
DROP TRIGGER IF EXISTS trg_payment_overpayment_guard;
DROP TRIGGER IF EXISTS trg_payment_no_update;
DROP TRIGGER IF EXISTS trg_payment_no_delete;
DROP TRIGGER IF EXISTS trg_inference_request_invoice_link;
DROP FUNCTION IF EXISTS fn_billing_period_start;
DROP FUNCTION IF EXISTS fn_billing_period_end;
DROP FUNCTION IF EXISTS fn_customer_available_credit;
DROP FUNCTION IF EXISTS fn_invoice_status;
DROP PROCEDURE IF EXISTS sp_subscription_change;
DROP PROCEDURE IF EXISTS sp_discount_create;
DROP PROCEDURE IF EXISTS sp_subscription_discount_add;
DROP PROCEDURE IF EXISTS sp_subscription_discount_remove;
DROP PROCEDURE IF EXISTS sp_invoice_generate;
DROP PROCEDURE IF EXISTS sp_payment_record;
DROP PROCEDURE IF EXISTS sp_topup;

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
-- p_outcome: created | existing (aynı müşteri+dönem için tekrar çağrı aynı faturayı döndürür) | empty (istek yok, fatura kesilmez)
--            | prepaid (bireysel müşteri ön ödemelidir; kullanım faturası kesilmez, istekler bağlanmaz).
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
    DECLARE v_type VARCHAR(16) DEFAULT NULL;
    DECLARE v_count BIGINT UNSIGNED DEFAULT 0;
    DECLARE v_subtotal DECIMAL(20,8) DEFAULT 0;
    DECLARE v_rate DECIMAL(5,2) DEFAULT 0;
    DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;
    DECLARE CONTINUE HANDLER FOR NOT FOUND BEGIN END;

    START TRANSACTION;
    -- Müşteri satırı kilidi aynı müşteri için eşzamanlı faturalamayı sıraya sokar.
    SELECT customer_id, customer_type INTO v_locked, v_type FROM customer WHERE customer_id = p_customer_id FOR UPDATE;
    IF v_locked IS NULL THEN
      SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45302, MESSAGE_TEXT = 'CUSTOMER_NOT_FOUND';
    END IF;
    IF v_type = 'individual' THEN
      SET p_outcome = 'prepaid';
      COMMIT;
      LEAVE body;
    END IF;

    SELECT invoice_id INTO p_invoice_id FROM invoice
      WHERE customer_id = p_customer_id AND kind = 'usage' AND period = p_period AND currency = 'USD';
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
    -- discount_amount ve total üretilmiş sütunlardır (30_billing.sql); yalnızca anlık görüntü değerleri yazılır.
    INSERT INTO invoice (customer_id, period, subtotal, discount_rate)
      VALUES (p_customer_id, p_period, v_subtotal, v_rate);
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

-- Faturanın durumu ödemelerden türetilir (saklanmaz): başarılı ödemeler toplamı >= toplam → paid, > 0 → partial, yoksa open.
-- v_invoice_balance (60_views_usage.sql) aynı kuralı bütün faturalar için gösterir.
CREATE FUNCTION fn_invoice_status(p_total DECIMAL(20,8), p_paid DECIMAL(20,8))
RETURNS VARCHAR(16) DETERMINISTIC NO SQL
BEGIN
  RETURN IF(COALESCE(p_paid, 0) >= p_total, 'paid', IF(COALESCE(p_paid, 0) > 0, 'partial', 'open'));
END$$

-- Ödeme kaydı. method nasıl ödendiğini (saved | transfer), p_simulate_failure sonucunu belirler: gerçek ödeme
-- alınmadığı için başarısız ödeme bir simülasyondur ('failed' kaydı yazılır, fatura açık kalır).
-- Aynı reference ile tekrar çağrı yeni kayıt açmaz, ilk kaydı döndürür (p_replayed = TRUE);
-- aynı reference farklı fatura/tutar/yöntem/sonuçla gelirse 45311. Başarılı ödemeler fatura tutarını aşamaz.
-- Fatura satırı kilitlenir; aynı faturaya eşzamanlı iki ödeme birlikte fazla ödeme oluşturamaz.
CREATE PROCEDURE sp_payment_record(
  IN  p_invoice_id BIGINT UNSIGNED,
  IN  p_amount DECIMAL(20,8),
  IN  p_method VARCHAR(16),
  IN  p_simulate_failure BOOLEAN,
  IN  p_reference VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin,
  OUT p_payment_id BIGINT UNSIGNED,
  OUT p_payment_status VARCHAR(16),
  OUT p_invoice_status VARCHAR(16),
  OUT p_replayed BOOLEAN
)
BEGIN
  SET p_payment_id = NULL, p_payment_status = NULL, p_invoice_status = NULL, p_replayed = FALSE;
  IF p_invoice_id IS NULL OR p_amount IS NULL OR p_amount <= 0 OR p_reference IS NULL OR p_reference = ''
     OR p_method IS NULL OR CAST(p_method AS BINARY) NOT IN (_binary'saved', _binary'transfer') THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45301,
      MESSAGE_TEXT = 'INVALID_ARGUMENT: invoice, positive amount, reference and method (saved|transfer) are required';
  END IF;

  SET TRANSACTION ISOLATION LEVEL READ COMMITTED;

  body: BEGIN
    DECLARE v_total, v_paid, v_existing_amount DECIMAL(20,8) DEFAULT NULL;
    DECLARE v_existing_method VARCHAR(16) DEFAULT NULL;
    DECLARE v_existing_invoice BIGINT UNSIGNED DEFAULT NULL;
    DECLARE v_requested VARCHAR(16) DEFAULT IF(COALESCE(p_simulate_failure, FALSE), 'failed', 'success');
    DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;
    DECLARE CONTINUE HANDLER FOR NOT FOUND BEGIN END;

    START TRANSACTION;
    SELECT total INTO v_total FROM invoice WHERE invoice_id = p_invoice_id FOR UPDATE;
    IF v_total IS NULL THEN
      SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45308, MESSAGE_TEXT = 'INVOICE_NOT_FOUND';
    END IF;
    SELECT COALESCE(SUM(amount), 0) INTO v_paid FROM payment WHERE invoice_id = p_invoice_id AND status = 'success';

    SELECT payment_id, invoice_id, amount, method, status
      INTO p_payment_id, v_existing_invoice, v_existing_amount, v_existing_method, p_payment_status
      FROM payment WHERE reference = p_reference;
    IF p_payment_id IS NOT NULL THEN
      IF v_existing_invoice <> p_invoice_id OR v_existing_amount <> p_amount
         OR CAST(v_existing_method AS BINARY) <> CAST(p_method AS BINARY) OR p_payment_status <> v_requested THEN
        SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45311, MESSAGE_TEXT = 'PAYMENT_REFERENCE_CONFLICT';
      END IF;
      SET p_replayed = TRUE, p_invoice_status = fn_invoice_status(v_total, v_paid);
      COMMIT;
      LEAVE body;
    END IF;

    IF v_paid >= v_total THEN
      SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45310, MESSAGE_TEXT = 'OVERPAYMENT: invoice is already paid';
    END IF;
    SET p_payment_status = v_requested;
    IF p_payment_status = 'success' AND v_paid + p_amount > v_total THEN
      SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45310, MESSAGE_TEXT = 'OVERPAYMENT';
    END IF;

    INSERT INTO payment (invoice_id, amount, method, reference, status)
      VALUES (p_invoice_id, p_amount, p_method, p_reference, p_payment_status);
    SET p_payment_id = LAST_INSERT_ID();
    IF p_payment_status = 'success' THEN
      SET v_paid = v_paid + p_amount;
    END IF;
    SET p_invoice_status = fn_invoice_status(v_total, v_paid);
    COMMIT;
  END;
END$$

-- Ön ödemeli (bireysel) müşterinin şu an harcayabileceği tutar; kurumsal ya da olmayan müşteri için NULL.
-- Yalnızca okur. Tutarlı sonuç için çağıran müşteri satırını kilitler (sp_topup, Ural'ın sp_inference_reserve'i).
-- Çalışan isteklerin ayrılmış tutarı inference_request.reserved_amount sütunundan gelir (Sprint 2, U2). Sütun henüz
-- yoksa ayrılmış tutar 0 sayılır: MySQL yordamdaki deyimin sütunlarını deyim ilk çalıştığında çözer, CREATE anında değil.
CREATE FUNCTION fn_customer_available_credit(p_customer_id BIGINT UNSIGNED)
RETURNS DECIMAL(20,8) NOT DETERMINISTIC READS SQL DATA
BEGIN
  DECLARE v_topups, v_charged, v_held DECIMAL(20,8) DEFAULT 0;
  IF NOT EXISTS (SELECT 1 FROM customer WHERE customer_id = p_customer_id AND customer_type = 'individual') THEN
    RETURN NULL;
  END IF;
  SET v_topups = (SELECT COALESCE(SUM(pay.amount), 0) FROM payment pay JOIN invoice i ON i.invoice_id = pay.invoice_id
                  WHERE i.customer_id = p_customer_id AND i.kind = 'topup' AND pay.status = 'success');
  SET v_charged = (SELECT COALESCE(SUM(r.cost), 0) FROM inference_request r
                   JOIN api_key k ON k.key_id = r.key_id JOIN project p ON p.project_id = k.project_id
                   WHERE p.customer_id = p_customer_id AND r.status = 'success' AND r.invoice_id IS NULL);
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE()
             AND table_name = 'inference_request' AND column_name = 'reserved_amount') THEN
    SET v_held = (SELECT COALESCE(SUM(r.reserved_amount), 0) FROM inference_request r
                  JOIN api_key k ON k.key_id = r.key_id JOIN project p ON p.project_id = k.project_id
                  WHERE p.customer_id = p_customer_id AND r.status = 'running');
  END IF;
  RETURN v_topups - v_charged - v_held;
END$$

-- Ön ödemeli bakiye yükleme: topup faturası ve ödemesi tek transaction'da yazılır. Gerçek para alınmaz (simülasyon).
-- Tutar 0.01–1000 USD, en çok 2 ondalık. method: saved | transfer; p_simulate_failure başarısız ödeme simülasyonudur.
-- Aynı reference ile tekrar çağrı yeni kayıt açmaz, ilk yüklemeyi döndürür (p_replayed = TRUE);
-- aynı reference başka müşteri/tutar/yöntem/sonuçla gelirse 45311.
-- Başarısız ödeme faturayı açık bırakır; bakiye artmaz. Aynı faturaya sp_payment_record ile yeniden ödenebilir.
-- Müşteri satırı kilitlenir: aynı müşterinin eşzamanlı yüklemeleri ve istek ayırmaları sıraya girer.
CREATE PROCEDURE sp_topup(
  IN  p_customer_id BIGINT UNSIGNED,
  IN  p_amount DECIMAL(20,8),
  IN  p_method VARCHAR(16),
  IN  p_simulate_failure BOOLEAN,
  IN  p_reference VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin,
  OUT p_invoice_id BIGINT UNSIGNED,
  OUT p_payment_status VARCHAR(16),
  OUT p_replayed BOOLEAN
)
BEGIN
  SET p_invoice_id = NULL, p_payment_status = NULL, p_replayed = FALSE;
  IF p_customer_id IS NULL OR p_amount IS NULL OR p_amount < 0.01 OR p_amount > 1000 OR p_amount <> ROUND(p_amount, 2)
     OR p_reference IS NULL OR p_reference = ''
     OR p_method IS NULL OR CAST(p_method AS BINARY) NOT IN (_binary'saved', _binary'transfer') THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45301,
      MESSAGE_TEXT = 'INVALID_ARGUMENT: customer, amount 0.01-1000 (2 decimals), reference, method saved|transfer';
  END IF;

  SET TRANSACTION ISOLATION LEVEL READ COMMITTED;

  body: BEGIN
    DECLARE v_locked, v_existing_customer BIGINT UNSIGNED DEFAULT NULL;
    DECLARE v_type, v_existing_kind, v_existing_method VARCHAR(16) DEFAULT NULL;
    DECLARE v_requested VARCHAR(16) DEFAULT IF(COALESCE(p_simulate_failure, FALSE), 'failed', 'success');
    DECLARE v_existing_amount DECIMAL(20,8) DEFAULT NULL;
    DECLARE v_now DATETIME(6) DEFAULT NULL;
    DECLARE v_period CHAR(7) DEFAULT NULL;
    DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;
    DECLARE CONTINUE HANDLER FOR NOT FOUND BEGIN END;

    START TRANSACTION;
    SELECT customer_id, customer_type INTO v_locked, v_type FROM customer WHERE customer_id = p_customer_id FOR UPDATE;
    IF v_locked IS NULL THEN
      SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45302, MESSAGE_TEXT = 'CUSTOMER_NOT_FOUND';
    END IF;
    IF v_type <> 'individual' THEN
      SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45315, MESSAGE_TEXT = 'NOT_PREPAID: organizations are invoiced monthly';
    END IF;

    SELECT pay.invoice_id, pay.status, pay.amount, pay.method, i.customer_id, i.kind
      INTO p_invoice_id, p_payment_status, v_existing_amount, v_existing_method, v_existing_customer, v_existing_kind
      FROM payment pay JOIN invoice i ON i.invoice_id = pay.invoice_id WHERE pay.reference = p_reference;
    IF p_invoice_id IS NOT NULL THEN
      IF v_existing_customer <> p_customer_id OR v_existing_kind <> 'topup' OR v_existing_amount <> p_amount
         OR CAST(v_existing_method AS BINARY) <> CAST(p_method AS BINARY) OR p_payment_status <> v_requested THEN
        SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45311, MESSAGE_TEXT = 'PAYMENT_REFERENCE_CONFLICT';
      END IF;
      SET p_replayed = TRUE;
      COMMIT;
      LEAVE body;
    END IF;

    SET v_now = UTC_TIMESTAMP(6);
    SET v_period = DATE_FORMAT(CONVERT_TZ(v_now, '+00:00', '+03:00'), '%Y-%m');
    INSERT INTO invoice (customer_id, kind, period, subtotal, issued_at)
      VALUES (p_customer_id, 'topup', v_period, p_amount, v_now);
    SET p_invoice_id = LAST_INSERT_ID();
    SET p_payment_status = v_requested;
    INSERT INTO payment (invoice_id, amount, method, reference, status, paid_at)
      VALUES (p_invoice_id, p_amount, p_method, p_reference, p_payment_status, v_now);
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

-- Kesilmiş fatura hiç değişmez: durumu saklanmadığı (ödemelerden türetildiği) için güncellenecek bir alanı da yoktur.
CREATE TRIGGER trg_invoice_no_update BEFORE UPDATE ON invoice FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45312, MESSAGE_TEXT = 'IMMUTABLE_RECORD: issued invoice cannot change';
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
  DECLARE v_kind VARCHAR(16) DEFAULT NULL;
  DECLARE v_period CHAR(7) DEFAULT NULL;
  IF NOT (NEW.invoice_id <=> OLD.invoice_id) THEN
    IF OLD.invoice_id IS NOT NULL THEN
      SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45314, MESSAGE_TEXT = 'ALREADY_INVOICED';
    END IF;
    IF NEW.status = 'success' THEN
      SELECT customer_id, period, kind INTO v_invoice_customer, v_period, v_kind
        FROM invoice WHERE invoice_id = NEW.invoice_id;
      IF v_period IS NOT NULL THEN
        SET v_start = fn_billing_period_start(v_period), v_end = fn_billing_period_end(v_period);
      END IF;
      IF v_kind = 'topup' THEN
        SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45313, MESSAGE_TEXT = 'INVOICE_MISMATCH: requests are not linked to top-ups';
      END IF;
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
