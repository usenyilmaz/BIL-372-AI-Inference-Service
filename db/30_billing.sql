-- 30_billing.sql — sahibi: Yavuz Selim Oktar
-- Tablolar (5): subscription, discount, subscription_discount, invoice, payment.
-- Sıra: subscription, discount → subscription_discount → invoice → payment.
-- Bağımlılık: 10_identity.sql (customer). 40_inference.sql bu dosyadaki invoice tablosuna FK verir.
-- Arayüz karşılığı: src/billing.js.
-- Tablolar arası kurallar (tek etkin abonelik değişimi, %100 indirim sınırı, faturalama, ödeme)
-- 51_rules_billing.sql içindedir.
-- Tutarlar USD, DECIMAL(20,8); oranlar yüzde, DECIMAL(5,2). Zamanlar UTC, DATETIME(6).

-- Bir müşterinin aynı anda en fazla bir etkin (ended_at IS NULL) aboneliği vardır.
-- MySQL'de kısmi UNIQUE indeks yoktur: active_customer_id yalnızca etkin satırda dolu olur,
-- UNIQUE NULL değerleri tekrar saymaz; böylece kural doğrudan INSERT'te de korunur.
CREATE TABLE subscription (
  subscription_id    BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  customer_id        BIGINT UNSIGNED NOT NULL,
  plan               VARCHAR(32) NOT NULL,
  started_at         DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  ended_at           DATETIME(6) NULL,
  active_customer_id BIGINT UNSIGNED AS (IF(ended_at IS NULL, customer_id, NULL)) STORED,
  CONSTRAINT pk_subscription PRIMARY KEY (subscription_id),
  CONSTRAINT uq_subscription_one_active UNIQUE (active_customer_id),
  CONSTRAINT fk_subscription_customer FOREIGN KEY (customer_id)
    REFERENCES customer (customer_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT chk_subscription_plan CHECK (CAST(plan AS BINARY) IN (_binary'Developer', _binary'Team', _binary'Enterprise')),
  CONSTRAINT chk_subscription_dates CHECK (ended_at IS NULL OR ended_at >= started_at),
  INDEX ix_subscription_customer_started (customer_id, started_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- valid_to hariçtir (yarı açık aralık) ve isteğe bağlıdır.
CREATE TABLE discount (
  discount_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name        VARCHAR(120) NOT NULL,
  rate        DECIMAL(5,2) NOT NULL,
  valid_from  DATETIME(6) NOT NULL,
  valid_to    DATETIME(6) NULL,
  CONSTRAINT pk_discount PRIMARY KEY (discount_id),
  CONSTRAINT uq_discount_name UNIQUE (name),
  CONSTRAINT chk_discount_rate CHECK (rate > 0 AND rate <= 100),
  CONSTRAINT chk_discount_name CHECK (CHAR_LENGTH(TRIM(name)) > 0 AND name = TRIM(name)),
  CONSTRAINT chk_discount_dates CHECK (valid_to IS NULL OR valid_to > valid_from)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Etkin + başlamamış indirimlerin toplamı %100'ü geçemez: sp_subscription_discount_add ve
-- trg_subscription_discount_cap (51_rules_billing.sql).
CREATE TABLE subscription_discount (
  subscription_id BIGINT UNSIGNED NOT NULL,
  discount_id     BIGINT UNSIGNED NOT NULL,
  CONSTRAINT pk_subscription_discount PRIMARY KEY (subscription_id, discount_id),
  CONSTRAINT fk_subscription_discount_subscription FOREIGN KEY (subscription_id)
    REFERENCES subscription (subscription_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_subscription_discount_discount FOREIGN KEY (discount_id)
    REFERENCES discount (discount_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  INDEX ix_subscription_discount_discount (discount_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- kind = 'usage': kurumsal (sonradan ödemeli) müşterinin aylık kullanım faturası; müşteri + dönem başına bir tane.
-- kind = 'topup': bireysel (ön ödemeli) müşterinin bakiye yüklemesi; indirim yok, ayda istenen sayıda olabilir.
--   Başarılı ödemesi bakiyeye eklenir (fn_customer_available_credit, 51_rules_billing.sql).
-- period: Europe/Istanbul takvim ayı ('2026-10'). Ayın UTC sınırları period'dan hesaplanır
--   (fn_billing_period_start / fn_billing_period_end); saklanmaz, çünkü period → sınırlar bir fonksiyonel bağımlılıktır
--   ve iki sütun period'un geçişli kopyası olurdu (3NF).
-- subtotal ve discount_rate kesim anındaki anlık görüntüdür: indirim ya da istek sonradan değişse de fatura değişmez.
-- discount_amount ve total aynı satırın bu iki değerinden hesaplanan üretilmiş (GENERATED) sütunlardır: elle
--   yazılamaz, bu yüzden subtotal ve oranla çelişemez. Yuvarlama yalnızca indirim tutarında, 8 ondalığa yapılır.
-- Durum (open / partial / paid) saklanmaz: ödemelerden türetilir, v_invoice_balance (60_views_usage.sql) gösterir.
-- Kesilmiş fatura hiç değişmez ve silinmez (trg_invoice_no_update, trg_invoice_no_delete).
-- inference_request.invoice_id bu tablonun invoice_id alanına FK verir (40_inference.sql).
CREATE TABLE invoice (
  invoice_id      BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  customer_id     BIGINT UNSIGNED NOT NULL,
  kind            VARCHAR(16) NOT NULL DEFAULT 'usage',
  period          CHAR(7) NOT NULL,
  subtotal        DECIMAL(20,8) NOT NULL,
  discount_rate   DECIMAL(5,2) NOT NULL DEFAULT 0,
  discount_amount DECIMAL(20,8) AS (ROUND(subtotal * discount_rate * 0.01, 8)) STORED,
  total           DECIMAL(20,8) AS (subtotal - discount_amount) STORED,
  currency        CHAR(3) NOT NULL DEFAULT 'USD',
  issued_at       DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  -- MySQL'de kısmi UNIQUE yok: usage_period yalnızca kullanım faturasında dolu, UNIQUE NULL'ları tekrar saymaz.
  usage_period    CHAR(7) AS (IF(kind = 'usage', period, NULL)) STORED,
  CONSTRAINT pk_invoice PRIMARY KEY (invoice_id),
  CONSTRAINT uq_invoice_customer_usage_period UNIQUE (customer_id, usage_period, currency),
  CONSTRAINT fk_invoice_customer FOREIGN KEY (customer_id)
    REFERENCES customer (customer_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT chk_invoice_kind CHECK (CAST(kind AS BINARY) IN (_binary'usage', _binary'topup')),
  CONSTRAINT chk_invoice_topup_shape CHECK (kind = 'usage' OR (subtotal > 0 AND discount_rate = 0)),
  CONSTRAINT chk_invoice_period_format CHECK (REGEXP_LIKE(period, '^[0-9]{4}-(0[1-9]|1[0-2])$')),
  CONSTRAINT chk_invoice_subtotal CHECK (subtotal >= 0),
  CONSTRAINT chk_invoice_discount_rate CHECK (discount_rate >= 0 AND discount_rate <= 100),
  CONSTRAINT chk_invoice_currency CHECK (CAST(currency AS BINARY) = _binary'USD')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- reference ödeme bildiriminin idempotency anahtarıdır: aynı bildirim ikinci tahsilat kaydı oluşturmaz.
-- Müşteri/sağlayıcı üretimi olduğundan ikili karşılaştırılır ('abc' ve 'ABC' ayrı referanstır).
-- method nasıl ödendiğini (kayıtlı kart, havale), status sonucunu (başarılı, başarısız) söyler; ikisi bağımsızdır.
--   (Önceden 'fail' bir yöntemdi ve sonuç yöntemden türüyordu: method → status geçişli bağımlılığı, 3NF.)
--   Başarısız ödeme gerçek para alınmadığı için simülasyondur (sp_payment_record / sp_topup, p_simulate_failure).
-- Finansal kayıt silinmez veya değiştirilmez (trg_payment_* tetikleyicileri).
CREATE TABLE payment (
  payment_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  invoice_id BIGINT UNSIGNED NOT NULL,
  amount     DECIMAL(20,8) NOT NULL,
  method     VARCHAR(16) NOT NULL,
  reference  VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  status     VARCHAR(16) NOT NULL,
  paid_at    DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  CONSTRAINT pk_payment PRIMARY KEY (payment_id),
  CONSTRAINT uq_payment_reference UNIQUE (reference),
  CONSTRAINT fk_payment_invoice FOREIGN KEY (invoice_id)
    REFERENCES invoice (invoice_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT chk_payment_amount CHECK (amount > 0),
  CONSTRAINT chk_payment_reference CHECK (CHAR_LENGTH(reference) > 0),
  CONSTRAINT chk_payment_method CHECK (CAST(method AS BINARY) IN (_binary'saved', _binary'transfer')),
  CONSTRAINT chk_payment_status CHECK (CAST(status AS BINARY) IN (_binary'success', _binary'failed')),
  INDEX ix_payment_invoice_status (invoice_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
