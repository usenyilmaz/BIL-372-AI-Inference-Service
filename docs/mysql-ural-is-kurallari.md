# Ural'ın payı: iş kuralları nerede uygulanıyor

Sağlayıcı, model, fiyat, erişim ve inference alanı (6 tablo). Ortak sözleşme: [MySQL görev dağılımı](mysql-is-dagilimi.md).

## Dosyalar

| Dosya | İçerik |
| --- | --- |
| `db/20_models_access.sql` | `provider`, `ai_model`, `model_price`, `api_key`, `mcp_connection` |
| `db/40_inference.sql` | `inference_request` |
| `db/50_business_rules.sql` (Ural bölümü) | Yordamlar, fonksiyonlar, tetikleyiciler, temizlik olayı. Tablolar arası kurallar 40'tan sonra kurulabildiği için buradadır. |
| `db/seed/ural_seed.sql` | İki sağlayıcı, aynı sağlayıcıda iki model, iki fiyat dönemi, iptal edilmiş anahtar; çalışma alanındaki diğer modeller (Gemini Flash, DeepSeek V3, Llama 3.3, Mistral Large) ve sağlayıcıları |
| `db/tests/ural_tests.sql` | Tek bağlantıdan olumlu/olumsuz sorgular |
| `db/tests/run_ural.mjs` | Temiz kurulum, SQL testleri ve çok bağlantılı senaryolar |
| `db/tests/stubs/` | Yalnızca test: `10` ve `30` boşken asgari `project` ve `invoice`. Tablolar gelince otomatik atlanır. |

## Kural nerede

| Kural | Uygulandığı yer |
| --- | --- |
| Limit pozitif, fiyat/maliyet negatif değil, `cache <= input`, durum listesi | Satır CHECK'leri |
| Negatif token | `BIGINT UNSIGNED` (katı SQL modunda 1264) |
| Yalnızca `success` ücretlenir ve faturaya bağlanır | `chk_inference_cost_only_success`, `chk_inference_invoice_only_success` |
| Bitiş zamanı durumla tutarlı | `chk_inference_finished_matches_status` |
| Kapasite taşmaz, sağlayıcının modelleri ortak limiti paylaşır | `sp_inference_reserve`: READ COMMITTED, `provider` satırında `FOR UPDATE`, kilit altında sayım ve tek ekleme |
| Dış AI isteği kilit tutmaz | Yordam commit eder, istek sonra yapılır |
| Fiyat seçimi | `fn_price_id_at`: `valid_from <= istek anı` olan en yeni dönem. Sınır anı yeni döneme aittir. |
| Maliyet ve tek yuvarlama | `fn_inference_cost`, `sp_inference_finish` içinde isteğin `price_id` değeriyle |
| Eski fiyat korunur | `price_id` ve `cost` satırda saklanır; `trg_model_price_used_fixed`, `trg_inference_request_guard` |
| Modelin sağlayıcısı değişmez | `trg_ai_model_provider_fixed` |
| İptal anahtarla yeni istek yok | `sp_inference_reserve` (`FOR SHARE` ile); iptal geri alınamaz: `trg_api_key_revocation_fixed` |
| Tekrar eden istek ikinci slot/ücret üretmez | `uq_inference_key_idempotency`, `sp_inference_reserve` kapasiteden önce mevcut kaydı döndürür |
| Tekrar eden bitirme slotu iki kez bırakmaz | `sp_inference_finish`: bitmiş kayıtta `already_finished`, değişiklik yok |
| Limit aktif sayının altına inmez | `trg_provider_limit_guard`; `sp_provider_set_limit` önce satırı kilitler |
| Zaman aşımı | `sp_inference_heartbeat`, `sp_inference_reap_stale`, dakikalık `ev_inference_reap_stale` (300 sn) |
| MCP URL biçimi, URL'de kimlik bilgisi yok | `sp_mcp_connection_add` |
| Anahtar düz metin tutulmaz | Uygulama SHA-256 özetini yazar; `chk_api_key_hash_length` yalnızca uzunluğa bakar |
| Ön ödemeli hesap bakiyesiz istek açamaz (D2) | `sp_inference_reserve`: bireysel müşteride müşteri satırı `FOR UPDATE` (sağlayıcıdan önce), `fn_customer_available_credit` ≤ 0 ise 45113; en çok 1 USD `reserved_amount` |
| Ücret ayrılanı aşamaz | `sp_inference_finish` ücreti `reserved_amount` ile sınırlar; `chk_inference_cost_within_reserve` (kurumsal istekte ayırma 0, sınır yok) |
| Ayrım ve yanıtlayan sunucu değişmez (C3) | `trg_inference_request_guard`: `reserved_amount`, `served_by`, `local_model` hiç değişmez; ayrım istek bitince bakiyeden kendiliğinden düşer |
| Anahtarın sahibi projenin organizasyonundan (B11) | `api_key.owner_user_id` → `org_user`; `trg_api_key_owner_insert`, `trg_api_key_revocation_fixed` (45114); sahip NULL'dan bir kez atanır, sonra değişmez |

