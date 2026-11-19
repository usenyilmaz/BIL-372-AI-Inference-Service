-- Anıl Serdar Ünal. Yalnızca temiz 00 + 10 kurulumundan sonra, diğer alan seed'lerinden önce.
-- Tüm kişiler/e-postalar örnektir. Ural: project_id 1 ve 2; Yavuz: customer_id 1 ve 2.
-- Müşteriler uygulamayla aynı kontrollü yordamdan oluşturulur.
DELIMITER $$
CREATE PROCEDURE sp_seed_anil()
BEGIN
  IF EXISTS (SELECT 1 FROM customer) OR EXISTS (SELECT 1 FROM project)
    OR (SELECT auto_increment FROM information_schema.tables
        WHERE table_schema = DATABASE() AND table_name = 'customer') > 1 THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45202, MESSAGE_TEXT = 'IDENTITY_SEED_REQUIRES_FRESH_SCHEMA';
  END IF;
  CALL sp_customer_create('billing@example.com', 'organization', 'UKUŞ Workspace', @anil_org_id);
  CALL sp_customer_create('user@example.com', 'individual', 'Demo Kullanıcı', @anil_individual_id);

  BEGIN
    DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;
    START TRANSACTION;
    INSERT INTO org_user (user_id, organization_id, email, full_name, role) VALUES
      (1, @anil_org_id, 'user@example.com', 'Demo Kullanıcı', 'admin'),
      (2, @anil_org_id, 'platform@example.com', 'Platform Üyesi', 'developer'),
      (3, @anil_org_id, 'research@example.com', 'Araştırma Üyesi', 'developer');
    INSERT INTO team (team_id, organization_id, name) VALUES
      (1, @anil_org_id, 'Platform'),
      (2, @anil_org_id, 'Araştırma');
    INSERT INTO project (project_id, customer_id, name) VALUES
      (1, @anil_org_id, 'inference-service'),
      (2, @anil_org_id, 'research-lab'),
      (3, @anil_individual_id, 'personal-sandbox');
    INSERT INTO org_user_team (user_id, team_id, organization_id) VALUES
      (1, 1, @anil_org_id), (1, 2, @anil_org_id),
      (2, 1, @anil_org_id), (3, 2, @anil_org_id);
    INSERT INTO team_project (team_id, project_id, organization_id) VALUES
      (1, 1, @anil_org_id), (1, 2, @anil_org_id), (2, 2, @anil_org_id);
    COMMIT;
  END;
END$$
DELIMITER ;

CALL sp_seed_anil();
DROP PROCEDURE sp_seed_anil;
