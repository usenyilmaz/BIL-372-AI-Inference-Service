# UKUŞ AI Console

BİL 372 ara raporundaki AI inference hizmeti için, OpenCode benzeri bir geliştirici çalışma alanı. Seçilen **C / Studio** tasarımı; Türkçe, mobil uyumlu ve etkileşimli **ön yüz prototipi**.

MySQL şeması (19 tablo, yordamlar, seed ve testler) `db/` altında hazırdır, ama arayüz henüz veritabanına bağlı değildir. Bağlantı [Sprint 2](docs/sprint-2-veritabani.md) kapsamındadır. Kimlik doğrulama, gerçek inference, MCP sunucusu veya ödeme entegrasyonu yoktur. Demo veriler sayfa belleğinde tutulur; yenilemeyle sıfırlanır. Yalnızca tema tercihi tarayıcıda saklanır. Model adları temsilidir; fiyatlar, istatistikler ve faturalar örnektir.

## Temalar

Sağ üstteki tema düğmesiyle **Studio (açık)** ve **Obsidian (koyu)** arasında geçiş yap. İlk açılışta Obsidian seçilir; sonraki açılışlarda tercih hatırlanır. Tema değiştirmek sohbeti, yazılan mesajı veya sayfa durumunu sıfırlamaz. Tarayıcı depolaması kapalı olduğunda geçiş yine çalışır; tercih kaydedilmez.

Geçici alternatif prototipler ve tasarım galerileri kaldırılmıştır.

## MySQL görev planı

Veritabanı için MySQL kullanılacak. Ara rapordaki 19 tablonun oluşturulması Anıl Serdar Ünal (8), Ural Şenyılmaz (6) ve Yavuz Selim Oktar (5) arasında paylaştırılmıştır. Görev kapsamları, bağımlılık sırası, sağlayıcı instance kapasitesi ve kabul ölçütleri aşağıdaki belgelerde açıklanır:

- [Görev dağılımı PDF](output/pdf/ukus-mysql-is-dagilimi.pdf)
- [Düzenlenebilir belge kaynağı](docs/mysql-is-dagilimi.md)

Tablolar ve yordamlar yazıldı ve `main`'e birleşti; uygulamanın veritabanına bağlanması henüz yapılmadı. PDF, `python tools/build_mysql_assignment_pdf.py` ile yeniden üretilebilir. Bu araç `reportlab` paketini (`requirements.txt`) ve Türkçe destekli bir sistem yazı tipini ister.

## Kurulum

Tüm sürüm gereksinimleri [requirements.txt](requirements.txt) içinde listelenir. Kısaca:

| Araç | Sürüm | Gerekli mi? |
| --- | --- | --- |
| Git | 2.40+ | Evet |
| Node.js (npm ile birlikte) | 20 LTS veya üzeri | Evet |
| MySQL Server + `mysql` istemcisi | 8.0.4x veya 8.4 | Sadece veritabanı adımları için |
| Python | 3.9+ | İsteğe bağlı (`serve.py`, PDF aracı) |

### 1. Araçları kur

**Windows** (PowerShell):

```powershell
winget install Git.Git
winget install OpenJS.NodeJS.LTS
winget install Python.Python.3.12
```

