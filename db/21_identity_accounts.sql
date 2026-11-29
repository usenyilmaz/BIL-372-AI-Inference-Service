-- Sprint 2, Anıl. Run after 10_identity.sql and 20_models_access.sql, on fresh or existing databases.
-- Legacy rows retain their ids and have no login until a password is provisioned.
DELIMITER $$
DROP PROCEDURE IF EXISTS sp_install_account_columns$$
CREATE PROCEDURE sp_install_account_columns()
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE()
                 AND table_name = 'individual_user' AND column_name = 'password_hash') THEN
    ALTER TABLE individual_user ADD password_hash VARCHAR(255) NULL,
      ADD disabled_at DATETIME(6) NULL, ADD last_login_at DATETIME(6) NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE()
                 AND table_name = 'org_user' AND column_name = 'password_hash') THEN
    ALTER TABLE org_user ADD password_hash VARCHAR(255) NULL,
      ADD disabled_at DATETIME(6) NULL, ADD last_login_at DATETIME(6) NULL,
      ADD must_change_password BOOLEAN NOT NULL DEFAULT FALSE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE()
                 AND table_name = 'provider' AND column_name = 'password_hash') THEN
    ALTER TABLE provider ADD password_hash VARCHAR(255) NULL,
      ADD disabled_at DATETIME(6) NULL, ADD last_login_at DATETIME(6) NULL;
  END IF;
END$$
CALL sp_install_account_columns()$$
DROP PROCEDURE sp_install_account_columns$$

-- Private helper. All login-email creation paths serialize against the same lock,
-- including on servers whose email collation equates different Unicode spellings.
DROP PROCEDURE IF EXISTS sp_identity_claim_email$$
CREATE PROCEDURE sp_identity_claim_email(IN mail VARCHAR(254))
BEGIN
  IF mail IS NULL OR CHAR_LENGTH(TRIM(mail)) = 0 THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO=45201, MESSAGE_TEXT='INVALID_EMAIL';
  END IF;
  IF NOT (GET_LOCK(CONCAT('identity:', LEFT(SHA2(DATABASE(), 256), 48)), 5) <=> 1) THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO=45205, MESSAGE_TEXT='SIGNUP_BUSY';
  END IF;
  IF EXISTS (SELECT 1 FROM customer WHERE email=mail)
     OR EXISTS (SELECT 1 FROM org_user WHERE email=mail)
     OR EXISTS (SELECT 1 FROM provider WHERE email=mail) THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO=45204, MESSAGE_TEXT='EMAIL_IN_USE';
  END IF;
END$$

DROP PROCEDURE IF EXISTS sp_identity_signup$$
CREATE PROCEDURE sp_identity_signup(IN kind VARCHAR(16), IN mail VARCHAR(254),
  IN person VARCHAR(160), IN org VARCHAR(160), IN digest VARCHAR(255), IN key_digest CHAR(64), IN hint VARCHAR(16))
SQL SECURITY DEFINER
BEGIN
  DECLARE cid, pid, uid BIGINT UNSIGNED;
  SET TRANSACTION ISOLATION LEVEL READ COMMITTED;
  BEGIN
    DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN
      ROLLBACK;
      DO RELEASE_LOCK(CONCAT('identity:', LEFT(SHA2(DATABASE(),256),48)));
      RESIGNAL;
    END;
    START TRANSACTION;
    IF COALESCE(CHAR_LENGTH(TRIM(digest)),0)=0 OR key_digest IS NULL OR hint IS NULL THEN
      SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO=45201, MESSAGE_TEXT='INVALID_CREDENTIAL';
    END IF;
    SET mail=TRIM(mail);
    CALL sp_identity_claim_email(mail);
    INSERT INTO customer (email, customer_type) VALUES (mail, kind);
    SET cid=LAST_INSERT_ID();
    IF kind='individual' THEN
      INSERT INTO individual_user (customer_id, full_name, password_hash) VALUES (cid, person, digest);
    ELSE
      INSERT INTO organization (customer_id, org_name) VALUES (cid, org);
      INSERT INTO org_user (organization_id, email, full_name, role, password_hash)
        VALUES (cid, mail, person, 'admin', digest);
      SET uid=LAST_INSERT_ID();
    END IF;
    INSERT INTO project (customer_id, name) VALUES (cid, 'default');
    SET pid=LAST_INSERT_ID();
    INSERT INTO api_key (project_id, label, key_hash, key_hint) VALUES (pid, 'default', key_digest, hint);
    IF uid IS NOT NULL AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE()
        AND table_name='api_key' AND column_name='owner_user_id') THEN
      UPDATE api_key SET owner_user_id=uid WHERE key_id=LAST_INSERT_ID();
    END IF;
    COMMIT;
    DO RELEASE_LOCK(CONCAT('identity:', LEFT(SHA2(DATABASE(),256),48)));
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
