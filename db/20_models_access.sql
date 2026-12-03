-- 20_models_access.sql — sahibi: Ural Şenyılmaz
-- Tablolar (5): provider, ai_model, model_price, api_key, mcp_connection.
-- Bağımlılık: 10_identity.sql (account, project, org_user).
-- Arayüz karşılığı: src/models.js, src/access.js.
-- Tablolar arası kurallar (kapasite, fiyat değişmezliği, iptal) 50_business_rules.sql içindedir.

-- Sağlayıcının giriş bilgileri hesabındadır (account, 10_identity.sql). Kendi model sunucusu provider_endpoint'te
-- (24), başvurusu provider_application'da (25) tutulur: çoğu sağlayıcıda boş kalacak sütunlar ayrı 1:1 tablolardadır.
CREATE TABLE provider (
  provider_id   BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  account_id    BIGINT UNSIGNED NOT NULL,
  account_type  VARCHAR(16) NOT NULL DEFAULT 'provider',
  name          VARCHAR(120) NOT NULL,
  max_instances INT UNSIGNED NOT NULL,
  CONSTRAINT pk_provider PRIMARY KEY (provider_id),
  CONSTRAINT uq_provider_name UNIQUE (name),
  CONSTRAINT uq_provider_account UNIQUE (account_id),
  CONSTRAINT fk_provider_account FOREIGN KEY (account_id, account_type)
    REFERENCES account (account_id, account_type) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT chk_provider_account_type CHECK (CAST(account_type AS BINARY) = _binary'provider'),
  CONSTRAINT chk_provider_max_instances CHECK (max_instances > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ai_model (
  model_id    BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  provider_id BIGINT UNSIGNED NOT NULL,
  name        VARCHAR(120) NOT NULL,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  -- Modelin bağlam penceresi (token): giriş ve çıkış birlikte bu sınırı aşamaz (#52). Yerel model yanıtlıyorsa etkin
  -- sınır, yerel sunucunun bağlamıyla (llama-server n_ctx) bu değerden küçük olanıdır; arayüz ikisini birlikte gösterir.
  context_length INT UNSIGNED NOT NULL DEFAULT 8192,
  CONSTRAINT pk_ai_model PRIMARY KEY (model_id),
  CONSTRAINT chk_ai_model_context_length CHECK (context_length >= 512),
  CONSTRAINT uq_ai_model_provider_name UNIQUE (provider_id, name),
  CONSTRAINT fk_ai_model_provider FOREIGN KEY (provider_id)
    REFERENCES provider (provider_id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Fiyatlar USD / 1 milyon token. Bir dönem, aynı modelin bir sonraki valid_from anına kadar geçerlidir.
CREATE TABLE model_price (
  price_id        BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  model_id        BIGINT UNSIGNED NOT NULL,
  input_price     DECIMAL(18,8) NOT NULL,
  output_price    DECIMAL(18,8) NOT NULL,
  cache_hit_price DECIMAL(18,8) NOT NULL,
  valid_from      DATETIME(6) NOT NULL,
  CONSTRAINT pk_model_price PRIMARY KEY (price_id),
  CONSTRAINT uq_model_price_model_valid_from UNIQUE (model_id, valid_from),
  CONSTRAINT fk_model_price_model FOREIGN KEY (model_id)
    REFERENCES ai_model (model_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT chk_model_price_input CHECK (input_price >= 0),
  CONSTRAINT chk_model_price_output CHECK (output_price >= 0),
  CONSTRAINT chk_model_price_cache_hit CHECK (cache_hit_price >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Anahtarın kendisi tutulmaz: key_hash onaltılık SHA-256 özeti, key_hint arayüzdeki son karakterlerdir.
-- Bireysel ve üye atanmamış eski anahtarlar yalnızca proje ile ilişkilidir.
-- Kurum üyesi atandığında api_key_owner tablosunda bir satır oluşturulur.
CREATE TABLE api_key (
  key_id        BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id    BIGINT UNSIGNED NOT NULL,
  label         VARCHAR(120) NOT NULL,
  key_hash      CHAR(64) NOT NULL,
  key_hint      VARCHAR(16) NOT NULL,
  created_at    DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  revoked_at    DATETIME(6) NULL,
  CONSTRAINT pk_api_key PRIMARY KEY (key_id),
  CONSTRAINT uq_api_key_hash UNIQUE (key_hash),
  CONSTRAINT fk_api_key_project FOREIGN KEY (project_id)
    REFERENCES project (project_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT chk_api_key_hash_length CHECK (CHAR_LENGTH(key_hash) = 64),
  CONSTRAINT chk_api_key_revoked_after_created CHECK (revoked_at IS NULL OR revoked_at >= created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- URL biçimi sp_mcp_connection_add içinde doğrulanır; URL'ye kimlik bilgisi gömülmez.
CREATE TABLE api_key_owner (
  key_id BIGINT UNSIGNED NOT NULL,
  owner_user_id BIGINT UNSIGNED NOT NULL,
  CONSTRAINT pk_api_key_owner PRIMARY KEY (key_id),
  CONSTRAINT fk_api_key_owner_key FOREIGN KEY (key_id)
    REFERENCES api_key (key_id) ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT fk_api_key_owner_user FOREIGN KEY (owner_user_id)
    REFERENCES org_user (user_id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE mcp_connection (
  mcp_id     BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id BIGINT UNSIGNED NOT NULL,
  name       VARCHAR(120) NOT NULL,
  server_url VARCHAR(2048) NOT NULL,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  CONSTRAINT pk_mcp_connection PRIMARY KEY (mcp_id),
  CONSTRAINT uq_mcp_connection_project_name UNIQUE (project_id, name),
  CONSTRAINT fk_mcp_connection_project FOREIGN KEY (project_id)
    REFERENCES project (project_id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
