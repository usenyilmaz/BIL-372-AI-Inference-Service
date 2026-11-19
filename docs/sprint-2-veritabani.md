# Sprint 2 — Çalışan beta: FastAPI + MySQL + yerel LLM

UKUŞ AI Inference as a Service - BİL 372

19 Kasım 2026 · Önerilen süre: **3 hafta (20 Kasım – 10 Aralık 2026).** Kapsam ilk taslaktan büyük. 2 haftada bitecekse sadece P0 işler yapılır.

> Bu belge bir iş planıdır; kod içermez. Her görev kendi branch'inde, PR ile yapılır.

## Sprint sonu hedefi

Uygulama **koşuyor**, yani çalışan bir beta sürümü var:

1. Arayüz ve API **tek bir FastAPI süreci** üzerinden sunulur. FastAPI MySQL'e bağlanır; ön yüzdeki veriler artık veritabanından gelir ve sayfa yenilenince kaybolmaz.
2. **Bireysel** ya da **kurumsal** kullanıcı hesap açar, giriş yapar, model seçer ve konuşur.
3. Beta süresince katalogdaki **bütün modeller tek bir yerel modele yönlendirilir:** `qwen2.5:1.5b` (Ollama). Arayüz bunu açıkça gösterir.
4. Bireysel hesap **önce bakiye yükler, sonra kullanır.** Bireysel kullanım faturalanmaz. Kurumsal hesap kullanım faturası almaya devam eder.
5. **Sağlayıcı** kendi hesabıyla giriş yapar; sadece kendi modellerini, fiyatlarını ve istatistiklerini görür.
6. Aynı kurulum hem geliştiricinin bilgisayarında hem Raspberry Pi 5 üzerinde çalışır.

## Alınan kararlar (19 Kasım 2026)

| Konu | Karar | Neden |
| --- | --- | --- |
| Backend | **FastAPI her şeyi sunar:** `index.html`, `src/`, `assets/` ve `/api/*`. Node sadece arayüz testleri (`npm test`, `npm run check`) için kalır; `serve.mjs` ve `server/` kaldırılır. | Pi'de tek süreç, tek port, tek yapılandırma. |
| Hesap ve giriş | **19 tablo korunur.** Giriş için mevcut tablolara sütun eklenir (`password_hash`, `disabled_at`, `last_login_at`). Oturum imzalı çerezle tutulur, oturum tablosu yok. | Ara rapordaki 19 tablo değişmez; final raporunda sadece "sütun eklendi" diye açıklanır. |
| Beta LLM | **Ollama + `qwen2.5:1.5b`** (yaklaşık 1 GB). Pi'de bellek sıkışırsa yedek olarak `qwen2.5:0.5b`. Model adı `.env` ile değişir (`LLM_MODEL`). | Aşağıdaki LLM bölümüne bakın: gpt-oss bu donanımlarda çalışmıyor. |
| Ödeme modeli | **Bireysel hesap ön ödemeli** (bakiye yükle, kullan; kullanım faturası yok), **kurumsal hesap sonradan ödemeli** (aylık kullanım faturası, bugünkü model). Ayrıntılar aşağıdaki "Ödeme modeli" bölümünde. | Kullanıcının isteği; tasarım Yavuz'un #8'deki önerisine dayanıyor. Yeni tablo gerekmez. |

## Ödeme modeli: ne değişiyor?

Bugün iki hesap türü de aynı şekilde ödüyor: ay sonunda kullanım faturası kesilir, sonra ödenir (sonradan ödeme). Beta'da hesap türüne göre ikiye ayrılıyor:

| | Bireysel hesap | Kurumsal hesap |
| --- | --- | --- |
| Model | **Ön ödemeli:** önce bakiye yükle, sonra kullan | **Sonradan ödemeli:** kullan, ay sonunda fatura gelir, sonra öde (bugünkü model) |
| Kullanım faturası | **Kesilmez** | Her kapanan ay için kesilir (`sp_invoice_generate`) |
| Ödeme ne zaman? | Kullanımdan **önce**, bakiye yüklerken | Kullanımdan **sonra**, fatura geldiğinde |
| Kayıt | Her yükleme `invoice` (`kind='topup'`) + başarılı `payment` olarak tek transaction'da yazılır (`sp_topup`) | `invoice` (`kind='usage'`) + bir ya da daha fazla `payment` (kısmi ödeme var) |
| İstek başlarken | Bakiye kontrol edilir; istek için en fazla $1 ayrılır (`reserved_amount`); bakiye yetersizse `45113 INSUFFICIENT_CREDIT` | Bakiye kontrolü yok; sadece kapasite kontrolü |
| İstek bitince | Gerçek maliyet bakiyeden düşer; ayrılan tutardan fazlası kesilemez | Maliyet isteğe yazılır, ay sonunda faturaya girer |
| Bakiye | Saklanmaz, her seferinde hesaplanır: başarılı yüklemeler − başarılı isteklerin maliyeti − çalışan isteklerin ayrılmış tutarı (`fn_customer_available_credit`) | Yok |
| Abonelik ve indirim | Beta'da yok (0. gün kararı D6) | Var; indirim faturaya kesim sırasında uygulanır |
| Arayüz | "Bakiye" ekranı: güncel bakiye, yükleme formu, yükleme geçmişi, harcama özeti | Bugünkü "Faturalandırma" ekranı: abonelik, indirimler, faturalar, ödeme ekranı |

