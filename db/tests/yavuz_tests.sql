-- yavuz_tests.sql — sahibi: Yavuz Selim Oktar. Tek bağlantıdan olumlu/olumsuz sorgular.
-- yavuz_seed.sql ve ural_tests.sql'den sonra, atılabilir bir veritabanında çalışır; veri değiştirir.
-- Çıktı "PASS|ad" ve "FAIL|ad|gerçek|beklenen" satırlarıdır. Eşzamanlılık: run_yavuz.mjs.

DROP TEMPORARY TABLE IF EXISTS t_result;
CREATE TEMPORARY TABLE t_result (seq INT AUTO_INCREMENT PRIMARY KEY, line VARCHAR(400));

DROP PROCEDURE IF EXISTS t_eq;
DROP PROCEDURE IF EXISTS t_capture;
DROP PROCEDURE IF EXISTS t_err;

DELIMITER $$

CREATE PROCEDURE t_eq(IN p_name VARCHAR(120), IN p_actual VARCHAR(120), IN p_expected VARCHAR(120))
BEGIN
  INSERT INTO t_result (line) VALUES (IF(p_actual <=> p_expected,
    CONCAT('PASS|', p_name),
    CONCAT('FAIL|', p_name, '|', COALESCE(p_actual, 'NULL'), '|', COALESCE(p_expected, 'NULL'))));
END$$

-- Deyimi çalıştırır, MySQL hata numarasını @t_errno'ya yazar (hata yoksa 0). t_result'a yazmaz:
-- transaction testinde ROLLBACK geçici tablodaki sonucu da silerdi.
CREATE PROCEDURE t_capture(IN p_stmt TEXT)
BEGIN
  SET @t_errno = 0;
  BEGIN
    DECLARE EXIT HANDLER FOR SQLEXCEPTION
      GET DIAGNOSTICS CONDITION 1 @t_errno = MYSQL_ERRNO;
    SET @t_stmt = p_stmt;
    PREPARE t_s FROM @t_stmt;
    EXECUTE t_s;
    DEALLOCATE PREPARE t_s;
  END;
END$$

-- Deyimin verilen MySQL hata numarasıyla reddedildiğini doğrular.
CREATE PROCEDURE t_err(IN p_name VARCHAR(120), IN p_stmt TEXT, IN p_errno INT)
BEGIN
  CALL t_capture(p_stmt);
  CALL t_eq(p_name, CAST(@t_errno AS CHAR), CAST(p_errno AS CHAR));
END$$

DELIMITER ;

-- ---- Yapı ----
CALL t_eq('yapi: bes tablo InnoDB ve utf8mb4_0900_ai_ci',
  (SELECT CAST(COUNT(*) AS CHAR) FROM information_schema.tables
   WHERE table_schema = DATABASE() AND engine = 'InnoDB' AND table_collation = 'utf8mb4_0900_ai_ci'
     AND table_name IN ('subscription', 'discount', 'subscription_discount', 'invoice', 'payment')), '5');
CALL t_eq('yapi: adlandirilmis CHECK sayisi',
  (SELECT CAST(COUNT(*) AS CHAR) FROM information_schema.table_constraints
   WHERE table_schema = DATABASE() AND constraint_type = 'CHECK'
     AND table_name IN ('subscription', 'discount', 'subscription_discount', 'invoice', 'payment')), '15');
CALL t_eq('yapi: adlandirilmis FK sayisi',
  (SELECT CAST(COUNT(*) AS CHAR) FROM information_schema.table_constraints
   WHERE table_schema = DATABASE() AND constraint_type = 'FOREIGN KEY'
     AND table_name IN ('subscription', 'discount', 'subscription_discount', 'invoice', 'payment')), '5');
CALL t_eq('yapi: otomatik ad uretilmis kisit yok',
  (SELECT CAST(COUNT(*) AS CHAR) FROM information_schema.table_constraints
   WHERE table_schema = DATABASE() AND constraint_name REGEXP '_(chk|ibfk)_[0-9]+$'
     AND table_name IN ('subscription', 'discount', 'subscription_discount', 'invoice', 'payment')), '0');
CALL t_eq('yapi: tutar DECIMAL(20,8)',
  (SELECT column_type FROM information_schema.columns WHERE table_schema = DATABASE()
   AND table_name = 'invoice' AND column_name = 'total'), 'decimal(20,8)');
CALL t_eq('yapi: oran DECIMAL(5,2)',
  (SELECT column_type FROM information_schema.columns WHERE table_schema = DATABASE()
   AND table_name = 'discount' AND column_name = 'rate'), 'decimal(5,2)');

