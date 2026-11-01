-- YALNIZCA TEST: Yavuz'un 30_billing.sql dosyası henüz boşken inference_request FK'sı için asgari invoice.
-- Gerçek kurulumda çalıştırılmaz; run_ural.mjs bunu yalnızca invoice tablosu yoksa uygular.
CREATE TABLE invoice (
  invoice_id  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  customer_id BIGINT UNSIGNED NOT NULL,
  CONSTRAINT fk_stub_invoice_customer FOREIGN KEY (customer_id) REFERENCES customer (customer_id)
) ENGINE=InnoDB;
INSERT INTO invoice (invoice_id, customer_id) VALUES (1, 1);
