-- Anıl Serdar Ünal. Yalnızca atılabilir, anil_seed.sql yüklenmiş şemada çalıştırılır.
-- Gerçek FK/CHECK/UNIQUE ve transaction davranışı; hata durumunda test çalıştırıcısı başarısız olur.
-- Test sonuçları, denenen transaction'ın ROLLBACK işleminden etkilenmemelidir.
CREATE TEMPORARY TABLE anil_results (seq INT AUTO_INCREMENT PRIMARY KEY, line VARCHAR(500)) ENGINE=MEMORY;
DELIMITER $$
CREATE PROCEDURE anil_eq(IN p_name VARCHAR(160), IN p_actual TEXT, IN p_expected TEXT)
BEGIN
  INSERT INTO anil_results (line) VALUES (IF(p_actual <=> p_expected,
    CONCAT('PASS|', p_name),
    CONCAT('FAIL|', p_name, '|actual=', COALESCE(p_actual, 'NULL'), '|expected=', COALESCE(p_expected, 'NULL'))));
END$$
CREATE PROCEDURE anil_error(IN p_name VARCHAR(160), IN p_sql TEXT, IN p_expected INT)
BEGIN
  DECLARE v_errno INT DEFAULT 0;
  BEGIN
    DECLARE EXIT HANDLER FOR SQLEXCEPTION GET DIAGNOSTICS CONDITION 1 v_errno = MYSQL_ERRNO;
    SET @anil_test_sql = p_sql;
    PREPARE anil_test_statement FROM @anil_test_sql;
    EXECUTE anil_test_statement;
    DEALLOCATE PREPARE anil_test_statement;
  END;
  CALL anil_eq(p_name, v_errno, p_expected);
END$$
DELIMITER ;

CALL anil_eq('schema: nine identity tables, InnoDB, shared collation',
  (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE()
   AND table_name IN ('account','customer','individual_user','organization','org_user','team','project','org_user_team','team_project')
   AND engine = 'InnoDB' AND table_collation = 'utf8mb4_0900_ai_ci'), 9);
CALL anil_eq('schema: every identity key is non-null BIGINT UNSIGNED',
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE()
   AND table_name IN ('account','customer','individual_user','organization','org_user','team','project','org_user_team','team_project')
   AND column_name LIKE '%\_id' AND (column_type <> 'bigint unsigned' OR is_nullable <> 'NO')), 0);
CALL anil_eq('schema: subtypes reuse customer primary key without AUTO_INCREMENT',
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE()
   AND table_name IN ('individual_user','organization') AND column_name = 'customer_id'
   AND column_key = 'PRI' AND extra NOT LIKE '%auto_increment%'), 2);
CALL anil_eq('schema: explicit standard composite parent keys',
  (SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema = DATABASE()
   AND constraint_type = 'UNIQUE' AND constraint_name IN
     ('uq_account_id_type','uq_customer_id_type','uq_org_user_id_organization','uq_team_id_organization','uq_project_id_customer')), 5);
CALL anil_eq('schema: eleven named foreign keys restrict updates and deletes',
  (SELECT COUNT(*) FROM information_schema.referential_constraints WHERE constraint_schema = DATABASE()
   AND table_name IN ('individual_user','organization','org_user','team','project','org_user_team','team_project')
   AND delete_rule = 'RESTRICT' AND update_rule = 'RESTRICT'), 11);
CALL anil_eq('schema: login email lives only in account',
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE()
   AND column_name = 'email' AND table_name IN ('customer','individual_user','org_user')), 0);
CALL anil_eq('schema: timestamps have microsecond precision',
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE()
   AND table_name IN ('customer','project') AND column_name = 'created_at'
   AND data_type = 'datetime' AND datetime_precision = 6), 2);
CALL anil_eq('session: UTC', @@session.time_zone, '+00:00');
CALL anil_eq('session: strict mode', FIND_IN_SET('STRICT_TRANS_TABLES', @@session.sql_mode) > 0, 1);
CALL anil_eq('session: foreign keys enabled', @@session.foreign_key_checks, 1);
CALL anil_eq('schema: eleven enforced CHECK constraints',
  (SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema = DATABASE()
   AND constraint_type = 'CHECK' AND enforced = 'YES'
   AND table_name IN ('customer','individual_user','organization','org_user','team','project')), 11);

