-- Application's platform administrator calls this through the protected provider route.
DELIMITER $$
DROP PROCEDURE IF EXISTS sp_provider_account_create$$
CREATE PROCEDURE sp_provider_account_create(IN mail VARCHAR(254), IN provider_name VARCHAR(120),
    IN capacity INT UNSIGNED, IN digest VARCHAR(255))
BEGIN
  SET TRANSACTION ISOLATION LEVEL READ COMMITTED;
  BEGIN
    DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN
      ROLLBACK; DO RELEASE_LOCK(CONCAT('identity:', LEFT(SHA2(DATABASE(),256),48))); RESIGNAL;
    END;
    START TRANSACTION;
    CALL sp_identity_claim_email(mail);
    INSERT INTO provider (name,email,max_instances,password_hash) VALUES (provider_name,mail,capacity,digest);
    COMMIT;
    DO RELEASE_LOCK(CONCAT('identity:', LEFT(SHA2(DATABASE(),256),48)));
    SELECT LAST_INSERT_ID() AS id;
  END;
END$$
DELIMITER ;
