-- Install after 21_identity_accounts. Mutations outside backend/identity/queries.py run as definer.
DELIMITER $$
DROP PROCEDURE IF EXISTS sp_org_member_add$$
CREATE PROCEDURE sp_org_member_add(IN org BIGINT UNSIGNED, IN mail VARCHAR(254), IN person VARCHAR(160),
    IN member_role VARCHAR(16), IN digest VARCHAR(255))
BEGIN
  SET TRANSACTION ISOLATION LEVEL READ COMMITTED;
  BEGIN
    DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN
      ROLLBACK; DO RELEASE_LOCK(CONCAT('identity:', LEFT(SHA2(DATABASE(),256),48))); RESIGNAL;
    END;
    START TRANSACTION;
    CALL sp_identity_claim_email(mail);
    INSERT INTO org_user (organization_id,email,full_name,role,password_hash,must_change_password)
      VALUES (org,mail,person,member_role,digest,TRUE);
    COMMIT;
    DO RELEASE_LOCK(CONCAT('identity:', LEFT(SHA2(DATABASE(),256),48)));
    SELECT LAST_INSERT_ID() AS id;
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
    SELECT COUNT(*) INTO active_admins FROM org_user WHERE organization_id=org AND role='admin'
      AND disabled_at IS NULL FOR UPDATE;
    SELECT role INTO target_role FROM org_user WHERE user_id=member AND organization_id=org AND disabled_at IS NULL FOR UPDATE;
    IF target_role IS NULL THEN SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO=45206, MESSAGE_TEXT='MEMBER_NOT_FOUND'; END IF;
    IF target_role='admin' AND active_admins<=1 THEN SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO=45207, MESSAGE_TEXT='LAST_ADMIN'; END IF;
    UPDATE org_user SET disabled_at=UTC_TIMESTAMP(6) WHERE user_id=member AND organization_id=org;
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
