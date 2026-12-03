-- 10_identity.sql — sahibi: Anıl Serdar Ünal
-- Tablolar (10): account, account_credential, customer, individual_user, organization, org_user, team, org_user_team, project, team_project.
-- Sıra: account, customer → individual_user / organization → org_user, team, project → org_user_team, team_project.
-- Müşteri oluşturma yordamı bu dosyadadır; 50_business_rules.sql içine tekrar kopyalanmaz.
-- Arayüz karşılığı: src/identity.js, src/accounts.js.
-- Temiz şema içindir; mevcut tabloları silmez veya sessizce atlamaz.

-- Giriş hesabı. Giriş yapan üç tür vardır: bireysel kullanıcı, kurum üyesi ve sağlayıcı. Anahtarları farklıdır
-- (customer_id, user_id, provider_id); bu yüzden ortak giriş bilgileri EER "kategori" (union type) olarak eşlenir
-- (Elmasri-Navathe, Bölüm 9, Adım 9): yapay anahtarlı (account_id) tek tablo, her alt tablo account_id ile ona bağlanır.
-- Böylece e-posta, kapalı/son giriş zamanı ortak hesap kaydında durur ve e-postanın bütün hesaplarda tek olması
-- bir UNIQUE kısıtıdır (önceden üç tabloya dağılmıştı ve bir kilit yordamıyla korunuyordu).
-- account_type sabit tür + bileşik FK deseniyle (customer_type ile aynı) bir hesabın yalnızca bir alt türe
-- bağlanmasını sağlar. E-posta karşılaştırması utf8mb4_0900_ai_ci ile büyük/küçük harf ve aksan duyarsızdır.
CREATE TABLE account (
  account_id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  account_type         VARCHAR(16) NOT NULL,
  email                VARCHAR(254) NOT NULL,
  must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  created_at           DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  last_login_at        DATETIME(6) NULL,
  disabled_at          DATETIME(6) NULL,
  CONSTRAINT pk_account PRIMARY KEY (account_id),
  CONSTRAINT uq_account_email UNIQUE (email),
  CONSTRAINT uq_account_id_type UNIQUE (account_id, account_type),
  CONSTRAINT chk_account_type CHECK (CAST(account_type AS BINARY) IN (_binary'individual', _binary'org_user', _binary'provider')),
  CONSTRAINT chk_account_email CHECK (CHAR_LENGTH(TRIM(email)) > 0 AND email = TRIM(email))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Parola tanımlanmamış hesap için burada satır yoktur.
CREATE TABLE account_credential (
  account_id BIGINT UNSIGNED NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  CONSTRAINT pk_account_credential PRIMARY KEY (account_id),
  CONSTRAINT fk_account_credential_account FOREIGN KEY (account_id)
    REFERENCES account (account_id) ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT chk_account_credential_password CHECK (CHAR_LENGTH(TRIM(password_hash)) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Müşteri: faturalanan taraf. E-postası yoktur; bireysel müşterinin adresi kişisinin hesabındadır, kurumun
-- adresleri üyelerinin hesaplarındadır (önceden customer.email giriş adresinin bir kopyasıydı).
CREATE TABLE customer (
  customer_id   BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  customer_type VARCHAR(16) NOT NULL,
  created_at    DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  CONSTRAINT pk_customer PRIMARY KEY (customer_id),
  CONSTRAINT uq_customer_id_type UNIQUE (customer_id, customer_type),
  CONSTRAINT chk_customer_type CHECK (CAST(customer_type AS BINARY) IN (_binary'individual', _binary'organization'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Sabit tür + bileşik FK: aynı customer_id yanlış/ikinci alt türe bağlanamaz (EER 8A, ayrık alt sınıflar).
-- Alt türlerin kendi AUTO_INCREMENT kimliği yoktur.
CREATE TABLE individual_user (
  customer_id   BIGINT UNSIGNED NOT NULL,
  customer_type VARCHAR(16) NOT NULL DEFAULT 'individual',
  account_id    BIGINT UNSIGNED NOT NULL,
  account_type  VARCHAR(16) NOT NULL DEFAULT 'individual',
  full_name     VARCHAR(160) NOT NULL,
  CONSTRAINT pk_individual_user PRIMARY KEY (customer_id),
  CONSTRAINT uq_individual_user_account UNIQUE (account_id),
  CONSTRAINT chk_individual_user_type CHECK (CAST(customer_type AS BINARY) = _binary'individual'),
  CONSTRAINT chk_individual_user_account_type CHECK (CAST(account_type AS BINARY) = _binary'individual'),
  CONSTRAINT chk_individual_user_name CHECK (CHAR_LENGTH(TRIM(full_name)) > 0),
  CONSTRAINT fk_individual_user_customer FOREIGN KEY (customer_id, customer_type)
    REFERENCES customer (customer_id, customer_type) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_individual_user_account FOREIGN KEY (account_id, account_type)
    REFERENCES account (account_id, account_type) ON DELETE RESTRICT ON UPDATE RESTRICT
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
-- E-posta, parola ve kapalı/son giriş bilgisi üyenin hesabındadır (account).
CREATE TABLE org_user (
  user_id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  organization_id BIGINT UNSIGNED NOT NULL,
  account_id      BIGINT UNSIGNED NOT NULL,
  account_type    VARCHAR(16) NOT NULL DEFAULT 'org_user',
  full_name       VARCHAR(160) NOT NULL,
  role            VARCHAR(16) NOT NULL DEFAULT 'developer',
  CONSTRAINT pk_org_user PRIMARY KEY (user_id),
  CONSTRAINT uq_org_user_account UNIQUE (account_id),
  CONSTRAINT uq_org_user_id_organization UNIQUE (user_id, organization_id),
  CONSTRAINT fk_org_user_organization FOREIGN KEY (organization_id)
    REFERENCES organization (customer_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_org_user_account FOREIGN KEY (account_id, account_type)
    REFERENCES account (account_id, account_type) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT chk_org_user_account_type CHECK (CAST(account_type AS BINARY) = _binary'org_user'),
  CONSTRAINT chk_org_user_role CHECK (CAST(role AS BINARY) IN (_binary'admin', _binary'developer', _binary'viewer')),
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

-- Bağ tablolarındaki organization_id bilinçli bir tekrardır: user_id → organization_id kısmi bağımlılığı (2NF)
-- pahasına, bileşik FK'lar başka kurumun üyesinin/takımının/projesinin bağlanmasını veritabanında engeller.
-- Değer iki FK ile birlikte denetlendiği için tabloyla çelişemez; güncelleme anomalisi oluşmaz.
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

-- Yeni giriş hesabı (parolasız da olabilir). Ortak yardımcıdır: kendi transaction'ını açmaz, çağıranın içinde çalışır.
-- E-posta başka bir hesapta varsa (uq_account_email, 1062) 45204 EMAIL_IN_USE verir; eşzamanlı iki kayıt da
-- aynı UNIQUE indekste sıraya girer, ayrı bir kilit gerekmez.
CREATE PROCEDURE sp_account_create(
  IN  p_type VARCHAR(16),
  IN  p_email VARCHAR(254),
  IN  p_password_hash VARCHAR(255),
  IN  p_must_change BOOLEAN,
  OUT p_account_id BIGINT UNSIGNED
)
MODIFIES SQL DATA
BEGIN
  DECLARE EXIT HANDLER FOR 1062
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45204, MESSAGE_TEXT = 'EMAIL_IN_USE';
  SET p_account_id = NULL;
  IF p_email IS NULL OR CHAR_LENGTH(TRIM(p_email)) = 0 THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45201, MESSAGE_TEXT = 'INVALID_EMAIL';
  END IF;
  INSERT INTO account (account_type, email, must_change_password)
    VALUES (p_type, TRIM(p_email), COALESCE(p_must_change, FALSE));
  SET p_account_id = LAST_INSERT_ID();
  IF NULLIF(TRIM(p_password_hash), '') IS NOT NULL THEN
    INSERT INTO account_credential (account_id, password_hash)
      VALUES (p_account_id, TRIM(p_password_hash));
  END IF;
END$$

-- Toplamlık: ana kayıt ve tam bir alt kayıt tek kısa transaction içinde yazılır.
-- Uygulama rolü bunlara doğrudan INSERT/DELETE veya tür/kimlik UPDATE yapamaz.
-- SET TRANSACTION dış bloktadır: mevcut transaction 1568 ile reddedilirken
-- çağıranın çalışması ROLLBACK/COMMIT edilmez. Yordam yeni bağlantıda/autocommit ile çağrılır.
-- Bireysel müşteride p_email kişinin (henüz parolasız) giriş hesabını açar; kurumun e-postası yoktur, p_email NULL olmalıdır
-- (kurumun adresleri üyelerinin hesaplarındadır).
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
    DECLARE v_customer_id, v_account_id BIGINT UNSIGNED;
    DECLARE EXIT HANDLER FOR SQLEXCEPTION
    BEGIN
      ROLLBACK;
      RESIGNAL;
    END;

    START TRANSACTION;
    IF p_name IS NULL OR CHAR_LENGTH(TRIM(p_name)) = 0
      OR p_customer_type IS NULL
      OR CAST(p_customer_type AS BINARY) NOT IN (_binary'individual', _binary'organization')
      OR (p_customer_type = 'individual' AND (p_email IS NULL OR CHAR_LENGTH(TRIM(p_email)) = 0))
      OR (p_customer_type = 'organization' AND p_email IS NOT NULL) THEN
      SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45201,
        MESSAGE_TEXT = 'INVALID_CUSTOMER_ARGUMENT';
    END IF;

    INSERT INTO customer (customer_type) VALUES (p_customer_type);
    SET v_customer_id = LAST_INSERT_ID();
    IF p_customer_type = 'individual' THEN
      CALL sp_account_create('individual', p_email, NULL, FALSE, v_account_id);
      INSERT INTO individual_user (customer_id, account_id, full_name) VALUES (v_customer_id, v_account_id, TRIM(p_name));
    ELSE
      INSERT INTO organization (customer_id, org_name) VALUES (v_customer_id, TRIM(p_name));
    END IF;
    COMMIT;
    SET p_customer_id = v_customer_id;
  END;
END$$

DELIMITER ;