**Ödeme yöntemi (0. gün kararı):** Gerçek para alınmaz. İki seçenek var:

1. **Simülasyon (öneri):** Bugünkü ödeme ekranı gibi. Kart bilgisi istenmez; "Öde" düğmesi `payment` kaydını başarılı ya da başarısız (simülasyon) olarak yazar. Ek bağımlılık yok, Pi'de internet gerekmez.
2. **Ödeme sağlayıcısının test modu** (ör. Stripe ya da iyzico sandbox): Gerçek ödeme ekranı akışı olur, ama test anahtarları, internet ve webhook gerekir. Öneri: Sprint 3.

İki seçenekte de `payment.reference` tekrar gönderime karşı güvenli kalır: aynı referansla ikinci çağrı yeni kayıt açmaz.

**Mevcut verinin geçişi:** Seed'deki bireysel müşterinin geçmiş kullanım faturaları silinmez; finansal geçmiş değişmez. Beta'dan itibaren bireysel hesaba yeni kullanım faturası kesilmez, açılış bakiyesi sıfırdır (ya da D5 kararına göre hoş geldin kredisi).

**Bu değişikliğin dokunduğu görevler:** D1–D6 (aşağıda), U2 (`reserved_amount`), Y4–Y5 (yükleme, bakiye, ekranlar).

## LLM: neden gpt-oss değil, ne çalışacak?

- **gpt-oss-20b** (gpt-oss ailesinin en küçüğü) yaklaşık 16 GB bellek istiyor. Pi 5 8 GB'ta GPU olmadan çalışmaz; SSD'ye swap ile yüklense bile token başına saniyeler sürer. Bu laptop (13.7 GB RAM, ayrı GPU yok) için de sınırda ve yavaş. gpt-oss-120b hiç söz konusu değil.
- **Her model için ayrı LLM çalıştırmak mümkün değil:** her biri ayrı bellek ister. Bunun yerine katalogdaki her model (Claude, GPT, Gemini…) arka planda **aynı yerel modele** gider. İstek kaydında hem seçilen katalog modeli hem gerçekte çalışan model tutulur.
- **`qwen2.5:1.5b`:**
  - Ollama hem Windows'ta hem Raspberry Pi OS 64-bit'te (ARM64) çalışır.
  - Model yaklaşık 1 GB; RAM'de 1.5–2 GB yer kaplar.
  - Pi 5'te CPU ile saniyede birkaç token, bu laptopta daha hızlı.
  - Türkçe yanıt verebilir.
- **Ölçüm:** Ollama her yanıtta giriş (`prompt_eval_count`) ve çıkış (`eval_count`) token sayısını döner. Beta'da token sayıları gerçek olur, ama cache hit her zaman 0'dır.
- **Maliyet:** Kullanıcının seçtiği katalog modelinin fiyatıyla hesaplanır. Böylece fiyat ve fatura mantığı gerçek veriyle denenir.
- **Kapasite:** İki sınır birlikte uygulanır:
  - Sağlayıcı bazlı `max_instances`, yani mevcut mantık.
  - Ollama'nın gerçek eşzamanlılığı (`OLLAMA_NUM_PARALLEL`, Pi'de 1–2). Bu ikincisi, FastAPI'de genel bir semafor olarak uygulanır.
- **İleride:** 16 GB+ bir makine ya da barındırılan bir API bulunursa sadece `LLM_BASE_URL` ve `LLM_MODEL` değişir, kod aynı kalır.

## Raspberry Pi 5 dağıtım notları

