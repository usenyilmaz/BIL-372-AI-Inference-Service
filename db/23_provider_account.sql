-- Application's platform administrator calls this through the protected provider route.
-- Sağlayıcı hesabı: giriş hesabı (account) ve provider satırı tek transaction'da. E-posta kullanımdaysa 45204.
DELIMITER $$
DROP PROCEDURE IF EXISTS sp_provider_account_create$$
CREATE PROCEDURE sp_provider_account_create(IN mail VARCHAR(254), IN provider_name VARCHAR(120),
    IN capacity INT UNSIGNED, IN digest VARCHAR(255))
BEGIN
  DECLARE aid, pid BIGINT UNSIGNED;
  SET TRANSACTION ISOLATION LEVEL READ COMMITTED;
  BEGIN
    DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;
    START TRANSACTION;
    CALL sp_account_create('provider', mail, digest, FALSE, aid);
    INSERT INTO provider (account_id, name, max_instances) VALUES (aid, provider_name, capacity);
    SET pid = LAST_INSERT_ID();
    COMMIT;
    SELECT pid AS id;
  END;
END$$
DELIMITER ;
