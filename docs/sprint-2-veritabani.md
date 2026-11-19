# Sprint 2 — Veritabanını uygulamaya bağlama

UKUŞ AI Inference as a Service - BİL 372

19 Kasım 2026 · Sprint süresi önerisi: 2 hafta (20 Kasım – 3 Aralık 2026)

## Başlangıç durumu (19 Kasım 2026)

- **main (`4c517fa`):** Üç iş de birleşti: Ural'ın model/erişim/inference tabloları (#6), Anıl'ın kimlik tabloları (#7) ve Yavuz'un faturalama tabloları (#8).
- **Tablolar:** 19/19 tablo hazır (Anıl 8, Ural 6, Yavuz 5). `50_business_rules.sql` içinde 33 yordam, fonksiyon ve tetikleyici var.
- **Testler:** main'de `npm test` 26/26, `npm run check` temiz. `run_yavuz.mjs` MySQL 8.0.46'da 209/209 (Yavuz'un ölçümü). `run_ural.mjs` ve `run_anil.mjs` henüz yeşil değil (aşağıda A1, U1).
- **Ön yüz:** 10 ekranın hepsi açılıyor, konsolda hata yok. Bütün veriler hâlâ `src/data/*.js` içinden, tarayıcı belleğinde. Ön yüz hiçbir yerde `fetch` çağırmıyor.
- **Sunucu:** `serve.mjs` sadece statik dosya ve `GET /api/health` sunuyor; cevabı `{"database":"not_configured"}`. MySQL sürücüsü (`mysql2`) ve bağlantı havuzu yok.
- **MySQL sürümü:** Hedef **8.4**, ama herkeste **8.0.4x** kurulu. Kullanılan özelliklerin hepsi (CHECK, generated column, `FOR UPDATE`, `SIGNAL`) 8.0'da var. Kural: "8.4 hedef, 8.0.4x uyumlu".

## Eksikler

### Backend

1. **Veri erişim katmanı yok.** `mysql2` bağımlılığı, bağlantı havuzu ve her yeni bağlantıda `time_zone='+00:00'` ile katı `sql_mode` uygulanması eksik (`00_database.sql` bunu şart koşuyor).
2. **API uç noktaları yok.** `server/routes/` altında sadece health dosyası var.
3. **Hata eşlemesi yok.** Yordamlar `SQLSTATE 45000` ve MYSQL_ERRNO ile hata dönüyor (451xx, 453xx). Bunları HTTP koduna ve Türkçe mesaja çevirecek ortak bir tablo yok.
4. **Kimlik doğrulama yok.** Olmazsa her API `customer_id`'yi tarayıcıdan alır ve herkes herkesin verisini görür. Sprint için yeter: demo oturumda müşteri seçmek ve inference'ta API anahtarını `key_hash` ile doğrulamak. Gerçek parola/giriş bu sprintte yok.
5. **Ön yüz ile API arasında DTO eşlemesi yok** (`providerId → provider_id`, `maxInstances → max_instances` gibi).
6. **Ön yüz hâlâ belleğe yazıyor.** Ekranlar bir API istemcisine taşınmalı; kademeli geçiş için API varsa API, yoksa demo veri kullanılır.

### Veritabanı

1. **Tek kurulum ve tek test komutu yok.** Üç ayrı test çalıştırıcısı var, her biri kendi veritabanını silip kuruyor.
2. **Test çalıştırıcıları birbirini tutmuyor.**
   - #8 ile gerçek `invoice` tablosu geldiği için `run_ural.mjs` stub'ı yüklemiyor. Ama [`ural_tests.sql:238`](../db/tests/ural_tests.sql) `invoice_id = 1`'in var olmasını bekler; FK 1452 ile düşmesi beklenir.
   - `run_anil.mjs` 8.4 dışındaki sürümde duruyor, bu yüzden herkeste çalışmıyor.
3. **Uygulama hesabı ve yetkiler eksik.** Rol sadece Anıl'ın kimlik alanı için var. Yordamlarda `EXECUTE` yetkisi olan ama finans ve inference tablolarına doğrudan yazamayan ortak bir `ukus_app` rolü yok.
4. **Raporlama view'ları yok.** Genel bakış, sağlayıcı istatistikleri ve proje kullanımı tarayıcıda JS ile hesaplanıyor.
5. **Seed az ve ön yüzle aynı değil.** Ön yüz Ağustos–Ekim arası için deterministik geçmiş üretiyor; SQL seed'leri birkaç satır. Not: ön yüz fatura indirimini **sente** yuvarlıyor, `sp_invoice_generate` ise **8 ondalığa**. Karşılaştırmalarda bu fark beklenmeli ya da tek kurala bağlanmalı.
6. **`50_business_rules.sql` tek dosyada.** Üç kişi aynı dosyaya yazıyor, bu da sürekli çakışma riski demek.
7. **CI ve branch protection yok.** PR'larda hiçbir kontrol çalışmıyor; main'e doğrudan push mümkün (bu sprintteki kazanın sebebi bu).
8. **#8'deki öneriler karar bekliyor:** plan tablosu (20. tablo olur), ön ödemeli bakiye, `reserved_amount`. Faturalama API'si ve `sp_inference_reserve`/`finish` bu karara bağlı.
9. **Performans kanıtı yok.** `running` sayımı ve fatura seçimi için EXPLAIN incelemesi yapılmadı.

## Sprint hedefi

> Uygulama tek komutla MySQL'e (8.0.4x veya 8.4) kurulup seed'lenir. Her kişinin bir ekranı uçtan uca MySQL'den okur ve yazar: **Projeler (Anıl), Çalışma alanı ve İstek kayıtları (Ural), Faturalandırma (Yavuz).** Bütün DB testleri tek komutla geçer.

Diğer ekranlar ve aşağıda **(opsiyonel)** işaretli işler zaman kalırsa yapılır, yoksa Sprint 3'e kalır.

## Sprint 0. gün: ortak işler (üçü birlikte, yaklaşık 1 saat)

- main için branch protection'ı aç (en az 1 onay, doğrudan push kapalı).
- **Kararlar:**
  - #8'deki öneriler (plan tablosu, ön ödemeli bakiye, `reserved_amount`) bu sprintte mi? Öneri: hayır, Sprint 3'e kalsın; 19 tablo korunur.
  - MySQL: "8.4 hedef, 8.0.4x uyumlu" kuralı belgeye ve CONTRIBUTING'e yazılır.
- **API sözleşmesi:** URL'ler, JSON alan adları (camelCase), hata gövdesi `{ error, code, message }`, oturumdan müşteri belirleme. Kısa bir `docs/api.md` yazılır.

## Görev dağılımı

### Anıl Serdar Ünal — bağlantı, kurulum, kimlik

| # | Görev | Kabul ölçütü |
| --- | --- | --- |
| A1 | `run_anil.mjs`: 8.4 değilse durmak yerine uyarı versin; `--with-ural` ile çalışırken gerçek invoice varsa `yavuz_seed.sql`'i yüklesin. **Küçük, ayrı PR, 1. gün** | `run_anil.mjs` 8.0.46'da yeşil |
| A2 | `server/db.mjs`: `mysql2/promise` havuzu, her bağlantıda UTC + `sql_mode`, `.env` ile ayar (`.env.example` commit edilir, `.env` edilmez) | `/api/health` → `{"database":"ok","version":"8.x"}`; DB kapalıyken 503 |
| A3 | `tools/db-setup.mjs` + `npm run db:setup`: 00→5x sırasıyla kurulum ve tüm seed'ler, isteğe bağlı `--reset` | Temiz veritabanında tek komutla 19 tablo kurulur; INFORMATION_SCHEMA sayımı test edilir |
| A4 | Demo oturum: müşteri seçimi sunucuda tutulur (cookie), API'ler `customer_id`'yi istemciden değil oturumdan alır. Ortak `server/auth.mjs` ara katmanı | Başka müşterinin proje veya faturasına istek 403/404 döner |
| A5 | `server/routes/identity.mjs` + Projeler ekranı: proje listele/oluştur, takım ataması | Projeler ekranı API'den beslenir; çapraz organizasyon hatası 409 döner |
| A6 | (opsiyonel) Ortak `ukus_app` rolü: `SELECT` + yordam `EXECUTE`, finans ve inference tablolarına doğrudan yazma yok | Uygulama hesabıyla `INSERT INTO invoice` → 1142 |
| A7 | (opsiyonel) Organizasyon ekranının API'ye bağlanması | |

### Ural Şenyılmaz — model, erişim, inference

| # | Görev | Kabul ölçütü |
| --- | --- | --- |
| U1 | `run_ural.mjs`'yi #8 sonrasına uyarlamak: gerçek `project` varsa `seed/anil_seed.sql`'i yükle; `const billingStub = !(await tableExists('invoice'))`; `ural_seed`'den sonra `if (!billingStub) await applyFile('seed/yavuz_seed.sql')`. **Küçük, ayrı PR, 1. gün** | #8 sonrası `run_ural.mjs` yeşil |
| U2 | `server/routes/models.mjs` + `keys.mjs`: model kataloğu ve fiyat dönemleri (okuma), anahtar oluştur/iptal et (düz anahtar bir kez döner, DB'de sadece SHA-256) | Çalışma alanındaki model ve anahtar seçimi API'den gelir |
| U3 | `server/routes/inference.mjs`: `POST /api/inference` → `sp_inference_reserve`, demo yanıtın akışı, `sp_inference_finish`; heartbeat ve `sp_inference_reap_stale` zamanlayıcısı | İki sekmeden limit 1 olan sağlayıcıya istek atılınca biri reddedilir; durdurma slotu bırakır; sayfa yenilenince kayıt durur |
| U4 | İstek kayıtları ekranı: listeleme, filtre ve sayfalama SQL'de | Filtreler ve CSV, DB verisiyle çalışır |
| U5 | (opsiyonel) Raporlama view'ları: `v_request_cost`, `v_usage_daily`, `v_provider_model_stats` | Genel bakış ve Sağlayıcı paneli değerleri JS hesabıyla aynı çıkar |
| U6 | (opsiyonel) EXPLAIN raporu → `docs/sorgu-planlari.md` | Tam tablo taraması varsa indeks eklenir |

### Yavuz Selim Oktar — faturalama, bütünleştirme, CI

| # | Görev | Kabul ölçütü |
| --- | --- | --- |
| Y1 | `50_business_rules.sql`'i bölmek: `50_rules_inference.sql` (Ural), `51_rules_billing.sql` (Yavuz). Kurulum sırası, `docs/mysql-is-dagilimi.md` ve CONTRIBUTING aynı PR'da güncellenir. **Küçük, ayrı PR, 1. gün;** diğer DB PR'ları bundan sonra açılır | Davranış değişmez, bütün testler yeşil |
| Y2 | Ortak `npm run db:test`: üç SQL test dosyası ve eşzamanlılık senaryoları tek veritabanında, tek özetle | Tek komutla toplam PASS/FAIL; FAIL varsa çıkış kodu 1 |
| Y3 | `server/routes/billing.mjs` + Faturalandırma ekranı: abonelik ve indirimler, fatura kesme (`sp_invoice_generate`), fatura detayı, ödeme (`sp_payment_record`, aynı referansla tekrar gönderim güvenli) | Faturalandırma ekranı API'den beslenir; fazla ödeme 409, tekrar gönderim aynı kaydı döndürür |
| Y4 | `.github/workflows/ci.yml`: Node 20 + `mysql:8.0` servisi (8.4 matrisi opsiyonel); `npm test`, `npm run check`, `npm run db:setup`, `npm run db:test` | PR'larda kontrol görünür; branch protection'da zorunlu kontrol olur |
| Y5 | (opsiyonel) Seed üretici: `src/data/inference.js` geçmişini SQL'e aktarmak (`db/seed/demo_history.sql`) | DB'deki Ağustos–Ekim faturaları ön yüzdekilerle aynı (yuvarlama kuralı netleştirildikten sonra) |

### Ön yüz bağlantısı

- `src/api.js` (Anıl, A2 ile birlikte açar): `fetch` sarmalayıcı, hata eşleme, `apiAvailable()` kontrolü. API yoksa mevcut demo veriyle devam eder, böylece `npm test` (jsdom) bozulmaz.
- Her kişi kendi ekranının `src/<alan>.js` dosyasını API'ye bağlar.

## Bağımlılık sırası

```
Gün 0  : branch protection ─► kararlar ─► API sözleşmesi
Gün 1  : A1, U1, Y1 (küçük, ayrı PR'lar; önce Y1 birleşir)
Gün 2-3: A2 (db.mjs), A3 (setup), A4 (oturum) ─► Y2 (db:test) ─► Y4 (CI)
Gün 4-8: A5, U2-U4, Y3 (route'lar + ekranlar); opsiyoneller paralel
Gün 9-10: uçtan uca deneme, demo, rapor
```

A2 ile A4 bütün route'ları blokladığı için 2–3. günün önceliği bunlar. O sırada Ural ve Yavuz kendi yordamlarının API sözleşmesini ve testlerini hazırlar.

## Çalışma kuralları

- **main'e doğrudan push yok.** Her iş kendi branch'inde, PR ile girer ve bir kişi onaylar. Branch protection sprintin 0. gününde açılır.
- **Force-push sadece kendi branch'ine.** main'in geçmişi yeniden yazılmaz.
- **PR açmadan önce:** `npm test`, `npm run check` ve DB'ye dokunduysa `npm run db:test` çalıştırılır; sonuçlar ve MySQL sürümü PR açıklamasına yazılır.
- **Küçük PR'lar:** bir görev, bir PR. Kural dosyaları (Y1) bölünene kadar o dosyaya dokunan PR'lar sırayla birleştirilir.
- **Gizli bilgi yok:** `.env`, parola veya gerçek anahtar commit edilmez; seed'lerde sadece örnek veri bulunur.

## Sprint sonu kabul (demo senaryosu)

1. Temiz makinede: `npm install`, `npm run db:setup`, `npm run dev`. `/api/health` → `database: ok`.
2. Demo oturumda müşteri seçilir, Projeler ekranında yeni proje açılır; sayfa yenilenince proje durur.
3. API anahtarı oluşturulur, Çalışma alanından istek atılır; İstek kayıtlarında MySQL'den gelen satır görünür. İki sekmeden aynı sağlayıcıya istek atılınca kapasite sınırı uygulanır.
4. Kapanan dönem için fatura kesilir, kısmi ödeme yapılır, aynı referansla ikinci ödeme yeni kayıt açmaz.
5. CI'da bütün kontroller yeşildir.