CALL anil_eq('seed: organization id 1', (SELECT org_name FROM organization WHERE customer_id = 1), 'UKUŞ Workspace');
CALL anil_eq('seed: individual id 2', (SELECT full_name FROM individual_user WHERE customer_id = 2), 'Deniz Kaya');
CALL anil_eq('seed: projects 1 and 2 are available to Ural',
  (SELECT COUNT(*) FROM project WHERE project_id IN (1,2) AND customer_id = 1), 2);
CALL anil_eq('seed: individual owns a project directly', (SELECT customer_id FROM project WHERE project_id = 3), 2);
CALL anil_eq('seed: individual project has no team', (SELECT COUNT(*) FROM team_project WHERE project_id = 3), 0);
CALL anil_eq('seed: two teams', (SELECT COUNT(*) FROM team), 2);
CALL anil_eq('seed: one member can join two teams', (SELECT COUNT(*) FROM org_user_team WHERE user_id = 1), 2);
CALL anil_eq('seed: one project can have two teams', (SELECT COUNT(*) FROM team_project WHERE project_id = 2), 2);

-- Another organization makes every cross-tenant case a real, existing FK target.
CALL sp_customer_create(NULL, 'organization', 'Diğer Organizasyon', @other_org);
INSERT INTO team (team_id, organization_id, name) VALUES (10, @other_org, 'Platform');
INSERT INTO account (account_type, email) VALUES ('org_user', 'other-member@example.com');
INSERT INTO org_user (user_id, organization_id, account_id, full_name, role)
  VALUES (10, @other_org, LAST_INSERT_ID(), 'Diğer Üye', 'viewer');
-- Spare, unlinked accounts: subtype tests below fail only on the constraint they name.
INSERT INTO account (account_type, email) VALUES ('individual', 'spare-individual@example.com');
SET @spare_individual = LAST_INSERT_ID();
INSERT INTO account (account_type, email) VALUES ('org_user', 'spare-member@example.com');
SET @spare_member = LAST_INSERT_ID();
INSERT INTO project (project_id, customer_id, name) VALUES (10, @other_org, 'other-project');
CALL anil_eq('valid: team name can repeat in a different organization', (SELECT COUNT(*) FROM team WHERE name = 'Platform'), 2);
CALL anil_error('login email is unique across organizations',
  "INSERT INTO account (account_type, email) VALUES ('org_user', 'deniz@workspace.example')", 1062);

CALL anil_error('duplicate membership', 'INSERT INTO org_user_team VALUES (1, 1, 1)', 1062);
CALL anil_error('cross-org member, organization of user', 'INSERT INTO org_user_team VALUES (1, 10, 1)', 1452);
CALL anil_error('cross-org member, organization of team', CONCAT('INSERT INTO org_user_team VALUES (1, 10, ', @other_org, ')'), 1452);
CALL anil_error('membership requires organization', 'INSERT INTO org_user_team VALUES (2, 2, NULL)', 1048);
CALL anil_error('membership needs an existing member', 'INSERT INTO org_user_team VALUES (999, 1, 1)', 1452);
CALL anil_error('membership needs an existing team', 'INSERT INTO org_user_team VALUES (1, 999, 1)', 1452);
CALL anil_error('duplicate team-project link', 'INSERT INTO team_project VALUES (1, 1, 1)', 1062);
CALL anil_error('cross-org project, organization of team', 'INSERT INTO team_project VALUES (1, 10, 1)', 1452);
CALL anil_error('cross-org project, organization of project', CONCAT('INSERT INTO team_project VALUES (1, 10, ', @other_org, ')'), 1452);
CALL anil_error('team cannot access individual project', 'INSERT INTO team_project VALUES (1, 3, 1)', 1452);
CALL anil_error('individual customer cannot act as organization', 'INSERT INTO team_project VALUES (1, 3, 2)', 1452);
CALL anil_error('team-project requires organization', 'INSERT INTO team_project VALUES (2, 1, NULL)', 1048);
CALL anil_error('team-project needs an existing project', 'INSERT INTO team_project VALUES (1, 999, 1)', 1452);
CALL anil_error('membership update cannot cross organizations', 'UPDATE org_user_team SET team_id = 10 WHERE user_id = 2 AND team_id = 1', 1452);
CALL anil_error('team-project update cannot cross organizations', 'UPDATE team_project SET project_id = 10 WHERE team_id = 1 AND project_id = 1', 1452);
CALL anil_error('linked member organization is fixed', CONCAT('UPDATE org_user SET organization_id = ', @other_org, ' WHERE user_id = 2'), 1451);
CALL anil_error('linked team organization is fixed', CONCAT('UPDATE team SET organization_id = ', @other_org, ' WHERE team_id = 2'), 1451);
CALL anil_error('linked project customer is fixed', 'UPDATE project SET customer_id = 2 WHERE project_id = 1', 45203);
CALL anil_error('unlinked individual project customer is also fixed', 'UPDATE project SET customer_id = 1 WHERE project_id = 3', 45203);
UPDATE project SET name = 'renamed-personal-sandbox' WHERE project_id = 3;
CALL anil_eq('project name can still change', (SELECT name FROM project WHERE project_id = 3), 'renamed-personal-sandbox');