-- ---- Dönem sınırları ----
CALL t_eq('donem: Ekim baslangici UTC', CAST(fn_billing_period_start('2026-10') AS CHAR), '2026-09-30 21:00:00.000000');
CALL t_eq('donem: Ekim bitisi UTC (31 gun)', CAST(fn_billing_period_end('2026-10') AS CHAR), '2026-10-31 21:00:00.000000');
CALL t_eq('donem: Subat bitisi', CAST(fn_billing_period_end('2026-02') AS CHAR), '2026-02-28 21:00:00.000000');
CALL t_eq('donem: Aralik -> Ocak', CAST(fn_billing_period_end('2026-12') AS CHAR), '2026-12-31 21:00:00.000000');
CALL t_err('donem: gecersiz ay', "SELECT fn_billing_period_start('2026-13')", 45301);

-- ---- Seed faturası (Ağustos) ----
CALL t_eq('seed: Agustos faturasi', (SELECT CONCAT_WS('/', i.customer_id, i.period, i.subtotal, i.discount_rate, i.discount_amount, i.total, b.status)
  FROM invoice i JOIN v_invoice_balance b USING (invoice_id) WHERE i.invoice_id = 1), '1/2026-08/0.01075248/5.00/0.00053762/0.01021486/paid');
CALL t_eq('seed: istek 1 faturaya bagli', (SELECT CAST(invoice_id AS CHAR) FROM inference_request WHERE request_id = 1), '1');

-- ---- Fatura kesme ----
-- Eylül'ün son mikrosaniyesi, Ekim'in ilk anı, Ekim'in son mikrosaniyesi ve Kasım'ın ilk anı.
INSERT INTO inference_request (idempotency_key, key_id, price_id, status, input_tokens, output_tokens, cache_hit_tokens, cost,
  max_instances_at_request, served_by, local_model, created_at, last_heartbeat_at, finished_at) VALUES
  ('y-sep-last', 1, 1, 'success', 1000, 500, 0, fn_inference_cost(1000, 500, 0, 3.6, 18, 0.36), 4, 'local', 'm',
   '2026-09-30 20:59:59.999999', '2026-09-30 20:59:59.999999', '2026-09-30 21:00:01.000000');
SET @r_sep_last = LAST_INSERT_ID();
INSERT INTO inference_request (idempotency_key, key_id, price_id, status, input_tokens, output_tokens, cache_hit_tokens, cost,
  max_instances_at_request, served_by, local_model, created_at, last_heartbeat_at, finished_at) VALUES
  ('y-oct-first', 1, 2, 'success', 1000, 500, 0, fn_inference_cost(1000, 500, 0, 3, 15, 0.3), 4, 'local', 'm',
   '2026-09-30 21:00:00.000000', '2026-09-30 21:00:00.000000', '2026-09-30 21:00:01.000000');
SET @r_oct_first = LAST_INSERT_ID();
INSERT INTO inference_request (idempotency_key, key_id, price_id, status, input_tokens, output_tokens, cache_hit_tokens, cost,
  max_instances_at_request, served_by, local_model, created_at, last_heartbeat_at, finished_at) VALUES
  ('y-oct-last', 1, 2, 'success', 1000, 500, 0, fn_inference_cost(1000, 500, 0, 3, 15, 0.3), 4, 'local', 'm',
   '2026-10-31 20:59:59.999999', '2026-10-31 20:59:59.999999', '2026-10-31 21:00:01.000000');
SET @r_oct_last = LAST_INSERT_ID();
INSERT INTO inference_request (idempotency_key, key_id, price_id, status, input_tokens, output_tokens, cache_hit_tokens, cost,
  max_instances_at_request, served_by, local_model, created_at, last_heartbeat_at, finished_at) VALUES
  ('y-nov-first', 1, 2, 'success', 1000, 500, 0, fn_inference_cost(1000, 500, 0, 3, 15, 0.3), 4, 'local', 'm',
   '2026-10-31 21:00:00.000000', '2026-10-31 21:00:00.000000', '2026-10-31 21:00:01.000000');
SET @r_nov_first = LAST_INSERT_ID();
-- Ekim'de başlamış, hâlâ çalışan istek.
INSERT INTO inference_request (idempotency_key, key_id, price_id, status, max_instances_at_request,
  served_by, local_model, created_at, last_heartbeat_at) VALUES
  ('y-oct-running', 1, 2, 'running', 4, 'local', 'm', '2026-10-15 10:00:00.000000', '2026-10-15 10:00:00.000000');
SET @r_oct_running = LAST_INSERT_ID();