- **İşletim sistemi:** Raspberry Pi OS **64-bit** şart; Ollama ve MySQL ARM64 ister.
- **MySQL:** Raspberry Pi OS depolarında MySQL değil MariaDB var. MariaDB bu şemayla birebir uyumlu değil (CHECK, generated column ve `CAST(... AS BINARY)` davranışları farklı). MySQL bu yüzden **Docker'da `mysql:8.4` (arm64)** olarak çalıştırılır.
- **Bellek bütçesi (8 GB):**

  | Bileşen | Yaklaşık bellek |
  | --- | --- |
  | MySQL | 0.5–1 GB (`innodb_buffer_pool_size` 256–512 MB) |
  | FastAPI | 0.2 GB |
  | Ollama + model | 2 GB |
  | Pi'deki diğer sunucular | ~4 GB |

  Diğer sunucular 4 GB'tan fazla kullanıyorsa 0.5B modele geçilir.
- **Disk:** Veriler 512 GB M.2 SSD'de tutulur (MySQL volume ve Ollama model klasörü). SD kart kullanılmaz.
- **Servisler:** Üç servis, Pi açılınca kendiliğinden başlar: `ollama` (systemd), `mysql` (Docker, `restart: unless-stopped`) ve `ukus-api` (systemd + uvicorn).

## Sorularınızın cevapları: şu an ne var, ne eksik?

### Sağlayıcılar (supplier)

- **Var mı?** Evet. Ara rapor "model sağlayıcıları için ayrı bir yönetim arayüzü" istiyor ve proje kapsamında. Arayüzde ayrı bir **"Sağlayıcı arayüzü"** menüsü var: sağlayıcı seçme ve ekleme, ad ve e-posta, model ekleme ve yayından kaldırma, fiyat dönemleri, kapasite ve toplu kullanım istatistikleri. Veritabanında `provider` tablosu ve kapasite yordamları hazır.
- **Nasıl yönetiliyor?** Şu an **herkes** menüden her sağlayıcıyı seçip düzenleyebiliyor. Giriş yok; kimin hangi sağlayıcı adına işlem yaptığı belli değil. Yeni sağlayıcı ekleme de herkese açık.
- **Eksikler:**
  - Sağlayıcı girişi (`provider` tablosunda hesap sütunları).
  - Sağlayıcının sadece kendi verisini görmesi.
  - Yeni sağlayıcıyı ve onun ilk hesabını kimin açacağı. Öneri: platform yöneticisi.
  - Platform yöneticisi rolü. Tablo eklenmez: `.env` içindeki tek bir yönetici hesabı.

### Kurumsal (organizasyon) kullanıcıları

- **Şu an:** Sol üstteki seçiciden kurumsal müşteriye "geçiliyor"; giriş yok. Üyeler (`org_user`) ve roller (yönetici, geliştirici, görüntüleyici) tanımlı, ama **rol hiçbir yerde uygulanmıyor:** görüntüleyici de her şeyi değiştirebiliyor.
- **Eksikler:**
  - `org_user` için parola ve giriş.
  - Kurumsal kayıt akışı: `customer` + `organization` + **ilk yönetici** `org_user` tek transaction'da oluşmalı. Bugünkü `sp_customer_create` ilk yöneticiyi oluşturmuyor.
  - Üye davet etme. E-posta sunucusu yok; beta'da yönetici üyeyi geçici parolayla ekler, üye ilk girişte parolasını değiştirir.
  - Rol yetkileri sunucuda uygulanmalı.
  - Üye çıkarılınca girişi kapanmalı.
  - **E-posta benzersizliği:** `org_user.email` bugün sadece aynı organizasyon içinde benzersiz. Giriş e-postayla yapılacaksa bu, bütün sistemde benzersiz olmalı (bkz. 0. gün kararları).

### Bireysel kullanıcılar ve hesap işlemleri

- **Şu an:** Hiç hesap işlemi yok: kayıt, giriş, çıkış, parola, profil, hesap kapatma. Müşteriler seed verisinden geliyor.
- **Eksikler:**
  - Kayıt (e-posta, ad, parola) ve giriş/çıkış.
  - Parola değiştirme.
  - Profil düzenleme.
  - Hesabı kapatma. Geçmiş kayıtlar silinmez: `disabled_at` ile hesap kapanır.
  - Kayıtta otomatik oluşanlar: varsayılan proje, ilk API anahtarı ve bakiye.
  - Parola sıfırlama. E-posta sunucusu olmadığı için beta'da sadece platform yöneticisi sıfırlar.

## Bütün eksikler

Öncelikler: **P0** beta için şart; **P1** beta'da olmalı, son haftaya kalabilir; **P2** zaman kalırsa, yoksa Sprint 3.

### A. Backend (FastAPI)

