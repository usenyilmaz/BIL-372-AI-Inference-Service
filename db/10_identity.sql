-- 10_identity.sql — sahibi: Anıl Serdar Ünal
-- Tablolar (8): customer, individual_user, organization, org_user, team, org_user_team, project, team_project.
-- Sıra: customer → individual_user / organization → org_user, team, project → org_user_team, team_project.
-- Müşteri oluşturma yordamı bu dosyadadır; 50_business_rules.sql içine tekrar kopyalanmaz.
-- Arayüz karşılığı: src/identity.js, src/data/identity.js.
-- Temiz şema içindir; mevcut tabloları silmez veya sessizce atlamaz.

CREATE TABLE customer (
  customer_id   BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  email         VARCHAR(254) NOT NULL,
  customer_type VARCHAR(16) NOT NULL,
  created_at    DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  CONSTRAINT pk_customer PRIMARY KEY (customer_id),
  CONSTRAINT uq_customer_email UNIQUE (email),
  CONSTRAINT uq_customer_id_type UNIQUE (customer_id, customer_type),
  CONSTRAINT chk_customer_type CHECK (CAST(customer_type AS BINARY) IN (_binary'individual', _binary'organization')),
  CONSTRAINT chk_customer_email CHECK (CHAR_LENGTH(TRIM(email)) > 0 AND email = TRIM(email))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Sabit tür + bileşik FK: aynı customer_id yanlış/ikinci alt türe bağlanamaz.
-- Alt türlerin kendi AUTO_INCREMENT kimliği yoktur.
CREATE TABLE individual_user (
  customer_id   BIGINT UNSIGNED NOT NULL,
  customer_type VARCHAR(16) NOT NULL DEFAULT 'individual',
  full_name     VARCHAR(160) NOT NULL,
  CONSTRAINT pk_individual_user PRIMARY KEY (customer_id),
  CONSTRAINT chk_individual_user_type CHECK (CAST(customer_type AS BINARY) = _binary'individual'),
  CONSTRAINT chk_individual_user_name CHECK (CHAR_LENGTH(TRIM(full_name)) > 0),
  CONSTRAINT fk_individual_user_customer FOREIGN KEY (customer_id, customer_type)
    REFERENCES customer (customer_id, customer_type) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE organization (
  customer_id   BIGINT UNSIGNED NOT NULL,
  customer_type VARCHAR(16) NOT NULL DEFAULT 'organization',
  org_name      VARCHAR(160) NOT NULL,
  CONSTRAINT pk_organization PRIMARY KEY (customer_id),
  CONSTRAINT chk_organization_type CHECK (CAST(customer_type AS BINARY) = _binary'organization'),
  CONSTRAINT chk_organization_name CHECK (CHAR_LENGTH(TRIM(org_name)) > 0),
  CONSTRAINT fk_organization_customer FOREIGN KEY (customer_id, customer_type)
    REFERENCES customer (customer_id, customer_type) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- API rol sözleşmesi: admin / developer / viewer.
-- Arayüz etiketleri: Yönetici / Geliştirici / Görüntüleyici (DTO katmanında eşlenir).
CREATE TABLE org_user (
  user_id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  organization_id BIGINT UNSIGNED NOT NULL,
  email           VARCHAR(254) NOT NULL,
  full_name       VARCHAR(160) NOT NULL,
  role            VARCHAR(16) NOT NULL DEFAULT 'developer',
  CONSTRAINT pk_org_user PRIMARY KEY (user_id),
  CONSTRAINT uq_org_user_organization_email UNIQUE (organization_id, email),
  CONSTRAINT uq_org_user_id_organization UNIQUE (user_id, organization_id),
  CONSTRAINT fk_org_user_organization FOREIGN KEY (organization_id)
    REFERENCES organization (customer_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT chk_org_user_role CHECK (CAST(role AS BINARY) IN (_binary'admin', _binary'developer', _binary'viewer')),
  CONSTRAINT chk_org_user_email CHECK (CHAR_LENGTH(TRIM(email)) > 0 AND email = TRIM(email)),
  CONSTRAINT chk_org_user_name CHECK (CHAR_LENGTH(TRIM(full_name)) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE team (
  team_id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  organization_id BIGINT UNSIGNED NOT NULL,
  name            VARCHAR(120) NOT NULL,
  CONSTRAINT pk_team PRIMARY KEY (team_id),
  CONSTRAINT uq_team_organization_name UNIQUE (organization_id, name),
  CONSTRAINT uq_team_id_organization UNIQUE (team_id, organization_id),
  CONSTRAINT fk_team_organization FOREIGN KEY (organization_id)
    REFERENCES organization (customer_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT chk_team_name CHECK (CHAR_LENGTH(TRIM(name)) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE project (
  project_id  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  customer_id BIGINT UNSIGNED NOT NULL,
  name        VARCHAR(120) NOT NULL,
  created_at  DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  CONSTRAINT pk_project PRIMARY KEY (project_id),
  CONSTRAINT uq_project_id_customer UNIQUE (project_id, customer_id),
  CONSTRAINT fk_project_customer FOREIGN KEY (customer_id)
    REFERENCES customer (customer_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT chk_project_name CHECK (CHAR_LENGTH(TRIM(name)) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE org_user_team (
  user_id         BIGINT UNSIGNED NOT NULL,
  team_id         BIGINT UNSIGNED NOT NULL,
  organization_id BIGINT UNSIGNED NOT NULL,
  CONSTRAINT pk_org_user_team PRIMARY KEY (user_id, team_id),
  CONSTRAINT fk_org_user_team_user FOREIGN KEY (user_id, organization_id)
    REFERENCES org_user (user_id, organization_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_org_user_team_team FOREIGN KEY (team_id, organization_id)
    REFERENCES team (team_id, organization_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  INDEX ix_org_user_team_user_organization (user_id, organization_id),
  INDEX ix_org_user_team_team_organization (team_id, organization_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE team_project (
  team_id         BIGINT UNSIGNED NOT NULL,
  project_id      BIGINT UNSIGNED NOT NULL,
  organization_id BIGINT UNSIGNED NOT NULL,
  CONSTRAINT pk_team_project PRIMARY KEY (team_id, project_id),
  CONSTRAINT fk_team_project_team FOREIGN KEY (team_id, organization_id)
    REFERENCES team (team_id, organization_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_team_project_project FOREIGN KEY (project_id, organization_id)
    REFERENCES project (project_id, customer_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  INDEX ix_team_project_team_organization (team_id, organization_id),
  INDEX ix_team_project_project_customer (project_id, organization_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

DELIMITER $$

-- Proje sahibi değiştirilirse APIKey -> Project -> Customer üzerinden okunan
-- eski kullanımın/faturanın müşterisi de değişir. Ad güncellenebilir, sahip değişmez.
CREATE TRIGGER trg_project_customer_fixed BEFORE UPDATE ON project FOR EACH ROW
BEGIN
  IF NOT (NEW.customer_id <=> OLD.customer_id) THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45203,
      MESSAGE_TEXT = 'IMMUTABLE_PROJECT_CUSTOMER';
  END IF;
END$$

-- Toplamlık: ana kayıt ve tam bir alt kayıt tek kısa transaction içinde yazılır.
-- Uygulama rolü bunlara doğrudan INSERT/DELETE veya tür/kimlik UPDATE yapamaz.
-- SET TRANSACTION dış bloktadır: mevcut transaction 1568 ile reddedilirken
-- çağıranın çalışması ROLLBACK/COMMIT edilmez. Yordam yeni bağlantıda/autocommit ile çağrılır.
CREATE PROCEDURE sp_customer_create(
  IN p_email VARCHAR(254),
  IN p_customer_type VARCHAR(16),
  IN p_name VARCHAR(160),
  OUT p_customer_id BIGINT UNSIGNED
)
SQL SECURITY DEFINER
MODIFIES SQL DATA
BEGIN
  SET p_customer_id = NULL;
  SET TRANSACTION ISOLATION LEVEL READ COMMITTED;
  BEGIN
    DECLARE v_customer_id BIGINT UNSIGNED;
    DECLARE EXIT HANDLER FOR SQLEXCEPTION
    BEGIN
      ROLLBACK;
      RESIGNAL;
    END;

    START TRANSACTION;
    IF p_email IS NULL OR CHAR_LENGTH(TRIM(p_email)) = 0
      OR p_name IS NULL OR CHAR_LENGTH(TRIM(p_name)) = 0
      OR p_customer_type IS NULL
      OR CAST(p_customer_type AS BINARY) NOT IN (_binary'individual', _binary'organization') THEN
      SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45201,
        MESSAGE_TEXT = 'INVALID_CUSTOMER_ARGUMENT';
    END IF;

    INSERT INTO customer (email, customer_type) VALUES (TRIM(p_email), p_customer_type);
    SET v_customer_id = LAST_INSERT_ID();
    IF p_customer_type = 'individual' THEN
      INSERT INTO individual_user (customer_id, full_name) VALUES (v_customer_id, TRIM(p_name));
    ELSE
      INSERT INTO organization (customer_id, org_name) VALUES (v_customer_id, TRIM(p_name));
    END IF;
    COMMIT;
    SET p_customer_id = v_customer_id;
  END;
END$$

DELIMITER ;
