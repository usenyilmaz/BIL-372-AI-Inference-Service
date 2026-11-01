-- 40_inference.sql — sahibi: Ural Şenyılmaz
-- Tablo (1): inference_request. Kapasite ayırma/sonlandırma yordamları 50_business_rules.sql içindeki Ural bölümündedir.
-- Bağımlılık: 20_models_access.sql (api_key, model_price) ve 30_billing.sql (invoice).
-- Arayüz karşılığı: src/inference.js, src/data/inference.js.

-- Sağlayıcı burada tekrar tutulmaz: price_id -> model_price -> ai_model -> provider ile bulunur.
-- idempotency_key müşterinin ürettiği değerdir; bu yüzden anahtar başına benzersizdir ve ikili karşılaştırılır
-- (ai_ci düzeni 'abc' ile 'ABC' isteklerini aynı sayıp yanlış kayda döndürürdü).
CREATE TABLE inference_request (
  request_id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  idempotency_key          VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  key_id                   BIGINT UNSIGNED NOT NULL,
  price_id                 BIGINT UNSIGNED NOT NULL,
  invoice_id               BIGINT UNSIGNED NULL,
  status                   VARCHAR(16) NOT NULL DEFAULT 'running',
  error_code               VARCHAR(32) NULL,
  input_tokens             BIGINT UNSIGNED NOT NULL DEFAULT 0,
  output_tokens            BIGINT UNSIGNED NOT NULL DEFAULT 0,
  cache_hit_tokens         BIGINT UNSIGNED NOT NULL DEFAULT 0,
  cost                     DECIMAL(20,8) NOT NULL DEFAULT 0,
  max_instances_at_request INT UNSIGNED NOT NULL,
  created_at               DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  started_at               DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  last_heartbeat_at        DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  finished_at              DATETIME(6) NULL,
  CONSTRAINT pk_inference_request PRIMARY KEY (request_id),
  CONSTRAINT uq_inference_key_idempotency UNIQUE (key_id, idempotency_key),
  CONSTRAINT fk_inference_key FOREIGN KEY (key_id)
    REFERENCES api_key (key_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_inference_price FOREIGN KEY (price_id)
    REFERENCES model_price (price_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_inference_invoice FOREIGN KEY (invoice_id)
    REFERENCES invoice (invoice_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT chk_inference_status CHECK (status IN ('running', 'success', 'error', 'cancelled')),
  CONSTRAINT chk_inference_cache_le_input CHECK (cache_hit_tokens <= input_tokens),
  CONSTRAINT chk_inference_cost_non_negative CHECK (cost >= 0),
  -- Demo politikası: yalnızca başarılı istek ücretlenir ve yalnızca o faturaya bağlanır.
  CONSTRAINT chk_inference_cost_only_success CHECK (status = 'success' OR cost = 0),
  CONSTRAINT chk_inference_invoice_only_success CHECK (invoice_id IS NULL OR status = 'success'),
  CONSTRAINT chk_inference_finished_matches_status CHECK ((status = 'running') = (finished_at IS NULL)),
  CONSTRAINT chk_inference_finished_after_started CHECK (finished_at IS NULL OR finished_at >= started_at),
  CONSTRAINT chk_inference_max_instances CHECK (max_instances_at_request > 0),
  INDEX ix_inference_status_price (status, price_id),
  INDEX ix_inference_status_heartbeat (status, last_heartbeat_at),
  INDEX ix_inference_status_created (status, created_at),
  INDEX ix_inference_price (price_id),
  INDEX ix_inference_invoice (invoice_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
