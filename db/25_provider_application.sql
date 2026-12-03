-- 25_provider_application.sql — sahibi: Anıl Serdar Ünal (kimlik).
-- Sağlayıcı başvurusu: kayıt ekranından gelen başvuru, yönetici onaylayana kadar kapalı (account.disabled_at dolu)
-- bir sağlayıcı hesabıdır. Başvuru bilgisi ayrı 1:1 tabloda tutulur (Bölüm 9, Adım 3; Bölüm 14, "NULL'ları azaltın"):
-- platform yöneticisinin doğrudan açtığı sağlayıcıların başvuru satırı yoktur.
-- Durum saklanmaz, türetilir: decided_at NULL ise bekliyor, dolu ise onaylandı. Ret satırı ve hesabı siler
-- (henüz modeli yoktur), böylece e-posta yeniden kullanılabilir.
--   sp_provider_application_submit  kayıt ekranından: hesap (kapalı), sağlayıcı, isteğe bağlı sunucu ve başvuru
--   sp_provider_application_decide  platform yöneticisi: onay hesabı açar; ret hepsini siler

CREATE TABLE provider_application (
  provider_id BIGINT UNSIGNED NOT NULL,
  note        VARCHAR(500) NULL,
  applied_at  DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  decided_at  DATETIME(6) NULL,
  CONSTRAINT pk_provider_application PRIMARY KEY (provider_id),
  CONSTRAINT fk_provider_application_provider FOREIGN KEY (provider_id)
    REFERENCES provider (provider_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT chk_provider_application_dates CHECK (decided_at IS NULL OR decided_at >= applied_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

DELIMITER $$
-- Başvuru: e-posta bütün hesap türlerinde boş olmalı (45204). Çıktı: yeni provider_id.
DROP PROCEDURE IF EXISTS sp_provider_application_submit$$
CREATE PROCEDURE sp_provider_application_submit(IN p_email VARCHAR(254), IN p_name VARCHAR(120), IN p_capacity INT UNSIGNED,
    IN p_digest VARCHAR(255), IN p_endpoint VARCHAR(2048), IN p_note VARCHAR(500), OUT p_provider_id BIGINT UNSIGNED)
BEGIN
  DECLARE aid BIGINT UNSIGNED;
  SET TRANSACTION ISOLATION LEVEL READ COMMITTED;
  BEGIN
    DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;
    START TRANSACTION;
    CALL sp_account_create('provider', p_email, p_digest, FALSE, aid);
    UPDATE account SET disabled_at = UTC_TIMESTAMP(6) WHERE account_id = aid;  -- onaylanana kadar giriş yapamaz
    INSERT INTO provider (account_id, name, max_instances) VALUES (aid, p_name, p_capacity);
    SET p_provider_id = LAST_INSERT_ID();
    IF p_endpoint IS NOT NULL THEN
      INSERT INTO provider_endpoint (provider_id, endpoint_url) VALUES (p_provider_id, p_endpoint);
    END IF;
    INSERT INTO provider_application (provider_id, note) VALUES (p_provider_id, p_note);
    COMMIT;
  END;
END$$

-- Karar: p_approve TRUE hesabı açar, FALSE başvuruyu, sunucuyu, sağlayıcıyı ve hesabı siler. Bekleyen değilse 45208.
DROP PROCEDURE IF EXISTS sp_provider_application_decide$$
CREATE PROCEDURE sp_provider_application_decide(IN p_provider_id BIGINT UNSIGNED, IN p_approve BOOLEAN)
BEGIN
  DECLARE v_found, v_account BIGINT UNSIGNED;
  SET TRANSACTION ISOLATION LEVEL READ COMMITTED;
  BEGIN
    DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;
    START TRANSACTION;
    SELECT a.provider_id, p.account_id INTO v_found, v_account
      FROM provider_application a JOIN provider p ON p.provider_id = a.provider_id
     WHERE a.provider_id = p_provider_id AND a.decided_at IS NULL FOR UPDATE;
    IF v_found IS NULL THEN
      SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45208, MESSAGE_TEXT = 'APPLICATION_NOT_PENDING';
    END IF;
    IF p_approve THEN
      UPDATE provider_application SET decided_at = UTC_TIMESTAMP(6) WHERE provider_id = p_provider_id;
      UPDATE account SET disabled_at = NULL WHERE account_id = v_account;
    ELSE
      DELETE FROM provider_application WHERE provider_id = p_provider_id;
      DELETE FROM provider_endpoint WHERE provider_id = p_provider_id;
      DELETE FROM provider WHERE provider_id = p_provider_id;
      DELETE FROM account WHERE account_id = v_account;
    END IF;
    COMMIT;
  END;
END$$
DELIMITER ;