| # | Eksik | Öncelik |
| --- | --- | --- |
| A1 | FastAPI uygulaması yok. Bugün sadece Node'da `GET /api/health` var. | P0 |
| A2 | MySQL bağlantı havuzu yok. Her bağlantıda `time_zone='+00:00'` ve katı `sql_mode` uygulanmalı (`00_database.sql` şartı). | P0 |
| A3 | Yapılandırma yok: `.env` / `.env.example` (DB, `SESSION_SECRET`, `LLM_BASE_URL`, `LLM_MODEL`, yönetici hesabı). | P0 |
| A4 | Hata eşleme yok. Yordamların `MYSQL_ERRNO` kodları (451xx, 452xx, 453xx) HTTP koduna ve Türkçe mesaja çevrilmeli. | P0 |
| A5 | Statik dosyaların FastAPI'den sunulması, `serve.mjs`/`server/`'ın kaldırılması, README ve `requirements.txt`'nin güncellenmesi (fastapi, uvicorn, MySQL sürücüsü, parola özeti kütüphanesi, httpx). | P0 |
| A6 | API sözleşmesi belgesi yok (`docs/api.md`): URL'ler, camelCase JSON, hata gövdesi `{ error, code, message }`. FastAPI'nin `/docs` sayfası bunu tamamlar. | P0 |
| A7 | DTO eşlemesi yok: `providerId ↔ provider_id`, `maxInstances ↔ max_instances`, arayüz rolleri `Yönetici/Geliştirici/Görüntüleyici` ↔ DB `admin/developer/viewer`. | P0 |
| A8 | Uzun süren istekler için heartbeat ve `sp_inference_reap_stale` zamanlayıcısı FastAPI tarafında yok. DB olayı (`ev_inference_reap_stale`) `event_scheduler=ON` ister. | P1 |
| A9 | Dışarıdan kullanım için API anahtarıyla çalışan, OpenAI uyumlu bir uç nokta (`POST /v1/chat/completions`, `Authorization: Bearer uk_...`) yok. Arayüzdeki kod örneği bugün `api.example.com`'u gösteriyor. | P1 |

### B. Hesap, giriş ve yetki

| # | Eksik | Öncelik |
| --- | --- | --- |
| B1 | Giriş sütunları yok: `individual_user`, `org_user` ve `provider` için `password_hash`, `disabled_at`, `last_login_at` (+ `org_user.must_change_password`). | P0 |
| B2 | Kayıt yordamları: bireysel (`customer` + `individual_user` + varsayılan proje) ve kurumsal (`customer` + `organization` + ilk yönetici `org_user` + varsayılan proje), ikisi de tek transaction'da. | P0 |
| B3 | Giriş/çıkış, imzalı oturum çerezi, parola özeti (argon2 ya da bcrypt), basit giriş denemesi sınırı. | P0 |
| B4 | Sunucu tarafında yetki: her uç nokta müşteriyi istemciden değil oturumdan alır; başka müşterinin verisi 404 döner; kurumsal rol kontrolleri; sağlayıcı sadece kendi modelleri. | P0 |
| B5 | Arayüzde giriş, kayıt (bireysel/kurumsal seçimi) ve çıkış ekranları; demo "müşteri seçici" kaldırılır. | P0 |
| B6 | Sağlayıcı girişi ve sağlayıcı panelinin sadece kendi verisini göstermesi. | P0 |
| B7 | Platform yöneticisi: sağlayıcı ve ilk sağlayıcı hesabı oluşturma, parola sıfırlama. | P1 |
| B8 | Kurumsal üye ekleme (geçici parola), rol değiştirme, üyeyi çıkarınca girişin kapanması; ilk girişte parola değişimi. | P1 |
| B9 | Parola değiştirme, profil düzenleme, hesabı kapatma (`disabled_at`). | P1 |
| B10 | DB uygulama hesabı ve rolü (`ukus_app`): sadece `SELECT` ve yordamlarda `EXECUTE`; finans ve inference tablolarına doğrudan yazma yok. Bugün rol sadece Anıl'ın kimlik alanı için var. | P1 |

### C. Inference ve LLM