Hata kodları `db/50_business_rules.sql` Ural bölümünün başındadır (45101–45114). Kilit sırası: customer → provider → inference_request → api_key. API bunları `MYSQL_ERRNO` ile eşler; `maxInstances` ve `providerId` gibi ön yüz adları DTO katmanında `max_instances` ve `provider_id` olur.

## Plana eklenen kararlar

- **Idempotency anahtarı `(key_id, idempotency_key)` üzerinde benzersizdir ve `utf8mb4_bin` kullanır.** Değeri müşteri ürettiği için genel benzersizlik, iki müşterinin çakışmasına ve birinin diğerinin kaydını almasına yol açardı.
- **Eklenen sütunlar:** `ai_model.is_active` (arayüzdeki `active`), `api_key.key_hint` (maskeli gösterim), `inference_request.last_heartbeat_at` ve `error_code`.
- **Zaman aşımına uğramış istek `error` / `TIMEOUT` olur ve ücretlenmez.** Geç gelen başarı bildirimi bunu değiştirmez; sağlayıcı o isteği tamamlamış olsa bile ücret yazılmaz. Mevcut demo politikasıyla uyumludur, gerçek ücretlendirmede yeniden değerlendirilmelidir.
- **Tekrar eden istek iptal edilmiş anahtarla da mevcut kaydı döndürür.** Yeni iş başlatmadığı için kuralı ihlal etmez.

## Bilinen sınırlar

- Yordamları atlayan doğrudan `INSERT INTO inference_request` kapasiteyi aşabilir; bir tetikleyici bunu kilitsiz güvenle engelleyemez. Uygulama hesabına bu tablolarda yazma yerine `EXECUTE` yetkisi verilmelidir. Hesap ve yetki tanımı henüz yoktur.
- Yordamlar açık transaction içinden çağrılamaz (1568). Bu bilinçlidir: kapasite transaction'ı kısa kalır.
- `DELIMITER` kullanıldığı için dosyalar `mysql` istemcisiyle çalıştırılır. İkili günlük açık ve hesap SUPER değilse fonksiyon/tetikleyici oluşturmak için `log_bin_trust_function_creators=1` gerekir.
- Seed, `project_id` 1 ve 2'nin kimlik seed'inden geldiğini varsayar; Anıl'ın değerleriyle netleştirilmelidir.

## Çalıştırma

Testler `UKUS_TEST_DB` (varsayılan `ukus_ural_test`) veritabanını silip yeniden oluşturur ve test bitince (geçse de kalsa da) siler. İncelemek için `UKUS_TEST_KEEP=1` ile bırakılabilir. `npm test` kapsamında değildir.

```bash
MYSQL_BIN=mysql MYSQL_PORT=3306 MYSQL_USER=root MYSQL_PWD=parola node db/tests/run_ural.mjs
```
