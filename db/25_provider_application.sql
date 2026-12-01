-- Sağlayıcı başvuruları — sahibi: Anıl Serdar Ünal (kimlik).
-- Ayrı tablo yok (şema ara rapordaki 19 tabloda kalır): başvuru, kapalı (disabled_at dolu) ve
-- application_status = 'pending' olan bir provider satırıdır. Kapalı hesap giriş yapamaz.
--   sp_provider_application_submit  kayıt ekranından: e-postayı ayırır, kapalı ve bekleyen satırı açar
--   sp_provider_application_decide  platform yöneticisi: onay hesabı açar; ret satırı siler (henüz modeli yoktur),
--                                   böylece e-posta yeniden kullanılabilir
-- Platform yöneticisinin doğrudan açtığı sağlayıcılarda application_status NULL'dır.
DELIMITER $$
DROP PROCEDURE IF EXISTS sp_install_provider_application$$
CREATE PROCEDURE sp_install_provider_application()
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE()
                 AND table_name = 'provider' AND column_name = 'application_status') THEN
    ALTER TABLE provider
      ADD application_status ENUM('pending', 'approved') NULL,
      ADD application_note VARCHAR(500) NULL,
      ADD applied_at DATETIME(6) NULL,
      ADD CONSTRAINT chk_provider_application CHECK (
        application_status IS NULL OR (applied_at IS NOT NULL
          AND (application_status = 'approved' OR disabled_at IS NOT NULL)));
  END IF;
END$$
CALL sp_install_provider_application()$$
DROP PROCEDURE sp_install_provider_application$$

-- Başvuru: e-posta bütün hesap türlerinde boş olmalı (sp_identity_claim_email, 45204). Çıktı: yeni provider_id.
DROP PROCEDURE IF EXISTS sp_provider_application_submit$$
CREATE PROCEDURE sp_provider_application_submit(IN p_email VARCHAR(254), IN p_name VARCHAR(120), IN p_capacity INT UNSIGNED,
    IN p_digest VARCHAR(255), IN p_endpoint VARCHAR(2048), IN p_note VARCHAR(500), OUT p_provider_id BIGINT UNSIGNED)
BEGIN
  SET TRANSACTION ISOLATION LEVEL READ COMMITTED;
  BEGIN
    DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN
      ROLLBACK; DO RELEASE_LOCK(CONCAT('identity:', LEFT(SHA2(DATABASE(),256),48))); RESIGNAL;
    END;
    START TRANSACTION;
    CALL sp_identity_claim_email(p_email);
    INSERT INTO provider (name, email, max_instances, password_hash, endpoint_url, disabled_at, application_status, application_note, applied_at)
      VALUES (p_name, p_email, p_capacity, p_digest, p_endpoint, UTC_TIMESTAMP(6), 'pending', p_note, UTC_TIMESTAMP(6));
    SET p_provider_id = LAST_INSERT_ID();
    COMMIT;
    DO RELEASE_LOCK(CONCAT('identity:', LEFT(SHA2(DATABASE(),256),48)));
  END;
END$$

-- Karar: p_approve TRUE hesabı açar, FALSE başvuruyu siler. Bekleyen başvuru değilse 45208.
DROP PROCEDURE IF EXISTS sp_provider_application_decide$$
CREATE PROCEDURE sp_provider_application_decide(IN p_provider_id BIGINT UNSIGNED, IN p_approve BOOLEAN)
BEGIN
  DECLARE v_found BIGINT UNSIGNED;
  SET TRANSACTION ISOLATION LEVEL READ COMMITTED;
  START TRANSACTION;
  SELECT provider_id INTO v_found FROM provider
   WHERE provider_id = p_provider_id AND application_status = 'pending' FOR UPDATE;
  IF v_found IS NULL THEN
    ROLLBACK;
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45208, MESSAGE_TEXT = 'APPLICATION_NOT_PENDING';
  END IF;
  IF p_approve THEN
    UPDATE provider SET application_status = 'approved', disabled_at = NULL WHERE provider_id = p_provider_id;
  ELSE
    DELETE FROM provider WHERE provider_id = p_provider_id;
  END IF;
  COMMIT;
END$$
DELIMITER ;