CALL anil_error('customer cannot have two subtypes (organization)',
  "INSERT INTO individual_user (customer_id, account_id, full_name) VALUES (1, @spare_individual, 'Wrong type')", 1452);
CALL anil_error('customer cannot have two subtypes (individual)',
  "INSERT INTO organization (customer_id, org_name) VALUES (2, 'Wrong type')", 1452);
CALL anil_error('cannot forge individual discriminator',
  "INSERT INTO individual_user (customer_id, customer_type, account_id, full_name) VALUES (1, 'organization', @spare_individual, 'Wrong type')", 3819);
CALL anil_error('account type must match its subtype',
  "INSERT INTO org_user (organization_id, account_id, full_name) VALUES (1, @spare_individual, 'Wrong type')", 1452);
CALL anil_error('account cannot change type under a subtype',
  "UPDATE account SET account_type = 'provider' WHERE email = 'user@example.com'", 1451);
CALL anil_error('cannot forge organization discriminator',
  "INSERT INTO organization (customer_id, customer_type, org_name) VALUES (2, 'individual', 'Wrong type')", 3819);
CALL anil_error('cannot change customer type with a subtype', "UPDATE customer SET customer_type = 'individual' WHERE customer_id = 1", 1451);
CALL anil_error('orphan individual rejected', "INSERT INTO individual_user (customer_id, account_id, full_name) VALUES (999, @spare_individual, 'Orphan')", 1452);
CALL anil_error('orphan organization rejected', "INSERT INTO organization (customer_id, org_name) VALUES (999, 'Orphan')", 1452);
CALL anil_error('duplicate login email is case-insensitive (procedure)',
  "CALL sp_customer_create('USER@example.com', 'individual', 'Duplicate', @ignored_id)", 45204);
CALL anil_error('duplicate login email is case-insensitive (direct)',
  "INSERT INTO account (account_type, email) VALUES ('org_user', 'DENIZ@workspace.example')", 1062);
CALL anil_error('duplicate team name within organization', "INSERT INTO team (organization_id, name) VALUES (1, 'Platform')", 1062);
CALL anil_error('individual cannot have organization members',
  "INSERT INTO org_user (organization_id, account_id, full_name) VALUES (2, @spare_member, 'Wrong')", 1452);
CALL anil_error('individual cannot own team', "INSERT INTO team (organization_id, name) VALUES (2, 'Wrong')", 1452);
CALL anil_error('project requires customer', "INSERT INTO project (customer_id, name) VALUES (NULL, 'Wrong')", 1048);
CALL anil_error('project requires existing customer', "INSERT INTO project (customer_id, name) VALUES (999, 'Wrong')", 1452);
CALL anil_error('invalid role', "UPDATE org_user SET role = 'owner' WHERE user_id = 1", 3819);
CALL anil_error('noncanonical role', "UPDATE org_user SET role = 'ADMIN' WHERE user_id = 1", 3819);
CALL anil_error('empty team name', "INSERT INTO team (organization_id, name) VALUES (1, '  ')", 3819);
CALL anil_error('empty project name', "INSERT INTO project (customer_id, name) VALUES (1, '  ')", 3819);
CALL anil_error('empty individual name', "UPDATE individual_user SET full_name = '  ' WHERE customer_id = 2", 3819);
CALL anil_error('empty organization name', "UPDATE organization SET org_name = '' WHERE customer_id = 1", 3819);
CALL anil_error('unknown customer type', "CALL sp_customer_create('invalid@example.com', 'company', 'Invalid', @ignored_id)", 45201);
CALL anil_error('noncanonical customer type', "CALL sp_customer_create('invalid@example.com', 'INDIVIDUAL', 'Invalid', @ignored_id)", 45201);
CALL anil_error('null customer type', "CALL sp_customer_create('invalid@example.com', NULL, 'Invalid', @ignored_id)", 45201);
CALL anil_error('null customer email', "CALL sp_customer_create(NULL, 'individual', 'Invalid', @ignored_id)", 45201);
CALL anil_error('blank customer email', "CALL sp_customer_create('  ', 'individual', 'Invalid', @ignored_id)", 45201);
CALL anil_error('null customer name', "CALL sp_customer_create('invalid@example.com', 'individual', NULL, @ignored_id)", 45201);
CALL anil_error('blank customer name', "CALL sp_customer_create('invalid@example.com', 'individual', '  ', @ignored_id)", 45201);
CALL anil_error('organization has no email of its own', "CALL sp_customer_create('invalid@example.com', 'organization', 'Invalid', @ignored_id)", 45201);
CALL anil_eq('failed calls leave no account', (SELECT COUNT(*) FROM account WHERE email = 'invalid@example.com'), 0);