| # | Eksik | Öncelik |
| --- | --- | --- |
| C1 | Ollama entegrasyonu: FastAPI → `LLM_BASE_URL`, akış halinde yanıt (SSE), zaman aşımı, Ollama kapalıysa anlaşılır hata. | P0 |
| C2 | İstek yaşam döngüsü gerçek akışa bağlanmalı: `sp_inference_reserve` → Ollama → `sp_inference_finish` (başarılı/hata/iptal). Kullanıcı durdurursa Ollama isteği de kesilir. | P0 |
| C3 | İstek kaydında gerçekte çalışan model (`served_model`, ör. `qwen2.5:1.5b`) ayrıca tutulur. Bu, `inference_request` tablosuna yeni bir sütun eklemek demek. | P0 |
| C4 | Sohbet geçmişi: oturumlar bugün sadece tarayıcı belleğinde. Beta'da sayfa yenilenince sohbet kaybolursa kabul edilebilir mi? Öneri: mesaj içeriği DB'de tutulmaz (19 tablo, gizlilik); sadece istek kayıtları kalır. | P0 karar |
| C5 | Gerçek eşzamanlılık sınırı (Ollama semaforu) ile sağlayıcı `max_instances` limitinin birlikte uygulanması; kuyruk yok, dolunca anlaşılır ret. | P1 |
| C6 | Arayüzde beta etiketi: "Beta: bütün modeller Qwen2.5 1.5B'ye yönlendirilir". | P0 |

### D. Faturalama ve bakiye

