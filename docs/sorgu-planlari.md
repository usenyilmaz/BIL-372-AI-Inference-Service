# Sorgu planları (F10)

UKUŞ AI Inference as a Service - BİL 372 · Ural Şenyılmaz · 29 Kasım 2026

Sıcak yoldaki sorguların MySQL'de hangi indeksle çalıştığını gösterir. Ural'ın elle yazacağı sorgular (U-H1…U-H7) burada yoktur: onların planı, sorgular yazıldıktan sonra aynı yöntemle eklenir.

## Yöntem

- **Sunucu:** MySQL 8.0.46, `python -m tools.db_setup` ile temiz kurulum.
- **Yük:** 40 proje ve anahtar, bir yıla yayılmış 100.000 istek. 500'ü `running`, 2.689'u `error`, gerisi `success`. Çoğu kurumsal müşteri 1'de. `ANALYZE TABLE` çalıştırıldı.
- **Neden yük:** Seed verisi birkaç satır olduğundan optimizer her yerde tam tarama seçebilir. Ölçüm yük verisiyle yapıldı.
- **Yöntem:** `EXPLAIN` ile plan, `EXPLAIN ANALYZE` ile gerçek süre ölçüldü. Süreler bu dizüstünde ölçüldü; Pi 5'te birkaç kat yavaş olabilir.

## Sonuç

| # | Sorgu (nerede) | Kullanılan indeks | Okunan satır | Durum |
| --- | --- | --- | --- | --- |
| Q1 | Sağlayıcının çalışan istek sayısı (`sp_inference_reserve`, kapasite) | `ix_inference_status_price` (range) | 500 | ✓ Yalnızca `running` istekler |
| Q2 | Tekrar gelen istek (`sp_inference_reserve`, idempotency) | `uq_inference_key_idempotency` (const) | 1 | ✓ |
| Q3 | Zaman aşımı temizliği (`sp_inference_reap_stale`) | `ix_inference_status_heartbeat` (range, yalnızca indeks) | 500 | ✓ |
| Q4 | Anahtarla kimlik (`/v1/chat/completions`) | `uq_api_key_hash` (const) | 1 | ✓ |
| Q5 | İstek anındaki fiyat (`fn_price_id_at`) | `uq_model_price_model_valid_from` (geri yönlü indeks taraması) | 2 | ✓ |
| Q6 | Bakiye: başarılı isteklerin maliyeti (`fn_customer_available_credit`) | `fk_project_customer` → `fk_api_key_project` → `uq_inference_key_idempotency` | müşterinin bütün istekleri | ⚠ Müşterinin geçmişiyle büyür (aşağıda) |
| Q6b | Bakiye: çalışan isteklerin ayrımı (aynı fonksiyon) | `ix_inference_status_price` | 500 | ✓ |
| Q7 | Günlük kullanım (`v_usage_daily`, filtreli) | view önce bütünüyle gruplanır (`<derived2>`, geçici tablo) | 100.000 | ⚠ Toplam veriyle büyür (aşağıda) |
| Q8 | Çalışma alanı anahtarı (`backend/inference/routes.py`) | `PRIMARY` + `eq_ref` | 1–birkaç | ✓ `LIMIT 1` ilk uygun anahtarda durur |
| Q9 | Sağlayıcı panelinde model başına çalışan istek | `uq_ai_model_provider_name`; alt sorguda `ix_inference_status_price` | model × 500 | ✓ |

Tam tablo taraması yalnızca Q7'de var. İndeks eklemek orada işe yaramaz (aşağıda), bu yüzden şemaya indeks eklenmedi.

## Dikkat gerektiren iki sorgu

### Q6: `fn_customer_available_credit` (Yavuz, `51_rules_billing.sql`)

- **Ne yapıyor:** Müşterinin faturalanmamış başarılı isteklerinin maliyetini toplar. Bireysel hesapta hiç fatura kesilmez, yani bu, müşterinin *bütün* başarılı istekleridir.
- **Ölçüm:** 96.812 isteği olan bir müşteride 0,31 sn sürdü (`EXPLAIN ANALYZE`, iç içe döngü, 96.812 satır).
- **Neden önemli:** Fonksiyon ön ödemeli her istekte, `sp_inference_reserve` içinde müşteri satırı kilitliyken çalışır. Aynı müşterinin eşzamanlı istekleri bu süre boyunca sıra bekler.
- **Beta için:** Sorun değil; bir bireysel hesabın binlerce isteği olur, süre milisaniyeler düzeyinde kalır.
- **Sprint 3 önerileri:**
  - `inference_request (key_id, status, invoice_id, cost)` kapsayan indeksi. Sorgu yalnızca indeksten okur, ama yine doğrusal büyür.
  - Ya da yükleme ve harcama toplamını saklayan bir özet. Bu, "bakiye saklanmaz, hesaplanır" kararını değiştirir; Yavuz'la birlikte karar verilmeli.

### Q7: `v_usage_daily` (Ural, `60_views_usage.sql`)

- **Ne yapıyor:** View `GROUP BY` içerdiği için MySQL onu birleştiremez, önce bütün veriyi gruplayıp geçici tabloya yazar. Müşteri ve tarih filtresi bundan sonra uygulanır.
- **Ölçüm:** 100.000 istekle, tek müşterinin bir aylık verisi için 0,20–0,23 sn sürdü (geçici tabloda 13.922 satır).
- **Neden indeks yardım etmez:**
  - Gün, `DATE(CONVERT_TZ(created_at, '+00:00', '+03:00'))` ifadesidir; bu ifade bir indeksle eşleşmez.
  - View zaten bütünüyle hesaplanır.
- **Beta için:** Sorun değil; Pi'de demo verisi birkaç bin istektir.
- **Büyürse:**
  - Genel bakış ekranı tarih aralığını `created_at` üzerinden UTC sınırlarla daraltan doğrudan bir sorgu kullanabilir. `[İstanbul gün başı − 3 saat, …)` ifadesi `ix_inference_status_created` ile çalışır.
  - Ya da günlük özet tablosu tutulur. Bu 20. tablo olur.

## Yeniden üretmek

Atılabilir bir veritabanında, sırasıyla:

```powershell
python -m tools.db_setup --database ukus_explain --reset
```

```powershell
Get-Content db/tests/explain/load.sql | mysql --protocol=tcp -uroot -p ukus_explain
```

```powershell
Get-Content db/tests/explain/queries.sql | mysql --protocol=tcp -uroot -p ukus_explain --table
```

`load.sql` 100.000 istek ekler ve tabloları analiz eder; `queries.sql` Q1–Q9'u `EXPLAIN` ile çalıştırır. Gerçek süre için sorgunun başına `EXPLAIN ANALYZE` yazılır. Elle yazılan sorgular (U-H1…U-H7) tamamlanınca aynı veriyle bu tabloya satır olarak eklenmeleri önerilir.
