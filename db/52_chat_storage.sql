-- Account-level consent. Content is encrypted in the API before any database write.
ALTER TABLE account
  ADD chat_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD chat_retention_days SMALLINT UNSIGNED NOT NULL DEFAULT 30,
  ADD chat_revision BIGINT UNSIGNED NOT NULL DEFAULT 0,
  ADD CONSTRAINT chk_chat_days CHECK (chat_retention_days BETWEEN 1 AND 365);

CREATE TABLE chat_session (
  account_id BIGINT UNSIGNED NOT NULL,
  session_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  project_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (account_id, session_id),
  FOREIGN KEY (account_id) REFERENCES account(account_id) ON DELETE CASCADE,
  FOREIGN KEY (project_id) REFERENCES project(project_id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE chat_message (
  request_id BIGINT UNSIGNED NOT NULL,
  role ENUM('user','assistant') NOT NULL,
  account_id BIGINT UNSIGNED NOT NULL,
  session_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  content_encrypted MEDIUMTEXT NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  PRIMARY KEY (request_id, role),
  INDEX ix_chat_history (account_id, session_id, created_at),
  FOREIGN KEY (account_id, session_id) REFERENCES chat_session(account_id, session_id) ON DELETE CASCADE,
  FOREIGN KEY (request_id) REFERENCES inference_request(request_id) ON DELETE CASCADE
) ENGINE=InnoDB;

DELIMITER $$
CREATE TRIGGER trg_account_clear_chats AFTER UPDATE ON account FOR EACH ROW
BEGIN
  IF (NEW.disabled_at IS NOT NULL AND OLD.disabled_at IS NULL) OR (OLD.chat_enabled AND NOT NEW.chat_enabled) THEN
    DELETE FROM chat_session WHERE account_id=NEW.account_id;
  END IF;
END$$
DELIMITER ;
