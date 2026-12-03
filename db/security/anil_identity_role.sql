-- Anıl Serdar Ünal. 10_identity.sql sonrasında yönetici/kurulum hesabıyla çalıştırılır.
-- Seçili şema zorunludur. Özel rol için önce CREATE ROLE, sonra SET @identity_role = 'ayri_rol_adi';
-- Uygulama hesabı oluşturmaz ve mevcut bir hesaptan yetki kaldırmaz.
-- Bu rol sadece kimlik okuma + atomik müşteri oluşturma yetkisi verir.
-- Hesaba/başka rollerine geniş DML yetkisi eklenirse bu koruma aşılabilir; testte yeni hesap kullanılır.

DELIMITER $$
CREATE PROCEDURE sp_install_identity_role()
SQL SECURITY INVOKER
BEGIN
  DECLARE v_index INT DEFAULT 0;
  DECLARE v_tables JSON;
  DECLARE v_database TEXT;
  DECLARE v_role TEXT;
  IF DATABASE() IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Select the identity database first';
  END IF;
  IF @identity_role IS NULL THEN
    CREATE ROLE IF NOT EXISTS 'ukus_identity_app'@'%';
    SET @identity_role = 'ukus_identity_app';
  END IF;
  IF NOT REGEXP_LIKE(@identity_role, '^[a-zA-Z0-9_]{1,32}$', 'c') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Invalid identity role name';
  END IF;
  SET v_database = CONCAT('`', REPLACE(DATABASE(), '`', '``'), '`');
  SET v_role = CONCAT('''', @identity_role, '''@''%''');
  SET v_tables = JSON_ARRAY('account', 'account_credential', 'customer', 'individual_user', 'organization', 'org_user',
    'team', 'project', 'org_user_team', 'team_project');
  WHILE v_index < JSON_LENGTH(v_tables) DO
    SET @identity_grant_sql = CONCAT('GRANT SELECT ON ', v_database, '.`',
      JSON_UNQUOTE(JSON_EXTRACT(v_tables, CONCAT('$[', v_index, ']'))), '` TO ', v_role);
    PREPARE identity_grant_statement FROM @identity_grant_sql;
    EXECUTE identity_grant_statement;
    DEALLOCATE PREPARE identity_grant_statement;
    SET v_index = v_index + 1;
  END WHILE;

  SET @identity_grant_sql = CONCAT('GRANT EXECUTE ON PROCEDURE ', v_database,
    '.sp_customer_create TO ', v_role);
  PREPARE identity_grant_statement FROM @identity_grant_sql;
  EXECUTE identity_grant_statement;
  DEALLOCATE PREPARE identity_grant_statement;
END$$
DELIMITER ;

CALL sp_install_identity_role();
DROP PROCEDURE sp_install_identity_role;