-- Eylül: request 2 (ural_seed) + Eylül'ün son mikrosaniyesi. Dönem başında abonelik 2: öğrenci %10 + lansman %5.
CALL sp_invoice_generate(1, '2026-09', @inv_sep, @out_sep);
CALL t_eq('fatura: Eylul kesildi', @out_sep, 'created');
CALL t_eq('fatura: Eylul tutarlari', (SELECT CONCAT_WS('/', i.subtotal, i.discount_rate, i.discount_amount, i.total, b.status)
  FROM invoice i JOIN v_invoice_balance b USING (invoice_id) WHERE i.invoice_id = @inv_sep), '0.01386000/15.00/0.00207900/0.01178100/open');
CALL t_eq('fatura: Eylul istekleri', (SELECT GROUP_CONCAT(request_id ORDER BY request_id) FROM inference_request WHERE invoice_id = @inv_sep),
  CONCAT('2,', @r_sep_last));
CALL sp_invoice_generate(1, '2026-09', @inv_sep_again, @out_sep_again);
CALL t_eq('fatura: tekrar cagri ayni faturayi dondurur', CONCAT(@out_sep_again, '/', @inv_sep_again = @inv_sep), 'existing/1');
CALL t_eq('fatura: tekrar cagri ikinci fatura acmaz',
  (SELECT CAST(COUNT(*) AS CHAR) FROM invoice WHERE customer_id = 1 AND period = '2026-09'), '1');

CALL t_err('fatura: calisan istek varken kesilmez', 'CALL sp_invoice_generate(1, ''2026-10'', @x, @y)', 45309);
CALL sp_inference_finish(@r_oct_running, 'cancelled', 0, 0, 0, NULL, @fo, @fs, @fc);

-- Ekim: yalnızca Ekim'in ilk ve son anı. Dönem başında lansman bitmiştir (valid_to hariç): yalnızca öğrenci %10.
CALL sp_invoice_generate(1, '2026-10', @inv_oct, @out_oct);
CALL t_eq('fatura: Ekim kesildi', @out_oct, 'created');
CALL t_eq('fatura: Ekim tutarlari', (SELECT CONCAT_WS('/', subtotal, discount_rate, discount_amount, total)
  FROM invoice WHERE invoice_id = @inv_oct), '0.02100000/10.00/0.00210000/0.01890000');
CALL t_eq('fatura: sinirdaki istekler dogru donemde', (SELECT GROUP_CONCAT(request_id ORDER BY request_id) FROM inference_request
  WHERE invoice_id = @inv_oct), CONCAT(@r_oct_first, ',', @r_oct_last));
CALL t_eq('fatura: donem sonu ani sonraki doneme ait', (SELECT COALESCE(CAST(invoice_id AS CHAR), 'NULL')
  FROM inference_request WHERE request_id = @r_nov_first), 'NULL');
CALL t_eq('fatura: iptal istek baglanmaz', (SELECT COALESCE(CAST(invoice_id AS CHAR), 'NULL')
  FROM inference_request WHERE request_id = @r_oct_running), 'NULL');

CALL sp_invoice_generate(1, '2026-06', @inv_empty, @out_empty);
CALL t_eq('fatura: istek yoksa kesilmez', CONCAT(@out_empty, '/', COALESCE(@inv_empty, 'NULL')), 'empty/NULL');
CALL t_err('fatura: kapanmamis donem', 'CALL sp_invoice_generate(1, ''2099-01'', @x, @y)', 45307);
CALL t_err('fatura: gecersiz donem', 'CALL sp_invoice_generate(1, ''2026-1'', @x, @y)', 45301);
CALL t_err('fatura: olmayan musteri', 'CALL sp_invoice_generate(999, ''2026-09'', @x, @y)', 45302);

-- Müşteri ve dönem eşleşmesi: bireysel müşterinin (customer 2, project 3) Ekim isteği.
INSERT INTO api_key (project_id, label, key_hash, key_hint) VALUES (3, 'yavuz-test', SHA2('yavuz-test-key', 256), 'yt01');
SET @k_individual = LAST_INSERT_ID();
INSERT INTO inference_request (idempotency_key, key_id, price_id, status, input_tokens, output_tokens, cache_hit_tokens, cost,
  max_instances_at_request, served_by, local_model, created_at, last_heartbeat_at, finished_at) VALUES
  ('y-ind-oct', @k_individual, 2, 'success', 1000, 500, 0, fn_inference_cost(1000, 500, 0, 3, 15, 0.3), 4, 'local', 'm',
   '2026-10-10 10:00:00.000000', '2026-10-10 10:00:00.000000', '2026-10-10 10:00:01.000000');