| # | Eksik | Öncelik |
| --- | --- | --- |
| D1 | Ön ödeme: `invoice.kind` (`usage` / `topup`), `sp_topup` (aynı referansla tekrar çağrıda yeni kayıt açmaz), `fn_customer_available_credit` (saklanmaz, hesaplanır). | P0 |
| D2 | `inference_request.reserved_amount`: `sp_inference_reserve` bireysel müşteride müşteri satırını kilitler, en fazla $1 ayırır; bakiye yetersizse `45113 INSUFFICIENT_CREDIT`. `sp_inference_finish` maliyeti ayrılan tutarla sınırlar; guard tetikleyicisi bu sütunun değişmesini engeller. | P0 |
| D3 | Bireysel müşteriye kullanım faturası kesilmez: `sp_invoice_generate` bireysel müşteriyi reddeder ya da atlar. | P0 |
| D4 | Arayüz, bireysel hesap için: bakiye paneli, bakiye yükleme formu (sahte ödeme, kart bilgisi istenmez), "Yetersiz bakiye" uyarısı, yükleme geçmişi. Kurumsal hesapta mevcut fatura ve ödeme ekranları API'ye bağlanır. | P0 |
| D5 | Yeni bireysel hesaba hoş geldin kredisi (ör. $1), demo kolaylığı için. | P1 karar |
| D6 | Abonelik ve indirim bireysel hesapta ne olacak? Öneri: beta'da bireysel hesapta abonelik ve indirim yok; ikisi de sadece kurumsal hesaplarda. | P0 karar |
| D7 | Plan tablosu (#8 önerisi 2, 20. tablo): ücret ve kredi. Öneri: Sprint 3. | P2 |
| D8 | Yuvarlama tutarsızlığı: arayüz indirimi sente, `sp_invoice_generate` 8 ondalığa yuvarlıyor. Tek bir kurala bağlanmalı. | P1 |
| D9 | Arayüz faturada "kesim anındaki oran" yazıyor, oysa hem arayüz hem SQL dönem başında geçerli indirimleri kullanıyor. Metin düzeltilmeli. | P2 |

### E. Ön yüz

| # | Eksik | Öncelik |
| --- | --- | --- |
| E1 | Ortak API istemcisi (`src/api.js`): `fetch` sarmalayıcı, oturum, hata gösterimi. Arayüz bugün hiçbir yerde `fetch` çağırmıyor. | P0 |
| E2 | Ekranların API'ye bağlanması, öncelik sırasıyla: giriş/kayıt → çalışma alanı → istek kayıtları → API anahtarları → projeler → bakiye/faturalar → genel bakış → modeller → sağlayıcı paneli → organizasyon → MCP. | P0 → P1 |
| E3 | `src/data/*.js` demo verisi sadece testlerde ve API yokken kullanılır; jsdom testleri (`npm test`) API'siz çalışmaya devam eder. | P0 |
| E4 | Genel bakış ve sağlayıcı istatistikleri bugün tarayıcıda JS ile hesaplanıyor; SQL view'larından gelmeli (`v_usage_daily`, `v_provider_model_stats`). | P1 |

### F. Veritabanı, test ve süreç (testlerde görülenler)

| # | Eksik | Öncelik |
| --- | --- | --- |
| F1 | `run_ural.mjs`: #8 sonrası gerçek `invoice` tablosu yüzünden `ural_tests.sql:238`'de FK 1452 bekleniyor. Düzeltme: `project` varsa `anil_seed.sql`, gerçek invoice varsa `ural_seed`'den sonra `yavuz_seed.sql` yüklenir. | P0 |
| F2 | `run_anil.mjs` MySQL 8.4 dışında duruyor; herkeste 8.0 var. Durmak yerine uyarı vermeli. | P0 |
| F3 | Tek kurulum komutu yok. README'deki uzun `mysql ... source ...` satırı yerine `python -m tools.db_setup` (ya da eşdeğeri), isteğe bağlı `--reset`. | P0 |
| F4 | Tek test komutu yok: üç SQL test dosyası, eşzamanlılık senaryoları ve FastAPI testleri (pytest) tek özetle. | P0 |
| F5 | Bu sprintin şema değişiklikleri (B1, C3, D1, D2) mevcut dosyalara sahipleri tarafından eklenir, testleri yazılır. Temiz kurulumda 19 tablo korunur. | P0 |
| F6 | `50_business_rules.sql` tek dosyada; üç kişi aynı dosyaya yazıyor. `50_rules_inference.sql` ve `51_rules_billing.sql` olarak bölünmeli. Bu sprintte o dosyaya çok yazılacağı için **1. gün** yapılır. | P0 |
| F7 | CI yok (`.github/workflows` yok): Node testleri, `npm run check`, pytest, `mysql:8.0` servisiyle DB kurulumu ve testleri. | P1 |
| F8 | main korumasız: bu sprintte bir kez yanlışlıkla doğrudan merge ve bir kez force-push oldu. Branch protection (en az 1 onay, doğrudan push ve force-push kapalı). | P0 |
| F9 | Seed az ve ön yüzle aynı değil. Beta için temiz bir başlangıç seed'i yeterli: sağlayıcılar, modeller, fiyatlar, yönetici ve örnek hesaplar. Ön yüzdeki deterministik Ağustos–Ekim geçmişinin SQL'e aktarılması opsiyonel. | P1 / P2 |
| F10 | Performans kanıtı yok: `running` sayımı, istek listesi filtreleri ve view'lar için EXPLAIN raporu (`docs/sorgu-planlari.md`). | P2 |
| F11 | MySQL sürüm kuralı belgelerde net değil: "8.4 hedef, 8.0.4x uyumlu". | P0 |

### G. Dağıtım (Pi)

| # | Eksik | Öncelik |
| --- | --- | --- |
| G1 | Pi kurulum rehberi (`docs/pi-kurulum.md`): 64-bit OS, SSD, Docker `mysql:8.4`, Ollama ve model indirme, Python ortamı, systemd servisleri, `.env`. | P0 |
| G2 | Yerel geliştirme için de aynı adımlar: Windows'ta Ollama, `ollama pull qwen2.5:1.5b`, uvicorn ile çalıştırma; README'de "Çalıştırma" bölümü FastAPI'ye göre güncellenir. | P0 |
| G3 | Yedekleme: MySQL dökümü (`mysqldump`) için günlük cron. | P2 |
| G4 | Ağ: beta Pi'nin yerel ağında (`http://<pi-ip>:8000`) çalışır. İnternete açılacaksa HTTPS ve ters vekil (Caddy/nginx) gerekir. Öneri: Sprint 3. | P2 |

## Sprint 0. gün: ortak kararlar (üçü birlikte, yaklaşık 1 saat)

1. **E-posta benzersizliği:** Giriş e-postası bütün sistemde benzersiz mi olsun? Öneri: evet; bir kişi aynı e-postayla iki organizasyonda üye olamaz. Bireysel, kurumsal üye ve sağlayıcı e-postaları birbiriyle çakışamaz; bunu kayıt yordamları kontrol eder.
2. **C4:** Sohbet içeriği tutulacak mı? Öneri: hayır.
3. **D5:** Hoş geldin kredisi verilecek mi?
4. **D6:** Bireysel hesapta abonelik ve indirim olacak mı?
5. **D7:** Plan tablosu bu sprintte mi? Öneri: Sprint 3.
6. **Ödeme yöntemi:** simülasyon mu, ödeme sağlayıcısının test modu mu? Öneri: simülasyon.
7. **Süre:** 3 hafta mı, yoksa 2 hafta + sadece P0 mı?
8. **Branch protection** açılır (F8).
9. **API sözleşmesi** (A6) taslağı birlikte yazılır.

## Görev dağılımı

### Ural Şenyılmaz — inference, LLM, modeller, sağlayıcı

| # | Görev | Kabul ölçütü |
| --- | --- | --- |
| U1 | F1: `run_ural.mjs` düzeltmesi. **1. gün, küçük ayrı PR** | `run_ural.mjs` 8.0.46'da yeşil |
| U2 | C3 + D2: `inference_request.served_model` ve `reserved_amount` sütunları, `sp_inference_reserve`/`finish` değişiklikleri (Yavuz'un `fn_customer_available_credit` fonksiyonunu kullanır), guard tetikleyicisi, testler | Yetersiz bakiyede `45113`; maliyet ayrılan tutarı aşamaz; testler yeşil |
| U3 | C1 + C2: FastAPI `inference` modülü: reserve → Ollama akışı (SSE) → finish; durdurma, zaman aşımı, Ollama kapalıysa hata | Çalışma alanından mesaj gönderilir, yanıt akarak gelir, istek kaydında gerçek token sayıları ve maliyet görünür |
| U4 | C5 + C6 + A8: Ollama semaforu, beta etiketi, heartbeat ve reap zamanlayıcısı | İki sekmeden aynı anda istek gönderilince sınır uygulanır; kapatılan sekmenin isteği zaman aşımıyla kapanır |
| U5 | Modeller, fiyatlar, API anahtarları ve istek kayıtları API'leri + bu ekranların bağlanması (E2) | Modeller, anahtarlar ve kayıtlar ekranları DB'den beslenir; düz anahtar sadece bir kez gösterilir |
| U6 | B6: Sağlayıcı paneli API'si (Anıl'ın giriş altyapısıyla); sağlayıcı sadece kendi modelleri, fiyatları ve istatistikleri | Sağlayıcı A, sağlayıcı B'nin modelini düzenleyemez (403) |
| U7 | (P1) A9: OpenAI uyumlu `/v1/chat/completions` (API anahtarıyla); arayüzdeki kod örneği gerçek adresi gösterir | `curl` ile `uk_` anahtarıyla istek atılır, istek kaydı oluşur |
| U8 | (P1/P2) MCP API'si; E4 view'ları; F10 EXPLAIN raporu | |

### Anıl Serdar Ünal — hesap, giriş, yetki, kimlik

| # | Görev | Kabul ölçütü |
| --- | --- | --- |
| A-1 | F2: `run_anil.mjs` 8.0'da uyarı versin. **1. gün, küçük ayrı PR** | `run_anil.mjs` 8.0.46'da yeşil |
| A-2 | B1 + B2: giriş sütunları, `sp_signup_individual`, `sp_signup_organization` (ilk yönetici dahil), sistem genelinde e-posta kontrolü, testler | Kurumsal kayıtta ilk yönetici oluşur; aynı e-postayla ikinci kayıt reddedilir; 19 tablo korunur |
| A-3 | B3 + B4: FastAPI `auth` modülü: parola özeti, giriş/çıkış, imzalı oturum çerezi, `current_user` bağımlılığı (bireysel / kurumsal üye + rol / sağlayıcı / yönetici), giriş denemesi sınırı | Oturumsuz `/api/*` → 401; başka müşterinin kaynağı → 404; görüntüleyici rolüyle yazma → 403 |
| A-4 | B5 + E1: `src/api.js`, giriş/kayıt/çıkış ekranları, demo müşteri seçicinin kaldırılması | Yeni kullanıcı kayıt olur, çıkış yapıp tekrar girer, verisi durur |
| A-5 | Projeler, organizasyon, takım ve üye API'leri + ekranları; B8 üye ekleme (geçici parola) ve rol değiştirme | Kurumsal yönetici üye ekler; üye geçici parolayla girip parolasını değiştirir; çıkarılan üye giremez |
| A-6 | (P1) B7 platform yöneticisi (`.env` hesabı): sağlayıcı ve sağlayıcı hesabı oluşturma, parola sıfırlama; B9 parola, profil, hesap kapatma | |
| A-7 | (P1) B10 `ukus_app` DB rolü; FastAPI bu hesapla bağlanır | Uygulama hesabıyla `INSERT INTO invoice` → 1142 |

### Yavuz Selim Oktar — FastAPI iskeleti, bakiye/faturalama, kurulum, CI, dağıtım

| # | Görev | Kabul ölçütü |
| --- | --- | --- |
| Y1 | F6: `50_business_rules.sql`'i bölmek, kurulum sırası, CONTRIBUTING. **1. gün, küçük ayrı PR, diğer DB PR'larından önce birleşir** | Davranış değişmez; bütün testler yeşil |
| Y2 | A1–A5: FastAPI iskeleti: uygulama, yapılandırma, DB havuzu (UTC + `sql_mode`), hata eşleme, statik dosyalar, `/api/health` (DB ve Ollama durumu), `serve.mjs`/`server/` kaldırma, `requirements.txt` ve README. **2–3. gün; herkes bunun üzerine yazar** | `uvicorn` ile tek komutta arayüz ve `/api/health` → `{"database":"ok","llm":"ok"}` |
| Y3 | F3 + F4: tek kurulum komutu ve tek test komutu (SQL testleri + pytest) | Temiz bir makinede iki komutla kurulum ve test |
| Y4 | D1 + D3: `invoice.kind`, `sp_topup`, `fn_customer_available_credit`, bireysel müşteriye kullanım faturası kesilmemesi, testler | Aynı referansla iki yükleme tek kayıt; bireysel müşteriye `sp_invoice_generate` fatura kesmez |
| Y5 | D4: bakiye ve faturalama API'leri + ekranları: bireysel için bakiye, yükleme ve geçmiş; kurumsal için abonelik, indirim, fatura, ödeme | Bireysel kullanıcı bakiye yükler ve konuşur; bakiye bitince "Yetersiz bakiye" görür; kurumsal kullanıcı faturasını öder |
| Y6 | G1 + G2: Pi kurulum rehberi, Docker `mysql:8.4`, systemd servisleri, `.env.example` | Pi yeniden başlatılınca uygulama kendiliğinden ayağa kalkar |
| Y7 | (P1) F7 CI; D8 yuvarlama kuralı; F9 beta seed'i | PR'larda kontroller görünür |

### Ortak

- **Ekran bağlama (E2):** Her kişi kendi alanının `src/<alan>.js` dosyasını `src/api.js` üzerinden bağlar. Genel bakış ekranı Yavuz'da kalır (CONTRIBUTING'deki sahiplik).
- **Testler:** Her yeni uç nokta için en az bir olumlu ve bir olumsuz pytest; her yeni yordam için SQL testi.

