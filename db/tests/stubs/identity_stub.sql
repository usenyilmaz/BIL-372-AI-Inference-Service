-- YALNIZCA TEST: Anıl'ın 10_identity.sql dosyası henüz boşken Ural'ın dosyalarını kurabilmek için asgari project.
-- Gerçek kurulumda çalıştırılmaz; run_ural.mjs bunu yalnızca project tablosu yoksa uygular.
CREATE TABLE customer (
  customer_id   BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  customer_type VARCHAR(16) NOT NULL DEFAULT 'organization'
) ENGINE=InnoDB;
-- api_key_owner.owner_user_id (B11) için asgari üye tablosu.
CREATE TABLE org_user (
  user_id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  organization_id BIGINT UNSIGNED NOT NULL
) ENGINE=InnoDB;
CREATE TABLE project (
  project_id  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  customer_id BIGINT UNSIGNED NOT NULL,
  name        VARCHAR(120) NOT NULL,
  CONSTRAINT fk_stub_project_customer FOREIGN KEY (customer_id) REFERENCES customer (customer_id)
) ENGINE=InnoDB;
INSERT INTO customer (customer_id) VALUES (1), (2);
INSERT INTO project (project_id, customer_id, name) VALUES (1, 1, 'inference'), (2, 2, 'research');