SET @r_individual = LAST_INSERT_ID();
CALL t_err('eslesme: baska musterinin faturasi',
  CONCAT('UPDATE inference_request SET invoice_id = ', @inv_oct, ' WHERE request_id = ', @r_individual), 45313);
CALL t_err('eslesme: baska donemin faturasi',
  CONCAT('UPDATE inference_request SET invoice_id = ', @inv_oct, ' WHERE request_id = ', @r_nov_first), 45313);
CALL t_err('eslesme: faturali istek baska faturaya tasinamaz',
  CONCAT('UPDATE inference_request SET invoice_id = ', @inv_sep, ' WHERE request_id = 1'), 45314);
CALL t_err('eslesme: faturali istek faturadan cikarilamaz', 'UPDATE inference_request SET invoice_id = NULL WHERE request_id = 1', 45314);
CALL sp_invoice_generate(2, '2026-10', @inv_ind, @out_ind);
CALL t_eq('on odeme: bireysel musteriye kullanim faturasi kesilmez', CONCAT(@out_ind, '/', COALESCE(@inv_ind, 'NULL')), 'prepaid/NULL');
CALL t_eq('on odeme: bireysel istek faturaya baglanmaz', (SELECT COALESCE(CAST(invoice_id AS CHAR), 'NULL')
  FROM inference_request WHERE request_id = @r_individual), 'NULL');
CALL t_eq('on odeme: Ekim icin tek kullanim faturasi', (SELECT CAST(COUNT(*) AS CHAR) FROM invoice WHERE period = '2026-10'), '1');

CALL t_err('degismezlik: fatura tutari', CONCAT('UPDATE invoice SET discount_rate = 0 WHERE invoice_id = ', @inv_oct), 45312);
CALL t_err('degismezlik: fatura silinmez', CONCAT('DELETE FROM invoice WHERE invoice_id = ', @inv_oct), 45312);

-- ---- Ödeme ----
CALL t_err('odeme: odenmis fatura', 'CALL sp_payment_record(1, 0.00000001, ''saved'', FALSE, ''ref_y_paid'', @a, @b, @c, @d)', 45310);
CALL sp_payment_record(@inv_oct, 0.01, 'saved', FALSE, 'ref_y_1', @p1, @p1s, @p1i, @p1r);
CALL t_eq('odeme: kismi odeme', CONCAT_WS('/', @p1s, @p1i, @p1r), 'success/partial/0');
CALL sp_payment_record(@inv_oct, 0.01, 'saved', FALSE, 'ref_y_1', @p1b, @p1bs, @p1bi, @p1br);
CALL t_eq('odeme: ayni referans tekrar islenmez', CONCAT_WS('/', @p1b = @p1, @p1br,
  (SELECT COUNT(*) FROM payment WHERE reference = 'ref_y_1')), '1/1/1');
CALL t_err('odeme: ayni referans farkli tutar', CONCAT('CALL sp_payment_record(', @inv_oct, ', 0.02, ''saved'', FALSE, ''ref_y_1'', @a, @b, @c, @d)'), 45311);
CALL t_err('odeme: buyuk/kucuk harf ayri referans', CONCAT('CALL sp_payment_record(', @inv_oct, ', 0.02, ''saved'', FALSE, ''REF_Y_1'', @a, @b, @c, @d)'), 45310);
CALL t_err('odeme: fazla odeme', CONCAT('CALL sp_payment_record(', @inv_oct, ', 0.01, ''saved'', FALSE, ''ref_y_2'', @a, @b, @c, @d)'), 45310);
CALL sp_payment_record(@inv_oct, 0.0089, 'saved', TRUE, 'ref_y_3', @p3, @p3s, @p3i, @p3r);
CALL t_eq('odeme: basarisiz odeme toplami artirmaz', CONCAT_WS('/', @p3s, @p3i), 'failed/partial');
CALL sp_payment_record(@inv_oct, 0.0089, 'transfer', FALSE, 'ref_y_4', @p4, @p4s, @p4i, @p4r);
CALL t_eq('odeme: kalan odenince fatura odendi', CONCAT_WS('/', @p4s, @p4i,
  (SELECT status FROM v_invoice_balance WHERE invoice_id = @inv_oct)), 'success/paid/paid');
CALL t_err('odeme: fail artik bir yontem degil', CONCAT('CALL sp_payment_record(', @inv_sep, ', 0.001, ''fail'', FALSE, ''ref_y_fail'', @a, @b, @c, @d)'), 45301);
CALL t_err('odeme: dogrudan fail yontemi', CONCAT('INSERT INTO payment (invoice_id, amount, method, reference, status) VALUES (',
  @inv_sep, ', 0.001, ''fail'', ''ref_y_direct_fail'', ''failed'')'), 3819);
