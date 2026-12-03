-- Anıl Serdar Ünal. Yalnızca temiz 00 + 10 kurulumundan sonra, diğer alan seed'lerinden önce.
-- Tüm kişiler/e-postalar örnektir. Ural: project_id 1 ve 2; Yavuz: customer_id 1 ve 2.
-- Müşteriler uygulamayla aynı kontrollü yordamdan oluşturulur. Kurum üyelerinin giriş hesapları (parolasız)
-- account tablosundadır; e-posta bütün hesaplarda tektir (uq_account_email).
DELIMITER $$
CREATE PROCEDURE sp_seed_anil()
BEGIN
  IF EXISTS (SELECT 1 FROM customer) OR EXISTS (SELECT 1 FROM project)
    OR (SELECT auto_increment FROM information_schema.tables
        WHERE table_schema = DATABASE() AND table_name = 'customer') > 1 THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45202, MESSAGE_TEXT = 'IDENTITY_SEED_REQUIRES_FRESH_SCHEMA';
  END IF;
  CALL sp_customer_create(NULL, 'organization', 'UKUŞ Workspace', @anil_org_id);
  CALL sp_customer_create('user@example.com', 'individual', 'Deniz Kaya', @anil_individual_id);

  BEGIN
    DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;
    START TRANSACTION;
    INSERT INTO account (account_type, email) VALUES
      ('org_user', 'deniz@workspace.example'),
      ('org_user', 'platform@example.com'),
      ('org_user', 'research@example.com');
    INSERT INTO org_user (user_id, organization_id, account_id, full_name, role)
      SELECT 1, @anil_org_id, account_id, 'Deniz Kaya', 'admin' FROM account WHERE email = 'deniz@workspace.example'
      UNION ALL
      SELECT 2, @anil_org_id, account_id, 'Burak Yılmaz', 'developer' FROM account WHERE email = 'platform@example.com'
      UNION ALL
      SELECT 3, @anil_org_id, account_id, 'Selin Arslan', 'developer' FROM account WHERE email = 'research@example.com';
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