## Bağımlılık sırası

```
Gün 0      : kararlar, branch protection, API sözleşmesi
Gün 1      : Y1 (50 bölme) ─► U1, A-1 (test çalıştırıcıları)
Gün 2-3    : Y2 (FastAPI iskeleti) ─┬─► A-3 (auth) ─► herkesin uç noktaları
             A-2, U2, Y4 (şema)  ───┘   Ollama'yı herkes kendi makinesine kurar
Gün 4-9    : U3, U5, A-4, A-5, Y5 (uç noktalar + ekranlar), Y3
Gün 10-12  : U6, U4, Y6 (Pi), P1 işler
Gün 13-15  : Pi'de uçtan uca deneme, hata düzeltme, demo, rapor
```

Y2 (FastAPI iskeleti) ile A-3 (giriş) bütün uç noktaları blokluyor. Bunlar bitene kadar Ural ve Yavuz şema değişikliklerini (U2, Y4) ve testlerini yazar, Anıl kayıt yordamlarını (A-2) yazar.

## Çalışma kuralları

- main'e doğrudan push ve force-push yok; her iş kendi branch'inde, PR ile girer, bir kişi onaylar.
- PR açmadan önce: `npm.cmd test`, `npm.cmd run check`, DB'ye dokunduysa DB testleri, backend'e dokunduysa pytest. Sonuçlar ve MySQL sürümü PR açıklamasına yazılır.
- Bir görev, bir PR. Kural dosyalarına dokunan PR'lar sırayla birleştirilir.
- `.env`, parola, gerçek anahtar ve gerçek kullanıcı verisi commit edilmez.