CALL t_eq('odeme: yontem ve sonuc bagimsiz', (SELECT CONCAT_WS('/', method, status) FROM payment WHERE reference = 'ref_y_3'), 'saved/failed');
CALL t_eq('odeme: basarili odemeler toplami = fatura', (SELECT CAST(SUM(amount) = (SELECT total FROM invoice WHERE invoice_id = @inv_oct) AS CHAR)
  FROM payment WHERE invoice_id = @inv_oct AND status = 'success'), '1');
CALL t_err('odeme: gecersiz yontem', CONCAT('CALL sp_payment_record(', @inv_sep, ', 0.001, ''card'', FALSE, ''ref_y_5'', @a, @b, @c, @d)'), 45301);
CALL t_err('odeme: sifir tutar', CONCAT('CALL sp_payment_record(', @inv_sep, ', 0, ''saved'', FALSE, ''ref_y_6'', @a, @b, @c, @d)'), 45301);
CALL t_err('odeme: olmayan fatura', 'CALL sp_payment_record(999, 1, ''saved'', FALSE, ''ref_y_7'', @a, @b, @c, @d)', 45308);
CALL t_err('odeme: dogrudan fazla odeme', CONCAT('INSERT INTO payment (invoice_id, amount, method, reference, status) VALUES (',
  @inv_sep, ', 1, ''saved'', ''ref_y_direct'', ''success'')'), 45310);
CALL t_err('degismezlik: odeme degismez', CONCAT('UPDATE payment SET amount = 0.001 WHERE payment_id = ', @p1), 45312);
CALL t_err('degismezlik: odeme silinmez', CONCAT('DELETE FROM payment WHERE payment_id = ', @p1), 45312);

START TRANSACTION;
CALL t_capture(CONCAT('CALL sp_payment_record(', @inv_sep, ', 0.001, ''saved'', FALSE, ''ref_y_tx'', @a, @b, @c, @d)'));
ROLLBACK;
CALL t_eq('transaction: acik transaction icinden cagri', CAST(@t_errno AS CHAR), '1568');
CALL t_eq('transaction: odeme kaydedilmedi', (SELECT CAST(COUNT(*) AS CHAR) FROM payment WHERE reference = 'ref_y_tx'), '0');

-- ---- Abonelik ----
CALL t_eq('abonelik: musteri basina tek etkin', (SELECT CAST(COUNT(*) AS CHAR) FROM subscription WHERE customer_id = 1 AND ended_at IS NULL), '1');
CALL t_err('abonelik: dogrudan ikinci etkin abonelik', "INSERT INTO subscription (customer_id, plan) VALUES (1, 'Enterprise')", 1062);
CALL sp_subscription_change(1, 'Team', @s_same, @c_same);
CALL t_eq('abonelik: ayni plan degismez', CONCAT_WS('/', @s_same, @c_same), '2/0');
CALL sp_subscription_change(1, 'Enterprise', @s_new, @c_new);
CALL t_eq('abonelik: plan degisti', CONCAT_WS('/', @c_new, (SELECT plan FROM subscription WHERE subscription_id = @s_new)), '1/Enterprise');
CALL t_eq('abonelik: eski abonelik sona erdi', (SELECT CAST(ended_at = (SELECT started_at FROM subscription WHERE subscription_id = @s_new) AS CHAR)
  FROM subscription WHERE subscription_id = 2), '1');
CALL t_eq('abonelik: suresi dolmamis indirimler tasindi', (SELECT GROUP_CONCAT(discount_id ORDER BY discount_id)
  FROM subscription_discount WHERE subscription_id = @s_new), '1');
CALL t_err('abonelik: gecersiz plan', 'CALL sp_subscription_change(1, ''Pro'', @x, @y)', 45301);
CALL t_err('abonelik: olmayan musteri', 'CALL sp_subscription_change(999, ''Team'', @x, @y)', 45302);
CALL t_err('degismezlik: abonelik plani', "UPDATE subscription SET plan = 'Team' WHERE subscription_id = 1", 45312);
CALL t_err('degismezlik: biten abonelik yeniden acilmaz', 'UPDATE subscription SET ended_at = NULL WHERE subscription_id = 1', 45312);
CALL t_err('degismezlik: abonelik silinmez', 'DELETE FROM subscription WHERE subscription_id = 1', 45312);