CALL sp_customer_create('  trim@example.com  ', 'individual', '  İpek Ünal  ', @trimmed_id);
CALL anil_eq('procedure returns customer identity', @trimmed_id IS NOT NULL, 1);
CALL anil_eq('procedure trims email', (SELECT a.email FROM individual_user i JOIN account a USING (account_id)
  WHERE i.customer_id = @trimmed_id), 'trim@example.com');
CALL anil_eq('procedure preserves Turkish text and trims name',
  (SELECT full_name FROM individual_user WHERE customer_id = @trimmed_id), 'İpek Ünal');

-- Force failure AFTER the parent insert; validating arguments alone cannot prove rollback.
DELIMITER $$
CREATE TRIGGER anil_fail_subtype BEFORE INSERT ON individual_user FOR EACH ROW
BEGIN
  IF NEW.full_name = 'ANIL_TEST_ROLLBACK' THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45999, MESSAGE_TEXT = 'Injected subtype failure';
  END IF;
END$$
DELIMITER ;
CALL anil_error('subtype failure rolls back parent',
  "CALL sp_customer_create('rollback@example.com', 'individual', 'ANIL_TEST_ROLLBACK', @ignored_id)", 45999);
CALL anil_eq('account removed by rollback', (SELECT COUNT(*) FROM account WHERE email = 'rollback@example.com'), 0);
CALL anil_eq('parent removed by rollback', (SELECT COUNT(*) FROM customer c LEFT JOIN individual_user i USING (customer_id)
  LEFT JOIN organization o USING (customer_id) WHERE i.customer_id IS NULL AND o.customer_id IS NULL), 0);
DROP TRIGGER anil_fail_subtype;

-- Nested calls must neither implicitly commit nor roll back the caller's pending work.
START TRANSACTION;
INSERT INTO project (project_id, customer_id, name) VALUES (900, 2, 'pending-caller-project');
CALL anil_error('reject nested transaction', "CALL sp_customer_create('nested@example.com', 'individual', 'Nested', @ignored_id)", 1568);
CALL anil_eq('caller write survives rejected call', (SELECT COUNT(*) FROM project WHERE project_id = 900), 1);
ROLLBACK;
CALL anil_eq('caller can still roll back', (SELECT COUNT(*) FROM project WHERE project_id = 900), 0);
CALL anil_eq('nested call created nothing', (SELECT COUNT(*) FROM account WHERE email = 'nested@example.com'), 0);

CALL anil_error('customer deletion is restricted', 'DELETE FROM customer WHERE customer_id = 1', 1451);
CALL anil_error('team with links cannot be deleted', 'DELETE FROM team WHERE team_id = 1', 1451);
CALL anil_error('project with team links cannot be deleted', 'DELETE FROM project WHERE project_id = 1', 1451);
CALL anil_eq('all customers have exactly one matching subtype',
  (SELECT COUNT(*) FROM customer c LEFT JOIN individual_user i USING (customer_id)
   LEFT JOIN organization o USING (customer_id)
   WHERE (i.customer_id IS NOT NULL) + (o.customer_id IS NOT NULL) <> 1
     OR (c.customer_type = 'individual') <> (i.customer_id IS NOT NULL)), 0);

SELECT line FROM anil_results ORDER BY seq;
DROP PROCEDURE anil_eq;
DROP PROCEDURE anil_error;
DROP TEMPORARY TABLE anil_results;