## Sprint sonu kabul (beta demo senaryosu)

Pi'de, temiz kurulumdan sonra:

1. `http://<pi-ip>:8000` açılır; `/api/health` → `database: ok`, `llm: ok`.
2. **Bireysel:** Kayıt olunur, varsayılan proje ve API anahtarı hazır gelir. $5 yüklenir. Çalışma alanında "Claude Opus" seçilir, Türkçe bir soru sorulur, yanıt akarak gelir. Beta etiketi yanıtın Qwen2.5'ten geldiğini gösterir. İstek kayıtlarında gerçek token sayıları ve maliyet görünür, bakiye düşer. Bakiye bitince yeni istek "Yetersiz bakiye" ile reddedilir. Bireysel hesaba fatura kesilmez.
3. **Kurumsal:** Organizasyon kaydı açılır; kayıt olan kişi yönetici olur. Bir üye geçici parolayla eklenir; üye girip parolasını değiştirir ve konuşur. Görüntüleyici rolündeki üye API anahtarı oluşturamaz. Kapanan dönem için fatura kesilir ve ödenir.
4. **Sağlayıcı:** Platform yöneticisi bir sağlayıcı hesabı açar. Sağlayıcı girer, sadece kendi modellerini ve toplu istatistiklerini görür, yeni fiyat dönemi açar.
5. Pi yeniden başlatılır; uygulama kendiliğinden açılır ve veriler durur.
6. Bütün testler (Node, SQL, pytest) yeşil.