-- ---- İndirim ----
CALL t_err('indirim: oran 0', 'CALL sp_discount_create(''T0'', 0, ''2026-01-01'', NULL, NULL, @x)', 45301);
CALL t_err('indirim: oran 100 ustu', 'CALL sp_discount_create(''T1'', 100.5, ''2026-01-01'', NULL, NULL, @x)', 45301);
CALL t_err('indirim: ikiden fazla ondalik', 'CALL sp_discount_create(''T2'', 10.555, ''2026-01-01'', NULL, NULL, @x)', 45301);
CALL t_err('indirim: bitis baslangictan once', 'CALL sp_discount_create(''T3'', 10, ''2026-02-01'', ''2026-01-01'', NULL, @x)', 45301);
CALL t_err('indirim: buyuk/kucuk harf duyarsiz ayni ad', 'CALL sp_discount_create(''öğrenci indirimi'', 10, ''2026-01-01'', NULL, NULL, @x)', 1062);
CALL t_err('indirim: dolmus indirimle atama', CONCAT('CALL sp_discount_create(''T4'', 10, ''2026-01-01'', ''2026-02-01'', ', @s_new, ', @x)'), 45305);

CALL sp_discount_create('Test elli', 50, '2026-01-01', NULL, @s_new, @d_fifty);
CALL t_eq('indirim: olustur ve ata (%10 + %50)', (SELECT GROUP_CONCAT(discount_id ORDER BY discount_id) FROM subscription_discount
  WHERE subscription_id = @s_new), CONCAT('1,', @d_fifty));
CALL t_err('indirim: toplam %100 ustu', CONCAT('CALL sp_subscription_discount_add(', @s_new, ', 4)'), 45306);
CALL t_err('indirim: olustur+ata %100 ustu', CONCAT('CALL sp_discount_create(''Test fazla'', 45, ''2026-01-01'', NULL, ', @s_new, ', @x)'), 45306);
CALL t_eq('indirim: reddedilen indirim katalogda kalmaz', (SELECT CAST(COUNT(*) AS CHAR) FROM discount WHERE name = 'Test fazla'), '0');
CALL t_err('indirim: suresi dolmus atanamaz', CONCAT('CALL sp_subscription_discount_add(', @s_new, ', 2)'), 45305);
CALL t_err('indirim: yinelenen atama', CONCAT('CALL sp_subscription_discount_add(', @s_new, ', 1)'), 1062);
CALL t_err('indirim: biten abonelige atanamaz', 'CALL sp_subscription_discount_add(1, 3)', 45303);
CALL t_err('indirim: olmayan indirim', CONCAT('CALL sp_subscription_discount_add(', @s_new, ', 999)'), 45304);
CALL t_err('indirim: dogrudan ekleme de %100 ustu', CONCAT('INSERT INTO subscription_discount VALUES (', @s_new, ', 4)'), 45306);
CALL sp_subscription_discount_remove(@s_new, @d_fifty);
CALL sp_subscription_discount_add(@s_new, 4);
CALL t_eq('indirim: kaldirip yenisini ata (%10 + %80)', (SELECT GROUP_CONCAT(discount_id ORDER BY discount_id) FROM subscription_discount
  WHERE subscription_id = @s_new), '1,4');
CALL t_err('indirim: atanmamis indirimi kaldirma', CONCAT('CALL sp_subscription_discount_remove(', @s_new, ', 3)'), 45304);
CALL t_err('degismezlik: indirim orani', 'UPDATE discount SET rate = 20 WHERE discount_id = 1', 45312);
CALL t_err('degismezlik: indirim uzatilamaz', "UPDATE discount SET valid_to = '2027-01-01' WHERE discount_id = 2", 45312);
UPDATE discount SET valid_to = '2099-01-01' WHERE discount_id = 3;
CALL t_eq('indirim: bitis one cekilebilir', (SELECT CAST(valid_to AS CHAR) FROM discount WHERE discount_id = 3), '2099-01-01 00:00:00.000000');
CALL t_err('degismezlik: indirim silinmez', 'DELETE FROM discount WHERE discount_id = 3', 45312);

