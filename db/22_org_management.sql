-- Install after 21_identity_accounts. Mutations outside backend/identity/queries.py run as definer.
-- Üyenin e-postası, parolası ve kapalı olma bilgisi account tablosundadır (org_user.account_id).
DELIMITER $$
DROP PROCEDURE IF EXISTS sp_org_member_add$$
CREATE PROCEDURE sp_org_member_add(IN org BIGINT UNSIGNED, IN mail VARCHAR(254), IN person VARCHAR(160),
    IN member_role VARCHAR(16), IN digest VARCHAR(255))
BEGIN
  DECLARE aid, uid BIGINT UNSIGNED;
  SET TRANSACTION ISOLATION LEVEL READ COMMITTED;
  BEGIN
    DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;
    START TRANSACTION;
    CALL sp_account_create('org_user', mail, digest, TRUE, aid);  -- geçici parola: ilk girişte değiştirilir
    INSERT INTO org_user (organization_id, account_id, full_name, role) VALUES (org, aid, person, member_role);
    SET uid = LAST_INSERT_ID();
    COMMIT;
    SELECT uid AS id;
  END;
END$$
DROP PROCEDURE IF EXISTS sp_org_member_remove$$
CREATE PROCEDURE sp_org_member_remove(IN org BIGINT UNSIGNED, IN member BIGINT UNSIGNED)
BEGIN
  DECLARE active_admins INT;
  DECLARE target_role VARCHAR(16);
  SET TRANSACTION ISOLATION LEVEL READ COMMITTED;
  BEGIN
    DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;
    START TRANSACTION;
    SELECT COUNT(*) INTO active_admins FROM org_user u JOIN account a ON a.account_id=u.account_id
      WHERE u.organization_id=org AND u.role='admin' AND a.disabled_at IS NULL FOR UPDATE;
    SELECT u.role INTO target_role FROM org_user u JOIN account a ON a.account_id=u.account_id
      WHERE u.user_id=member AND u.organization_id=org AND a.disabled_at IS NULL FOR UPDATE;
    IF target_role IS NULL THEN SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO=45206, MESSAGE_TEXT='MEMBER_NOT_FOUND'; END IF;
    IF target_role='admin' AND active_admins<=1 THEN SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO=45207, MESSAGE_TEXT='LAST_ADMIN'; END IF;
    UPDATE account a JOIN org_user u ON u.account_id=a.account_id SET a.disabled_at=UTC_TIMESTAMP(6)
      WHERE u.user_id=member AND u.organization_id=org;
    DELETE FROM org_user_team WHERE user_id=member AND organization_id=org;
    COMMIT;
  END;
END$$

DROP PROCEDURE IF EXISTS sp_org_team_save$$
CREATE PROCEDURE sp_org_team_save(IN org BIGINT UNSIGNED, IN tid BIGINT UNSIGNED, IN team_name VARCHAR(120))
BEGIN
  IF tid IS NULL THEN
    INSERT INTO team (organization_id,name) VALUES (org,team_name);
    SELECT LAST_INSERT_ID() AS id;
  ELSE
    UPDATE team SET name=team_name WHERE team_id=tid AND organization_id=org;
    SELECT team_id AS id FROM team WHERE team_id=tid AND organization_id=org;
  END IF;
END$$
DROP PROCEDURE IF EXISTS sp_org_team_delete$$
CREATE PROCEDURE sp_org_team_delete(IN org BIGINT UNSIGNED, IN tid BIGINT UNSIGNED)
BEGIN
  DECLARE found_id BIGINT UNSIGNED;
  SET TRANSACTION ISOLATION LEVEL READ COMMITTED;
  BEGIN
    DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;
    START TRANSACTION;
    SELECT team_id INTO found_id FROM team WHERE team_id=tid AND organization_id=org FOR UPDATE;
    IF found_id IS NULL THEN SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO=45206, MESSAGE_TEXT='TEAM_NOT_FOUND'; END IF;
    DELETE FROM org_user_team WHERE team_id=tid AND organization_id=org;
    DELETE FROM team_project WHERE team_id=tid AND organization_id=org;
    DELETE FROM team WHERE team_id=tid AND organization_id=org;
    COMMIT;
  END;
END$$
DELIMITER ;