MySQL için [MySQL Installer](https://dev.mysql.com/downloads/installer/)'ı indir, **MySQL Server** ve **MySQL Shell/Client** seç, kurulumda bir root parolası belirle. Kurulumdan sonra açık terminalleri kapatıp yeniden aç ki `PATH` güncellensin.

> **PowerShell notu:** Windows PowerShell betik çalıştırmayı varsayılan olarak engelleyebilir. Bu durumda `npm` komutları `npm.ps1 cannot be loaded because running scripts is disabled on this system` hatası verir. Bu README'deki `npm` komutlarını PowerShell'de `npm.cmd` olarak yaz (`npm.cmd install`, `npm.cmd run dev`, `npm.cmd test`) ya da bir kez `Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned` çalıştır. Command Prompt ve Git Bash'te bu kısıtlama yoktur.

Windows'ta `mysql` komutu genelde `PATH`'te olmaz. Her yeni terminalde şunu çalıştır ya da bu klasörü kalıcı olarak `PATH`'e ekle:

```powershell
$env:Path += ";C:\Program Files\MySQL\MySQL Server 8.0\bin"
```

**macOS** (Homebrew):

```bash
brew install git node mysql@8.4 python
brew services start mysql@8.4
```

**Ubuntu / Debian:**

```bash
sudo apt install git mysql-server python3 python3-venv
```

Ubuntu'nun kendi `nodejs` paketi çoğu sürümde 20'den eskidir. Node.js'i [nodejs.org](https://nodejs.org/) ya da [nvm](https://github.com/nvm-sh/nvm) ile kur.

Kurulumu doğrula:

```bash
git --version
node -v
npm -v
mysql --version
```

`node -v` en az `v20` göstermeli; `mysql --version` 8.0 veya 8.4 göstermeli.

### 2. Depoyu klonla ve bağımlılıkları kur

```bash
git clone https://github.com/usenyilmaz/BIL-372-AI-Inference-Service.git
cd BIL-372-AI-Inference-Service
npm install
```

`npm install` sadece test bağımlılığını (`jsdom`) kurar; uygulamanın kendisi paket gerektirmez.

### 3. (İsteğe bağlı) Python paketleri

Sadece görev dağılımı PDF'ini yeniden üreteceksen gerekir:

```powershell
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
```

Bu komutlar sanal ortamı etkinleştirmeden çalışır, yani PowerShell'in betik kısıtlamasına takılmaz. PDF aracını da aynı yolla çalıştır: `.venv\Scripts\python.exe tools/build_mysql_assignment_pdf.py`. macOS/Linux'ta `source .venv/bin/activate` ile etkinleştirip `pip install -r requirements.txt` yazman yeterli.

### 4. (İsteğe bağlı) Veritabanını kur

Arayüz henüz veritabanını kullanmıyor; bu adım SQL tarafında çalışacaklar içindir. Depo klasöründeyken aşağıdaki komut `ukus` veritabanını **silip yeniden oluşturur**, 19 tabloyu ve yordamları kurar ve örnek verileri yükler. Dosya sırası önemlidir (bağımlılıklar için [docs/mysql-is-dagilimi.md](docs/mysql-is-dagilimi.md)). Komut root parolasını sorar.

```bash
mysql -u root -p --default-character-set=utf8mb4 -e "DROP DATABASE IF EXISTS ukus; CREATE DATABASE ukus CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci; USE ukus; source db/00_database.sql; source db/10_identity.sql; source db/seed/anil_seed.sql; source db/20_models_access.sql; source db/30_billing.sql; source db/40_inference.sql; source db/50_business_rules.sql; source db/51_rules_billing.sql; source db/seed/ural_seed.sql; source db/seed/yavuz_seed.sql"
```

Kurulumu doğrula. Sonuç `19` olmalı:

```bash
mysql -u root -p -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'ukus' AND table_type = 'BASE TABLE';"
```

Sprint 2'de bu adımın yerini tek bir `npm run db:setup` komutu alacak.

## Çalıştırma

### Arayüz

```bash
npm run dev
```

Tarayıcıda **http://127.0.0.1:3000** adresini aç. Sunucunun ayakta olduğunu **http://127.0.0.1:3000/api/health** adresinden görebilirsin; şimdilik `{"ok":true,"database":"not_configured"}` döner.

Başka bir port için:

```powershell
$env:PORT = 3001; npm run dev
```

macOS/Linux'ta `PORT=3001 npm run dev`.

Node yoksa Python ile sadece statik ön izleme yapılabilir; `/api/*` route'ları bu modda çalışmaz:

```bash
python serve.py --port 3000
```

`index.html` doğrudan tarayıcıda da açılabilir; pano işlemleri için yerel HTTP sunucusu önerilir. Manrope ve Geist Mono yazı tipleri, lisanslarıyla birlikte `assets/fonts/` içinde yereldir; internet bağlantısı gerektirmez.

### Testler

```bash
npm run check
npm test
```

`npm run check` bütün `.js`/`.mjs` dosyalarında sözdizimi kontrolü yapar, `npm test` arayüzün kullanıcı akışı testlerini çalıştırır. İkisi de MySQL gerektirmez.

### Veritabanı testleri

Çalışan bir MySQL ister. `run_yavuz.mjs` 19 tablonun hepsini kurar ve Ural'ın, Yavuz'un ve eşzamanlılık testlerini çalıştırır. Sadece `ukus_yavuz_test` veritabanını silip yeniden oluşturur, `ukus`'a dokunmaz.

```powershell
$env:MYSQL_BIN = "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe"
$env:MYSQL_PWD = "<root parolan>"
node db/tests/run_yavuz.mjs
Remove-Item Env:MYSQL_PWD
```

macOS/Linux'ta `mysql` `PATH`'teyse `MYSQL_PWD='<root parolan>' node db/tests/run_yavuz.mjs` yeterlidir. Sonda `0 kaldı` görmelisin. Bağlantı ayarları `MYSQL_HOST`, `MYSQL_PORT` ve `MYSQL_USER` ortam değişkenleriyle değiştirilebilir.

`run_ural.mjs` ve `run_anil.mjs` şu an yeşil değil. `run_ural.mjs` faturalama tabloları geldikten sonra uyarlanacak, `run_anil.mjs` de MySQL 8.0'da duruyor. İkisi de Sprint 2'nin ilk işleri (U1, A1).

### Sık karşılaşılan sorunlar

| Belirti | Çözüm |
| --- | --- |
| `npm.ps1 cannot be loaded because running scripts is disabled on this system` ya da `Activate.ps1 cannot be loaded` | PowerShell betikleri engelliyor. `npm` yerine `npm.cmd` yaz (`npm.cmd run dev`, `npm.cmd test`); sanal ortamı `.venv\Scripts\activate.bat` ile Command Prompt'ta etkinleştir. Kalıcı çözüm, sadece kendi kullanıcın için: `Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned`. |
| `Ön izleme başlatılamadı: listen EADDRINUSE` | 3000 portu dolu. Diğer sunucuyu kapat ya da başka port kullan (`$env:PORT = 3001`). |
| `'mysql' is not recognized` / `mysql: command not found` | MySQL `bin` klasörünü `PATH`'e ekle (yukarıdaki Windows notu) ya da testlerde `MYSQL_BIN` kullan. |
| `ERROR 1045 (28000): Access denied` | Root parolası yanlış ya da verilmedi. `-p` ile sor ya da `MYSQL_PWD` değişkenini ayarla. |
| `Python was not found; run without arguments to install from the Microsoft Store` | Python kurulu değil ya da Windows'un Store kısayolu araya giriyor. Python'u kur ya da *Ayarlar > Uygulamalar > Gelişmiş uygulama ayarları > Uygulama yürütme diğer adları* altından `python.exe` kısayolunu kapat. |
| `MySQL 8.4 is required` (`run_anil.mjs`) | Bilinen durum; bu çalıştırıcı şimdilik sadece 8.4'te çalışıyor. Bütün testler için `run_yavuz.mjs`'yi kullan. |
| Türkçe karakterler `?` görünüyor | `mysql` komutuna `--default-character-set=utf8mb4` ekle; SQL dosyalarını PowerShell `Get-Content | mysql` ile değil `source` ile yükle. |

## Ekranlar

| Ekran | Denenebilen işlemler |
| --- | --- |
| Çalışma alanı | Model seçimi, hazır istemler, akış halinde demo yanıt, durdurma, oturum geçmişi, model parametreleri, API kod örneği |
| Genel bakış | İstek kayıtlarından hesaplanan istek, token, maliyet ve cache hit göstergeleri; dönem (ay) ve proje filtresi, önceki dönemle karşılaştırma, günlük/aylık aktivite grafiği, model dağılımı, proje bazında kullanım tablosu |
| Modeller | Arama, sağlayıcı filtresi, en fazla 3 modeli karşılaştırma, güncel fiyat dönemi ve fiyat geçmişi, Playground’da deneme |
| İstek kayıtları | Tarih/saat (UTC saklanır, İstanbul saatiyle gösterilir), Çalışıyor/Başarılı/Hata/İptal edildi durumları, arama, proje/model/dönem/durum filtreleri, 20'şerli sayfalama, maliyet dökümü, filtrelenmiş CSV indirme |
| API anahtarları | Projeye bağlı demo anahtar oluşturma, bir kez gösterme, kopyalama, iptal etme; oluşturulma/iptal tarihi, son kullanım, anahtar başına istek ve maliyet. Çalışma alanındaki istekler seçili anahtarla kaydedilir; iptal edilmiş anahtarla yeni istek başlatılamaz |
| MCP bağlantıları | Projeye göre listeleme, demo bağlantı ekleme, düzenleme (ad, URL, proje), silme, açma/kapatma; kimlik bilgisi gömülü (kullanıcı:parola@ veya token/anahtar parametreli) URL'ler, yerel geliştirme dışındaki HTTP adresleri ve projede tekrar eden adres/ad reddedilir |
| Projeler | Yeni proje oluşturma, bir veya birden fazla takıma atama (bireysel hesapta takımsız), projeye geçiş, kayıtlardan hesaplanan istek/maliyet |
| Organizasyon | Organizasyon adını düzenleme; takım oluşturma, yeniden adlandırma, silme; takım ↔ üye ve takım ↔ proje çoka-çok ilişkileri; üye ekleme (organizasyonda tekrar eden e-posta engellenir), rol ve takım düzenleme, üyeyi çıkarma (son yönetici korunur). E-posta veya davet gönderilmez |
| Faturalandırma | Etkin abonelik ve abonelik geçmişi (plan değişince eski abonelik sona erer); abonelik indirimleri: katalogdan atama, yeni indirim tanımlama, kaldırma, geçerlilik tarihleri ve geçerli+başlamamış indirim toplamı için %100 sınırı; kayıtlardan hesaplanan dönem tahmini ve bütçe; kapanan her ay için faturalanmamış başarılı isteklerden üretilen faturalar (ara toplam, kesim anındaki indirim, toplam, ödenen, kalan), fatura detayı (model dökümü, ödemeler), ödeme ekranı (kısmi ödeme, başarısız ödeme simülasyonu, fazla ödeme ve aynı referansla tekrar ödeme reddi), ödeme geçmişi |
| Sağlayıcı paneli | Ayrı "Sağlayıcı arayüzü" menüsü; sağlayıcı seçimi, yeni sağlayıcı ekleme, ad/e-posta düzenleme; tüm müşterilerin toplamı olarak (müşteri/proje bilgisi olmadan) dönem bazında model kullanım istatistikleri: istek, başarı oranı, token, cache hit, gelir; model ekleme, yayından kaldırma/yayına alma (kaldırılan model katalogda ve seçimde görünmez, geçmiş korunur), fiyat dönemleri ve ortak instance kapasitesi |

Sol üstteki çalışma alanı seçicisinden bireysel/kurumsal müşteri arasında geçiş yapılabilir. Her müşteri ya kurumsal ya bireyseldir; projeler, plan ve faturalar yalnızca sahibi olan müşteride görünür. Bireysel projeler takımsızdır; kurumsal projeler bir veya birden fazla takıma atanabilir. `Ctrl/⌘ + K` komut menüsünü, `Ctrl/⌘ + Shift + O` yeni sohbeti açar. `Enter` mesaj gönderir, `Shift + Enter` yeni satır ekler.

## Sağlayıcı ve instance kapasitesi

- `src/data/models.js` içindeki `providers` nesneleri `id`, `name`, `email` ve `maxInstances` alanlarına sahiptir. Her model `providerId` ile tam bir sağlayıcıya bağlıdır.
- Başlangıç demo kapasiteleri: Anthropic 4, OpenAI 6, Google 8, DeepSeek 3, Meta 2 ve Mistral 2. Bunlar bu hizmetin örnek değerleridir; gerçek şirketlerin limitleri değildir.
- Bir aktif inference isteği bir instance kullanır. Aynı sağlayıcının tüm modelleri, projeleri ve sohbet oturumları tek kapasite havuzunu paylaşır. Farklı sağlayıcıların havuzları bağımsızdır.
- Sağlayıcı panelinden maksimum kapasite düzenlenir. Pozitif tam sayı gerekir; limit mevcut aktif instance sayısının altına indirilemez. Yeni modeller seçilen sağlayıcıya bağlanır ve aynı limiti kullanır.
- Her oturumda tek istek çalışır; farklı oturumlarda eşzamanlı demo istekler başlatılabilir. Kapasite doluyken yeni istek reddedilir, taslak korunur, oturum/mesaj/maliyet kaydı oluşturulmaz. Otomatik kuyruk yoktur; kapasite boşaldığında yeniden gönderilebilir.
- Tamamlanan, durdurulan veya hata alan demo istekler instance'ı serbest bırakır. Tamamlanan kayıtta sağlayıcı kimliği ve istek başladığındaki kapasite limiti de tutulur. Sonraki limit değişiklikleri eski kayıtların bu değerini değiştirmez.
- Katalog, model karşılaştırması, model seçimi ve mesaj alanındaki instance göstergesi aynı sağlayıcı verisini kullanır.
- Kapasite takibi bu tarayıcı sekmesinin belleğindeki demo isteklere uygulanır. Sekmeler veya kullanıcılar arasında gerçek sunucu kapasitesi yönetimi ve veritabanı entegrasyonu yapılmaz.

## Veri ve maliyet davranışı

- `src/data/` başlangıç demo verilerini alan başına ayrı dosyalarda içerir. `src/` altındaki modüller arayüzü ve yalnızca bellekteki etkileşimleri yönetir.
- Demo sohbetler hazır metinleri akış halinde gösterir. Mesaj içeriği bir sağlayıcıya gönderilmez; token sayısı karakter sayısından yaklaşık olarak hesaplanır.
- Demo istekler başladığı anda "Çalışıyor" durumuyla oturum kayıtlarına ve genel istek listesine eklenir; tamamlanınca "Başarılı", durdurulunca "İptal edildi", hata alınca "Hata" olur. Yalnızca başarılı istekler ücretlendirilir.
- `src/data/inference.js`, 1 Ağustos – 24 Ekim 2026 arası için deterministik örnek geçmiş üretir; böylece kayıtlar, kullanım ve faturalar birden fazla dönem içerir.
- Giriş token toplamına cache hit dahildir. Maliyet: `((giriş − cache) × giriş_fiyatı + çıkış × çıkış_fiyatı + cache × cache_fiyatı) / 1.000.000`.
- Fiyatlar `src/data/models.js` içindeki `prices` dönemlerinde (`validFrom`) tutulur. Fiyat değişikliği eski kaydı düzenlemez, yeni bir dönem açar; geçmişe tarihli dönem açılamaz, ileri tarihli dönem "Planlandı" olarak görünür. Her istek başladığı anda geçerli dönemin `priceId` değerini saklar, bu yüzden eski isteklerin maliyeti değişmez.
- API anahtarları `uk_demo_` önekli işlevsiz kimliklerdir. MCP URL’leri yalnızca form verisidir; bağlantı kurulmaz. Ödeme ekranı kart veya hesap bilgisi istemez ve para tahsil etmez; yalnızca bellekteki demo faturanın durumunu günceller.
- API örneğindeki `api.example.com` gerçek bir servis değildir.

## Doğrulama

Komutlar için yukarıdaki [Testler](#testler) bölümüne bak. Testler kullanıcı akışlarını, tema tercihlerini, sağlayıcı/model ilişkisini, eşzamanlı ortak kapasiteyi, sağlayıcı havuzlarının bağımsızlığını ve kapasitenin başarı/iptal/hata sonrasında serbest kalmasını kontrol eder. Studio ve Obsidian görünümleri ayrıca izole bir tarayıcıda masaüstü/mobil ekran görüntüleriyle incelenmiştir.

## Dosyalar

Kod, üç kişinin paralel çalışabilmesi için alanlara bölünmüştür. Sahiplik ve çalışma kuralları için [CONTRIBUTING.md](CONTRIBUTING.md) dosyasına bak.

- `index.html` — başlangıç sayfası, erişilebilir diyalog/toast alanları ve betiklerin yükleme sırası.
- `styles.css` — tasarım sistemi, masaüstü ve mobil düzen.
- `assets/fonts/` — yerel Manrope/Geist Mono yazı tipleri ve lisansları.
- `src/core.js` — ortak kabuk: yardımcılar, modül kaydı (`UKUS.register` / `UKUS.provide`), düzen, modal ve olay yönlendirme.
- `src/identity.js` — müşteri, proje, organizasyon, takım ve üye ekranları.
- `src/models.js` — model kataloğu, fiyat dönemleri ve sağlayıcı paneli.
- `src/access.js` — API anahtarları ve MCP bağlantıları.
- `src/inference.js` — çalışma alanı, istek yaşam döngüsü, instance kapasitesi ve istek kayıtları.
- `src/billing.js` — abonelik, indirim, fatura ve ödeme.
- `src/overview.js` — kullanım ve maliyet paneli.
- `src/main.js` — tüm modüller kaydolduktan sonra uygulamayı başlatır.
- `src/data/*.js` — alan başına örnek veriler.
- `serve.mjs` — Node ile yerel ön izleme; `server/routes/*.mjs` içindeki `/api/*` route'larını otomatik yükler.
- `server/` — backend iskeleti (`/api/health`); veritabanı bağlantısı henüz yok.
- `serve.py` — Python ile yalnızca statik ön izleme (`/api/*` route'larını çalıştırmaz).
- `db/` — MySQL şeması (`00`–`50`), alan başına seed'ler (`db/seed/`) ve SQL testleri (`db/tests/`).
- `requirements.txt` — kurulum gereksinimleri: sistem araçlarının sürümleri ve Python paketleri.
- `tests/*.test.cjs` — alan başına kullanıcı akışı testleri; `tests/helpers/fixture.cjs` ortak jsdom kurulumudur.
- `tools/check.mjs` — tüm betiklerde sözdizimi kontrolü.