-- ---- Ön ödemeli bakiye (bireysel müşteri, Sprint 2) ----
-- Bakiye = başarılı yüklemeler − faturasız başarılı isteklerin maliyeti − çalışan isteklerin ayrılmış tutarı.
SET @b0 = fn_customer_available_credit(2);
CALL t_eq('bakiye: kurumsal musteride NULL', COALESCE(CAST(fn_customer_available_credit(1) AS CHAR), 'NULL'), 'NULL');
CALL t_eq('bakiye: olmayan musteride NULL', COALESCE(CAST(fn_customer_available_credit(999) AS CHAR), 'NULL'), 'NULL');
CALL t_eq('bakiye: faturasiz bireysel istek bakiyeden duser', CAST(@b0 <= -(SELECT cost FROM inference_request WHERE request_id = @r_individual) AS CHAR), '1');
CALL t_err('yukleme: kurumsal musteri', 'CALL sp_topup(1, 5, ''saved'', FALSE, ''ref_t_org'', @a, @b, @c)', 45315);
CALL t_err('yukleme: olmayan musteri', 'CALL sp_topup(999, 5, ''saved'', FALSE, ''ref_t_none'', @a, @b, @c)', 45302);
CALL t_err('yukleme: sifir tutar', 'CALL sp_topup(2, 0, ''saved'', FALSE, ''ref_t_0'', @a, @b, @c)', 45301);
CALL t_err('yukleme: ust sinir', 'CALL sp_topup(2, 1000.01, ''saved'', FALSE, ''ref_t_max'', @a, @b, @c)', 45301);
CALL t_err('yukleme: ucuncu ondalik', 'CALL sp_topup(2, 1.005, ''saved'', FALSE, ''ref_t_dec'', @a, @b, @c)', 45301);
CALL t_err('yukleme: gecersiz yontem', 'CALL sp_topup(2, 5, ''card'', FALSE, ''ref_t_card'', @a, @b, @c)', 45301);
CALL t_err('yukleme: bos referans', 'CALL sp_topup(2, 5, ''saved'', FALSE, '''', @a, @b, @c)', 45301);

CALL sp_topup(2, 5, 'saved', FALSE, 'ref_t_1', @t1, @t1s, @t1r);
CALL t_eq('yukleme: basarili', CONCAT_WS('/', @t1s, @t1r, (SELECT CONCAT_WS(',', i.kind, b.status, i.total, i.discount_rate)
  FROM invoice i JOIN v_invoice_balance b USING (invoice_id) WHERE i.invoice_id = @t1)),
  'success/0/topup,paid,5.00000000,0.00');
CALL t_eq('yukleme: bakiye artti', CAST(CAST(fn_customer_available_credit(2) - @b0 AS DECIMAL(20,8)) AS CHAR), '5.00000000');
CALL sp_topup(2, 5, 'saved', FALSE, 'ref_t_1', @t1b, @t1bs, @t1br);
CALL t_eq('yukleme: ayni referans tek kayit', CONCAT_WS('/', @t1b = @t1, @t1bs, @t1br,
  (SELECT COUNT(*) FROM payment WHERE reference = 'ref_t_1'), CAST(CAST(fn_customer_available_credit(2) - @b0 AS DECIMAL(20,8)) AS CHAR)), '1/success/1/1/5.00000000');
CALL t_err('yukleme: ayni referans farkli tutar', 'CALL sp_topup(2, 6, ''saved'', FALSE, ''ref_t_1'', @a, @b, @c)', 45311);
CALL t_err('yukleme: kullanim odemesinin referansi', 'CALL sp_topup(2, 0.01, ''saved'', FALSE, ''ref_y_1'', @a, @b, @c)', 45311);
CALL sp_topup(2, 2.5, 'transfer', FALSE, 'ref_t_2', @t2, @t2s, @t2r);
CALL t_eq('yukleme: ayni ay ikinci yukleme', CAST(CAST(fn_customer_available_credit(2) - @b0 AS DECIMAL(20,8)) AS CHAR), '7.50000000');

CALL sp_topup(2, 3, 'saved', TRUE, 'ref_t_fail', @t3, @t3s, @t3r);
CALL t_eq('yukleme: basarisiz odeme bakiyeyi artirmaz', CONCAT_WS('/', @t3s, (SELECT status FROM v_invoice_balance WHERE invoice_id = @t3),
  CAST(CAST(fn_customer_available_credit(2) - @b0 AS DECIMAL(20,8)) AS CHAR)), 'failed/open/7.50000000');
CALL sp_payment_record(@t3, 3, 'saved', FALSE, 'ref_t_retry', @p, @ps, @pi, @pr);
CALL t_eq('yukleme: acik yuklemeye yeniden odeme', CONCAT_WS('/', @ps, @pi, CAST(CAST(fn_customer_available_credit(2) - @b0 AS DECIMAL(20,8)) AS CHAR)), 'success/paid/10.50000000');

INSERT INTO inference_request (idempotency_key, key_id, price_id, status, input_tokens, output_tokens, cache_hit_tokens, cost,
  max_instances_at_request, served_by, local_model, created_at, last_heartbeat_at, finished_at) VALUES
  ('y-ind-now', @k_individual, 2, 'success', 1000000, 0, 0, fn_inference_cost(1000000, 0, 0, 3, 15, 0.3), 4, 'local', 'm',
   UTC_TIMESTAMP(6), UTC_TIMESTAMP(6), UTC_TIMESTAMP(6));
SET @r_ind_now = LAST_INSERT_ID();
CALL t_eq('bakiye: basarili istek maliyeti duser', CAST(CAST(fn_customer_available_credit(2) - @b0 AS DECIMAL(20,8)) AS CHAR), '7.50000000');
CALL t_err('yukleme: istek yukleme faturasina baglanamaz',
  CONCAT('UPDATE inference_request SET invoice_id = ', @t1, ' WHERE request_id = ', @r_ind_now), 45313);
CALL t_err('degismezlik: fatura turu', CONCAT('UPDATE invoice SET kind = ''usage'' WHERE invoice_id = ', @t1), 45312);
CALL t_err('yukleme: dogrudan indirimli yukleme',
  'INSERT INTO invoice (customer_id, kind, period, subtotal, discount_rate) VALUES (2, ''topup'', ''2026-11'', 1, 10)', 3819);
CALL t_err('fatura: ayni donem ikinci kullanim faturasi',
  'INSERT INTO invoice (customer_id, period, subtotal) VALUES (1, ''2026-10'', 1)', 1062);
-- İndirim tutarı ve toplam üretilmiş sütunlardır: elle yazılamaz, subtotal ve orandan hesaplanır.
CALL t_err('uretilmis: toplam elle yazilamaz',
  'INSERT INTO invoice (customer_id, period, subtotal, total) VALUES (1, ''2026-05'', 1, 5)', 3105);
CALL t_err('uretilmis: indirim tutari elle yazilamaz',
  'INSERT INTO invoice (customer_id, period, subtotal, discount_amount) VALUES (1, ''2026-05'', 1, 0)', 3105);
CALL t_eq('uretilmis: indirim ve toplam tutarli', (SELECT CAST(COUNT(*) AS CHAR) FROM invoice
  WHERE discount_amount <> ROUND(subtotal * discount_rate * 0.01, 8) OR total <> subtotal - discount_amount), '0');
-- Durum saklanmaz: görünüm ödemelerden türetir.
CALL t_eq('durum: faturada durum sutunu yok', (SELECT CAST(COUNT(*) AS CHAR) FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'invoice' AND column_name IN ('status', 'period_start', 'period_end')), '0');
CALL t_eq('durum: gorunum her faturayi kapsar', (SELECT CAST(COUNT(*) AS CHAR) FROM invoice i
  LEFT JOIN v_invoice_balance b USING (invoice_id) WHERE b.invoice_id IS NULL), '0');
CALL t_eq('durum: kalan = toplam - odenen', (SELECT CAST(COUNT(*) AS CHAR) FROM v_invoice_balance
  WHERE remaining_amount <> total - paid_amount), '0');

-- Çalışan isteklerin ayrılmış tutarı (U2, inference_request.reserved_amount) da bakiyeden düşer.
INSERT INTO inference_request (idempotency_key, key_id, price_id, status, max_instances_at_request, served_by, local_model,
  reserved_amount) VALUES ('y-ind-running', @k_individual, 2, 'running', 4, 'local', 'm', 1);
SET @r_ind_running = LAST_INSERT_ID();
CALL t_eq('bakiye: calisan istegin ayrilmis tutari duser', CAST(CAST(fn_customer_available_credit(2) - @b0 AS DECIMAL(20,8)) AS CHAR), '6.50000000');
CALL sp_inference_finish(@r_ind_running, 'cancelled', 0, 0, 0, NULL, @fin_o, @fin_s, @fin_c);
CALL t_eq('bakiye: iptal edilen istegin ayrimi kalkar', CAST(CAST(fn_customer_available_credit(2) - @b0 AS DECIMAL(20,8)) AS CHAR), '7.50000000');

-- ---- Anlık görüntü ----
DELETE FROM subscription_discount WHERE subscription_id = 2;
CALL t_eq('anlik goruntu: indirim degisse de eski fatura sabit', (SELECT GROUP_CONCAT(CONCAT(period, '=', discount_rate, '/', total) ORDER BY period)
  FROM invoice WHERE customer_id = 1), '2026-08=5.00/0.01021486,2026-09=15.00/0.01178100,2026-10=10.00/0.01890000');

SELECT line FROM t_result ORDER BY seq;

DROP PROCEDURE t_eq;
DROP PROCEDURE t_capture;
DROP PROCEDURE t_err;
DROP TEMPORARY TABLE t_result;
