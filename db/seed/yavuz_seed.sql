-- yavuz_seed.sql — sahibi: Yavuz Selim Oktar. anil_seed.sql ve ural_seed.sql'den SONRA, testlerden ÖNCE çalışır.
-- Beklenti: customer 1 = kurumsal (UKUŞ Workspace), customer 2 = bireysel (anil_seed); request 1 = customer 1'in
-- Ağustos 2026 isteği (ural_seed). Arayüzdeki src/data/billing.js ile aynı abonelik ve indirimler.
-- Geçmiş tarihli abonelikler doğrudan eklenir (yordamlar "şimdi" kullanır); fatura ve ödeme yordamla oluşturulur.
-- Ural'ın testleri invoice_id = 1'in customer 1'in Ağustos faturası olmasını bekler (ural_tests.sql "fatura" bölümü).

INSERT INTO discount (discount_id, name, rate, valid_from, valid_to) VALUES
  (1, 'Öğrenci indirimi', 10.00, '2026-06-30 21:00:00.000000', NULL),
  (2, 'Lansman indirimi', 5.00, '2026-06-30 21:00:00.000000', '2026-09-30 21:00:00.000000'),
  (3, 'Akademik ortaklık', 15.00, '2026-06-30 21:00:00.000000', NULL),
  (4, 'Hacim indirimi', 80.00, '2026-06-30 21:00:00.000000', NULL);

-- Kurumsal müşteri Eylül başında Developer'dan Team'e geçti; bireysel müşteri Ağustos'tan beri Developer.
INSERT INTO subscription (subscription_id, customer_id, plan, started_at, ended_at) VALUES
  (1, 1, 'Developer', '2026-06-30 21:00:00.000000', '2026-08-31 21:00:00.000000'),
  (2, 1, 'Team', '2026-08-31 21:00:00.000000', NULL),
  (3, 2, 'Developer', '2026-07-31 21:00:00.000000', NULL);

INSERT INTO subscription_discount (subscription_id, discount_id) VALUES
  (1, 2), (2, 1), (2, 2), (3, 1);

-- Ağustos faturası: request 1'i bağlar; dönem başında abonelik 1 + lansman %5 geçerlidir.
CALL sp_invoice_generate(1, '2026-08', @yavuz_seed_invoice, @yavuz_seed_outcome);
SET @yavuz_seed_total = (SELECT total FROM invoice WHERE invoice_id = @yavuz_seed_invoice);
CALL sp_payment_record(@yavuz_seed_invoice, @yavuz_seed_total, 'saved', 'ref_seed_2026-08_org',
  @yavuz_seed_payment, @yavuz_seed_payment_status, @yavuz_seed_invoice_status, @yavuz_seed_replayed);

-- Kurulum yanlış giderse sessizce devam etmek yerine dur: Ural'ın testleri bu faturaya dayanır.
DELIMITER $$
CREATE PROCEDURE sp_seed_yavuz_check()
BEGIN
  IF NOT (@yavuz_seed_invoice <=> 1 AND @yavuz_seed_outcome <=> 'created' AND @yavuz_seed_invoice_status <=> 'paid'
          AND (SELECT invoice_id FROM inference_request WHERE request_id = 1) <=> 1) THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 45301, MESSAGE_TEXT = 'BILLING_SEED_FAILED: expected paid invoice 1 for request 1';
  END IF;
END$$
DELIMITER ;
CALL sp_seed_yavuz_check();
DROP PROCEDURE sp_seed_yavuz_check;
