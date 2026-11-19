-- 00_database.sql — sahibi: Anıl Serdar Ünal
-- Veritabanı, ortak karakter kümesi ve oturum ayarları (MySQL 8.4, InnoDB, utf8mb4 / utf8mb4_0900_ai_ci).
-- Uygulama bağlantıları UTC ve katı SQL modu kullanır. Ortak sözleşme: docs/mysql-is-dagilimi.md.
-- mysql istemcisinde seçili veritabanını kullanır; seçili değilse ukus oluşturulur.
-- Test çalıştırıcılarının seçtiği ayrı veritabanından çıkılmaz. Veri/tablo silinmez.
-- Seçili şema yoksa bu dosyadan SONRA, 10'dan ÖNCE USE ukus çalıştırın.
-- Var olan şemanın varsayılan karşılaştırma düzeni değiştirilmez; tüm tablolar düzeni açıkça belirtir.
SET @ukus_database = COALESCE(DATABASE(), 'ukus');
SET @ukus_quoted_database = CONCAT('`', REPLACE(@ukus_database, '`', '``'), '`');
SET @ukus_database_sql = CONCAT('CREATE DATABASE IF NOT EXISTS ', @ukus_quoted_database,
  ' CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci');
PREPARE ukus_database_statement FROM @ukus_database_sql;
EXECUTE ukus_database_statement;
DEALLOCATE PREPARE ukus_database_statement;

-- Bunlar oturum ayarıdır: bağlantı havuzunun HER yeni bağlantısında da uygulanmalıdır.
SET NAMES utf8mb4 COLLATE utf8mb4_0900_ai_ci;
SET SESSION time_zone = '+00:00';
SET SESSION sql_mode = 'ONLY_FULL_GROUP_BY,STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION';
SET SESSION default_storage_engine = 'InnoDB';
SET SESSION foreign_key_checks = 1;
