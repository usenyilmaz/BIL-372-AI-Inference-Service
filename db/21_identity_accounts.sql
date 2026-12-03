-- 21_identity_accounts.sql — sahibi: Anıl Serdar Ünal. 10_identity.sql ve 20_models_access.sql'den sonra çalışır.
-- Kayıt yordamları. E-posta account, parola özeti account_credential tablosundadır; e-postanın bütün hesaplarda tek olması
-- uq_account_email kısıtıdır, sp_account_create bunun ihlalini 45204 EMAIL_IN_USE olarak verir.
DELIMITER $$

-- Kayıt: müşteri, kişi (ya da kurum ve ilk yönetici üye), giriş hesabı, ilk proje ve ilk API anahtarı tek transaction'da.
DROP PROCEDURE IF EXISTS sp_identity_signup$$
CREATE PROCEDURE sp_identity_signup(IN kind VARCHAR(16), IN mail VARCHAR(254),
  IN person VARCHAR(160), IN org VARCHAR(160), IN digest VARCHAR(255), IN key_digest CHAR(64), IN hint VARCHAR(16))
SQL SECURITY DEFINER
BEGIN
  DECLARE cid, pid, uid, aid BIGINT UNSIGNED;
  SET TRANSACTION ISOLATION LEVEL READ COMMITTED;
  BEGIN
    DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;
    START TRANSACTION;
    IF COALESCE(CHAR_LENGTH(TRIM(digest)),0)=0 OR key_digest IS NULL OR hint IS NULL THEN
      SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO=45201, MESSAGE_TEXT='INVALID_CREDENTIAL';
    END IF;
    INSERT INTO customer (customer_type) VALUES (kind);
    SET cid=LAST_INSERT_ID();
    IF kind='individual' THEN
      CALL sp_account_create('individual', mail, digest, FALSE, aid);
      INSERT INTO individual_user (customer_id, account_id, full_name) VALUES (cid, aid, person);
    ELSE
      CALL sp_account_create('org_user', mail, digest, FALSE, aid);
      INSERT INTO organization (customer_id, org_name) VALUES (cid, org);
      INSERT INTO org_user (organization_id, account_id, full_name, role) VALUES (cid, aid, person, 'admin');
      SET uid=LAST_INSERT_ID();
    END IF;
    INSERT INTO project (customer_id, name) VALUES (cid, 'default');
    SET pid=LAST_INSERT_ID();
    INSERT INTO api_key (project_id, label, key_hash, key_hint) VALUES (pid, 'default', key_digest, hint);
    IF uid IS NOT NULL THEN
      INSERT INTO api_key_owner (key_id, owner_user_id) VALUES (LAST_INSERT_ID(), uid);
    END IF;
    COMMIT;
    SELECT cid AS customerId, pid AS projectId;
  END;
END$$
DROP PROCEDURE IF EXISTS sp_signup_individual$$
CREATE PROCEDURE sp_signup_individual(IN mail VARCHAR(254), IN person VARCHAR(160), IN digest VARCHAR(255),
    IN key_digest CHAR(64), IN hint VARCHAR(16))
  CALL sp_identity_signup('individual',mail,person,NULL,digest,key_digest,hint)$$
DROP PROCEDURE IF EXISTS sp_signup_organization$$
CREATE PROCEDURE sp_signup_organization(IN mail VARCHAR(254), IN person VARCHAR(160), IN org VARCHAR(160),
    IN digest VARCHAR(255), IN key_digest CHAR(64), IN hint VARCHAR(16))
  CALL sp_identity_signup('organization',mail,person,org,digest,key_digest,hint)$$
DELIMITER ;
