# UKUŞ AI Console

BİL 372 ara raporundaki AI inference hizmeti için, OpenCode benzeri bir geliştirici çalışma alanı. Seçilen **C / Studio** tasarımı; Türkçe ve mobil uyumlu.

Arayüz ve API tek bir FastAPI sürecinden sunulur (`backend/`); MySQL şeması (19 tablo, yordamlar, seed ve testler) `db/` altındadır. Giriş, organizasyon, model kataloğu, API anahtarları, istek kayıtları, sağlayıcı paneli, MCP bağlantıları, bakiye ve faturalama veritabanına bağlıdır; sohbet yerel bir LLM'e (llama.cpp) gider. MCP sunucusuna bağlanılmaz ve gerçek ödeme alınmaz. Model adları temsilidir; fiyatlar ve faturalar örnektir. Siteyi dolu görmek için [Örnek veri](#örnek-veri) bölümüne bak.

Arayüzde gömülü örnek veri yoktur: her ekran girişten sonra API'den beslenir. Oturum yoksa giriş kartı açılır; sunucuya ulaşılamazsa kart bunu söyler.

## Temalar

Sağ üstteki tema düğmesiyle **Studio (açık)** ve **Obsidian (koyu)** arasında geçiş yap. İlk açılışta Obsidian seçilir; sonraki açılışlarda tercih hatırlanır. Tema değiştirmek sohbeti, yazılan mesajı veya sayfa durumunu sıfırlamaz. Tarayıcı depolaması kapalı olduğunda geçiş yine çalışır; tercih kaydedilmez.

## Hızlı başlangıç

Windows'ta depo klasöründe tek komut (Git, Python 3.12 ve MySQL 8.0 kurulu olmalı):

```powershell
.\run-local.cmd -Sample
```

Sonra <http://127.0.0.1:3000> adresini aç ve örnek hesaplardan biriyle gir (parola hepsinde `ukus-sample-2026`):

| Hesap | E-posta |
| --- | --- |
| Bireysel | `user@example.com` |
| Kurum yöneticisi | `elif@workspace.example` |
| Sağlayıcı | `ops@openlab.example` |
| Platform yöneticisi | `admin@ukus.local` |

Bütün hesaplar (geliştirici, görüntüleyici, diğer sağlayıcılar): [docs/ornek-hesaplar.md](docs/ornek-hesaplar.md).

Model sunucusu (WSL'de llama.cpp) yoksa `-NoLlm` ekle; sohbet dışındaki her ekran çalışır. Ayrıntılar: [Tek komutla çalıştırma](#tek-komutla-çalıştırma-windows), [Örnek veri](#örnek-veri).

| Çalışma alanı | Genel bakış |
| --- | --- |
| ![Çalışma alanı](docs/ekranlar/calisma-alani.png) | ![Genel bakış](docs/ekranlar/genel-bakis.png) |
| **Faturalandırma (kurumsal)** | **Sağlayıcı paneli** |
| ![Faturalandırma](docs/ekranlar/faturalandirma.png) | ![Sağlayıcı paneli](docs/ekranlar/saglayici-paneli.png) |
| **Organizasyon** | **Bakiye (bireysel)** |
| ![Organizasyon](docs/ekranlar/organizasyon.png) | ![Bakiye](docs/ekranlar/bakiye.png) |

## MySQL görev planı

Veritabanı için MySQL kullanılacak. Ara rapordaki 19 tablonun oluşturulması Anıl Serdar Ünal (8), Ural Şenyılmaz (6) ve Yavuz Selim Oktar (5) arasında paylaştırılmıştır. Görev kapsamları, bağımlılık sırası, sağlayıcı instance kapasitesi ve kabul ölçütleri aşağıdaki belgelerde açıklanır:

- [Görev dağılımı PDF](output/pdf/ukus-mysql-is-dagilimi.pdf)
- [Düzenlenebilir belge kaynağı](docs/mysql-is-dagilimi.md)

Tablolar, yordamlar ve uygulama sorguları (`backend/*/queries.py`) yazıldı ve `main`'e birleşti. PDF, `python tools/build_mysql_assignment_pdf.py` ile yeniden üretilebilir. Bu araç `reportlab` paketini (`requirements.txt`) ve Türkçe destekli bir sistem yazı tipini ister.

## Tek komutla çalıştırma (Windows)

Git, Python 3.12, MySQL 8.0 ve WSL'de Ubuntu kuruluysa depo klasöründe tek komut yeter:

```powershell
.\run-local.cmd
```

Yapılmış adımlar atlanır, böylece her seferinde aynı komut kullanılır:

1. **Python:** `.venv`'i oluşturur, paketleri kurar (`requirements.txt` değişince yeniden).
2. **`.env`:** yoksa oluşturur (oturum anahtarı, `root`). MySQL parolası boşsa bir kez sorar.
3. **Veritabanı:** MySQL bağlantısını dener, `ukus` veritabanı yoksa örnek verilerle kurar.
4. **Model:** llama.cpp'yi WSL'e kurar (yoksa) ve llama-server + Qwen3-0.6B'yi ayrı pencerede başlatır (`127.0.0.1:8080`; ilk seferde ~640 MB model iner).
5. **Backend:** `http://127.0.0.1:3000`'de başlatır. Ctrl+C ile durur.

Seçenekler: `.\run-local.cmd -Reset` veritabanını silip yeniden kurar, `.\run-local.cmd -Sample` siteyi dolduran [örnek veriyle](#örnek-veri) kurar, `.\run-local.cmd -NoLlm` model olmadan başlatır. Adım adım kurulum aşağıda.

### MySQL root parolasını sıfırlama

Parola bilinmiyorsa (`1045 Access denied`), **yönetici** PowerShell'de sırayla çalıştır. `YeniParola123` yerine kendi parolanı yaz; parolada tek tırnak (`'`) kullanma.

1. Tek seferlik dosyayı oluştur. `-Encoding ascii` şart: BOM olursa MySQL dosyayı okuyamaz.

   ```powershell
   Set-Content -Path C:\mysql-init.txt -Encoding ascii -Value "ALTER USER 'root'@'localhost' IDENTIFIED BY 'YeniParola123';"
   ```

2. Servisi durdur:

   ```powershell
   Stop-Service MySQL80
   ```

3. MySQL'i dosyayla elle başlat ve `ready for connections` görünene kadar bekle. Pencereyi açık bırak.

   ```powershell
   & "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysqld.exe" --defaults-file="C:\ProgramData\MySQL\MySQL Server 8.0\my.ini" --init-file=C:\mysql-init.txt --console
   ```

4. **İkinci** yönetici PowerShell'de kapat. Parola sorulunca yenisini yaz; kapanması yeni parolanın çalıştığını gösterir.

   ```powershell
   & "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysqladmin.exe" -uroot -p shutdown
   ```

5. Servisi normal başlat ve parola dosyasını sil:

   ```powershell
   Start-Service MySQL80
   ```

   ```powershell
   Remove-Item C:\mysql-init.txt
   ```

6. Yeni parolayı `.env`'deki `MYSQL_PWD` ve `MYSQL_SETUP_PWD` satırlarına yaz.

## Kurulum

Tüm sürüm gereksinimleri [requirements.txt](requirements.txt) içinde listelenir. Kısaca:

| Araç | Sürüm | Gerekli mi? |
| --- | --- | --- |
| Git | 2.40+ | Evet |
| Node.js (npm ile birlikte) | 20 LTS veya üzeri | Evet |
| MySQL Server + `mysql` istemcisi | 8.0.4x veya 8.4 | Evet |
| Python | 3.10+ | Evet (backend) |
| llama.cpp `llama-server` | güncel sürüm | LLM için (bkz. [Sprint 2](docs/sprint-2-veritabani.md)) |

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

`npm install` sadece arayüz testlerinin bağımlılığını (`jsdom`) kurar.

### 3. Python ortamı

Backend (FastAPI) ve testleri Python 3.10+ ister. Sanal ortamı depo klasöründe kur:

```powershell
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
```

macOS/Linux'ta `python3 -m venv .venv && .venv/bin/pip install -r requirements.txt`. Komutlar sanal ortamı etkinleştirmeden çalışır, yani PowerShell'in betik kısıtlamasına takılmaz. Bu README'deki `python` komutlarını Windows'ta `.venv\Scripts\python.exe`, macOS/Linux'ta `.venv/bin/python` olarak yaz.

### 4. Ayarlar (`.env`)

```bash
cp .env.example .env      # Windows: copy .env.example .env
```

`.env` içinde en az `MYSQL_USER`, `MYSQL_PWD` ve `SESSION_SECRET` doldurulur; her değişkenin açıklaması `.env.example`'dadır. `.env` commit edilmez. Ortamda tanımlı bir değişken `.env`'deki değerin önüne geçer.

### 5. Veritabanını kur

```bash
python -m tools.db_setup            # 'ukus' yoksa kurar
python -m tools.db_setup --reset    # 'ukus'u silip yeniden kurar
```

Komut `db/` altındaki numaralı şema dosyalarını ad sırasıyla (`00`, `10`, `2x`, `30`, `40`, `50`, `51` …), sonra örnek verileri (`anil` → `ural` → `yavuz`) yükler ve tablo sayısını yazar (`19`). Kurulum yönetici hesabıyla yapılır: varsayılan `root`, parola `MYSQL_SETUP_PWD`'den okunur ya da sorulur. Başka veritabanı için `--database ukus_dev`, örnek verisiz kurulum için `--no-seed`. `mysql` `PATH`'te değilse `MYSQL_BIN` ile gösterilir.

### Örnek veri

Örnek veri yalnızca testlerin ihtiyaç duyduğu birkaç satırdır. Ekranları dolu görmek için veritabanını örnek veriyle kur:

```bash
python -m tools.db_setup --reset --sample     # ya da Windows'ta: .\run-local.cmd -Sample
```

[db/sample/sample_data.sql](db/sample/sample_data.sql) seed'in üstüne şunları ekler. Tarihler kurulum anına göredir, bu yüzden site her gün güncel görünür:

- **Kurum ekibi:** 7 üye (yönetici, geliştirici, görüntüleyici), 3 takım, takımlara bağlı projeler.
- **Kullanım:** son ~90 güne yayılmış ~1.400 istek; 5 model, 3 sağlayıcı; başarılı, hatalı ve iptal edilmiş istekler.
- **Katalog:** gelecekte başlayan fiyat dönemleri ("sonraki fiyat") ve yayından kaldırılmış bir model.
- **Faturalama:** kapanmış son üç ayın faturaları (ödenmiş, kısmen ödenmiş, açık), başarısız ödeme denemesi, indirim kampanyası.
- **Bakiye:** bireysel hesapta yüklemeler (biri başarısız) ve günlük kullanım hareketleri.
- **Erişim:** sahipli API anahtarları ve MCP bağlantıları.

Örnek hesapların hepsinin parolası **`ukus-sample-2026`**:

| Hesap | E-posta | Ne görülür? |
| --- | --- | --- |
| Bireysel | `user@example.com` | bakiye ve hareketler, projeler, anahtarlar, istek kayıtları, MCP |
| Kurum yöneticisi | `elif@workspace.example` | organizasyon, üyeler ve takımlar, faturalar, proje harcaması, en çok harcayanlar |
| Kurum geliştiricisi | `mert@workspace.example` | yalnızca kendi takımının projeleri ve istekleri |
| Kurum görüntüleyicisi | `can@workspace.example` | salt okunur ekranlar |
| Sağlayıcı | `ops@openlab.example` | kapasite, modeller, fiyat dönemleri, dönem istatistikleri |
| Platform yöneticisi | `admin@ukus.local` (`.env`'deki `ADMIN_EMAIL`; `-Sample` yoksa yazar) | sağlayıcı açma, parola sıfırlama, indirim kataloğu, fatura kesme |

Örnek veri geliştirme veritabanı içindir; testler kendi atılabilir şemalarını kurar ve bundan etkilenmez.

## Çalıştırma

### Uygulama (arayüz + API)

```bash
python -m backend          # ya da: npm run dev (aynı komutu .venv ile, otomatik yeniden yüklemeyle başlatır)
```

Tarayıcıda **http://127.0.0.1:3000** adresini aç. Arayüz ve `/api/*` tek bir FastAPI sürecinden gelir. **http://127.0.0.1:3000/api/health** veritabanı ve LLM durumunu gösterir: `{"ok":true,"database":"ok","llm":"ok"}`. Ayarlanmamış olan `not_configured`, ulaşılamayan `error` döner. API belgesi **http://127.0.0.1:3000/docs** adresindedir.

Başka adres/port için `.env`'de `HOST` ve `PORT` ya da doğrudan uvicorn: `uvicorn backend.app:create_app --factory --host 0.0.0.0 --port 8000`.

### Yerel LLM (llama-server)

Beta'da katalogdaki bütün modeller tek bir yerel modele gider: **Qwen3-0.6B**, llama.cpp `llama-server` ile. Sohbet etmek için uygulamayla birlikte çalışır durumda olmalı (`.env`: `LLM_BASE_URL=http://127.0.0.1:8080/v1`).

- **Windows:** [llama.cpp sürümleri](https://github.com/ggml-org/llama.cpp/releases) sayfasından `llama-*-bin-win-cpu-x64.zip` dosyasını indirip bir klasöre aç.
  - **Smart App Control açıksa** (Windows 11; *Windows Güvenliği > Uygulama ve tarayıcı denetimi*) imzasız `llama-server.exe` çalışmaz (`0xC0E90002`). Kapatmak yerine WSL'de çalıştır:
    - **Kurulum:** `llama-*-bin-ubuntu-x64.tar.gz`'yi WSL'de `~/llama.cpp/<sürüm>/` altına aç ve `~/llama.cpp/current`'ı `llama-server`'ın klasörüne bağla (ayrıntı [deploy/wsl/llama-server.sh](deploy/wsl/llama-server.sh) başında).
    - **Başlatma:** `wsl -d Ubuntu -- bash deploy/wsl/llama-server.sh`. WSL, `127.0.0.1:8080`'i Windows'a yansıtır; `.env` değişmez.
- **macOS:** `brew install llama.cpp`. **Linux:** kaynak koddan `cmake` ile derle.

```bash
llama-server -hf Qwen/Qwen3-0.6B-GGUF:Q8_0 --host 127.0.0.1 --port 8080 -c 4096 --parallel 2
```

Model (< 1 GB) ilk çalıştırmada indirilir. `/api/health` yanıtında `"llm":"ok"` görünür. Bu ayarlarla (CPU, Q8_0) ilk token yaklaşık 0,4 sn'de gelir; aynı istem tekrar gönderilince giriş tokenlarının çoğu önbellekten okunur ve cache hit olarak ücretlendirilir.

**GitHub Pages:** main'e her birleşmede site https://usenyilmaz.github.io/BIL-372-AI-Inference-Service/ adresine yayınlanır (`.github/workflows/pages.yml`). Pages yalnızca statik dosyaları sunar; giriş ve veriler bir UKUŞ sunucusundan gelir. Sunucu adresi yoksa giriş kartı bunu baştan açıklar ve formlar kilitlenir.

### Pages'i bir sunucuya bağlamak (GEÇİCİ)

> **Geçici çözüm.** Kalıcı bir sunucu (barındırma) kurulana kadar Pages sitesi bir tünel üzerinden bir geliştiricinin bilgisayarındaki sunucuya bağlanır. Kalıcı sunucu gelince bu bölüm, giriş kartındaki "Sunucu adresi (geçici)" seçimi ve `/api/*` CORS açılımı kaldırılacak. Takip: [#48](https://github.com/usenyilmaz/BIL-372-AI-Inference-Service/issues/48).

1. **Sunucuyu aç:** `.\run-local.cmd -Sample`. `.env`'deki `CORS_ORIGINS`, Pages adresini (`https://usenyilmaz.github.io`) içermelidir; `run-local` bunu ilk kurulumda yazar.
2. **Tünel aç:** Ev IP'si ve port açma yerine tünel kullanılır; bilgisayara sabit bir `https` adresi verir. Örnek (ngrok, ücretsiz sabit alan adı): `ngrok http --url=SENIN-ADIN.ngrok-free.app 3000`.
3. **Adresi siteye ver:** GitHub'da *Settings > Secrets and variables > Actions > Variables* altında `UKUS_API_URL = https://SENIN-ADIN.ngrok-free.app` tanımla, sonra *Actions > Pages > Run workflow*. Bu bir **değişkendir, secret değil**: adres sayfanın kaynağında herkese görünür, gizlenemez.
4. Artık bilgisayarın ve tünel açıkken Pages'i açan herkes bu sunucuya kaydolup giriş yapabilir.

**Sunucu seçimi (geçici):** Giriş kartındaki *Sunucu (geçici)* listesinden ziyaretçi bağlanacağı sunucuyu seçer: bu siteyi sunan sunucu, paylaşılan sunucu (`UKUS_API_URL`), bu bilgisayar (`http://127.0.0.1:3000`) ya da *Başka adres…* ile kendi girdiği adres. Liste açılınca her sunucu yoklanır; yalnızca açık olanlar seçilebilir. Seçim sayfa yenilenmeden uygulanır ve **tarayıcıda saklanmaz**: sayfa yenilenince varsayılana dönülür. Girişten sonra hesap penceresindeki *Sunucuyu değiştir* ile de değiştirilebilir. Bağlantı yokken ya da sunucuya ulaşılamazken giriş kartı bunu baştan açıklar; bağlanınca açıklama kaybolur.

**Nasıl çalışır:** Pages ile sunucu farklı kökenlerde olduğu için tarayıcı oturum çerezini taşımaz (üçüncü taraf çerez engeli). Sunucu girişte oturum jetonunu `X-UKUS-Session` başlığında döner; site onu yalnızca sayfanın belleğinde tutar ve her istekte başlık olarak gönderir. Yalnızca `CORS_ORIGINS`'teki siteler `/api/*`'ye erişebilir.

**Bilinen takaslar:**
- Başlıktaki jeton httpOnly çerez kadar korunaklı değildir; sayfaya kod sızarsa (XSS) okunabilir. Bu yüzden yalnızca bellekte duruyor; sayfa yenilenince ya da çıkışta siliniyor.
- Site, bilgisayar ve tünel kapalıyken çalışmaz.
- Herkes kaydolabileceği için yerel model ve veritabanı başkalarınca kullanılabilir. Girişlere dakikada 5 deneme sınırı var, isteklere yok.

Manrope ve Geist Mono yazı tipleri, lisanslarıyla birlikte `assets/fonts/` içinde yereldir; internet bağlantısı gerektirmez.

### Testler

Bütün testler tek komutla, tek özetle:

```bash
python -m tools.test_all            # arayüz + sözdizimi + pytest; MySQL ayarlıysa SQL testleri de
python -m tools.test_all --no-db    # MySQL gerektirenleri atla
```

Tek tek:

| Komut | Ne çalıştırır? | MySQL |
| --- | --- | --- |
| `npm test` | arayüzün kullanıcı akışı testleri (jsdom) | Hayır |
| `npm run check` | bütün `.js`/`.mjs` dosyalarında sözdizimi kontrolü | Hayır |
| `python -m pytest` | backend testleri; `UKUS_TEST_MYSQL=1` ile veritabanı testleri de | İsteğe bağlı |
| `node db/tests/run_yavuz.mjs` | 19 tablo + faturalama, Ural'ın ve eşzamanlılık SQL testleri (`ukus_yavuz_test` şemasında) | Evet |
| `node db/tests/run_ural.mjs` | kapasite, fiyat, istek yaşam döngüsü SQL testleri | Evet |
| `node db/tests/run_anil.mjs` | kimlik, kayıt ve organizasyon SQL testleri | Evet |

MySQL testleri her seferinde kendi atılabilir şemasını kurup siler, `ukus`'a dokunmaz. Bağlantı `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_BIN` ve yönetici parolası (`MYSQL_SETUP_PWD` ya da `MYSQL_PWD`) ile verilir. PowerShell'de boş değer atamak değişkeni sildiği için parolasız yerel hesaplarda bu testler çalışmaz; root'a bir parola ver.

#### Yerelde adım adım (Windows, PowerShell)

1. **MySQL çalışıyor mu?** `Get-Service MySQL80`. `Stopped` ise **yönetici** PowerShell'de `Start-Service MySQL80`.
2. **Parola:** `.env`'de `MYSQL_SETUP_PWD` (root parolası) dolu olsun. Bilinmiyorsa [MySQL root parolasını sıfırlama](#mysql-root-parolasını-sıfırlama).
3. **Bütün testler:** `.venv\Scripts\python.exe -m tools.test_all`. Özet her adımın sonucunu yazar; hepsi `geçti` olmalı.
4. **Yalnızca backend, veritabanıyla:**

   ```powershell
   $env:UKUS_TEST_MYSQL = '1'
   .venv\Scripts\python.exe -m pytest tests/api -q
   ```

5. **Kimlik uçları (Anıl'ın testleri)** ayrı bir şemayla ve ayrı komutla çalışır; `tests/api` ile aynı komutta çalıştırma, iki test paketi aynı ortam değişkenlerini paylaşır:

   ```powershell
   $env:IDENTITY_TEST_MYSQL = '1'
   .venv\Scripts\python.exe -m pytest tests/identity_api -q
   ```

6. **Elle deneme:** `python -m tools.db_setup --reset --sample`, sonra `python -m backend` ve <http://127.0.0.1:3000> adresinde [örnek hesaplardan](#örnek-veri) biriyle giriş yap.

### Sık karşılaşılan sorunlar

| Belirti | Çözüm |
| --- | --- |
| `npm.ps1 cannot be loaded because running scripts is disabled on this system` ya da `Activate.ps1 cannot be loaded` | PowerShell betikleri engelliyor. `npm` yerine `npm.cmd` yaz (`npm.cmd run dev`, `npm.cmd test`); sanal ortamı `.venv\Scripts\activate.bat` ile Command Prompt'ta etkinleştir. Kalıcı çözüm, sadece kendi kullanıcın için: `Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned`. |
| `[Errno 10048]` / `address already in use` | 3000 portu dolu. Diğer sunucuyu kapat ya da `.env`'de başka `PORT` kullan. |
| `{"database":"error"}` (`/api/health`) | MySQL çalışmıyor ya da `.env`'deki `MYSQL_*` değerleri yanlış. |
| `ModuleNotFoundError: No module named 'fastapi'` | Sanal ortamın Python'unu kullan (`.venv\Scripts\python.exe -m backend`) ya da `pip install -r requirements.txt`. |
| `'mysql' is not recognized` / `mysql: command not found` | MySQL `bin` klasörünü `PATH`'e ekle (yukarıdaki Windows notu) ya da testlerde `MYSQL_BIN` kullan. |
| `ERROR 1045 (28000): Access denied` | Root parolası yanlış ya da verilmedi. `-p` ile sor ya da `MYSQL_PWD` değişkenini ayarla. |
| `Python was not found; run without arguments to install from the Microsoft Store` | Python kurulu değil ya da Windows'un Store kısayolu araya giriyor. Python'u kur ya da *Ayarlar > Uygulamalar > Gelişmiş uygulama ayarları > Uygulama yürütme diğer adları* altından `python.exe` kısayolunu kapat. |
| Türkçe karakterler `?` görünüyor | `mysql` komutuna `--default-character-set=utf8mb4` ekle; SQL dosyalarını PowerShell `Get-Content | mysql` ile değil `source` ile yükle. |

## Ekranlar

| Ekran | Denenebilen işlemler |
| --- | --- |
| Çalışma alanı | Model seçimi, hazır istemler, `/api/inference` üzerinden akış halinde yanıt (beta: yanıtı yerel model üretir, ücret seçilen modelin fiyatıyla), durdurma (kayıt "İptal edildi" olur), oturum geçmişi, model parametreleri, API kod örneği |
| Genel bakış | İstek kayıtlarından hesaplanan istek, token, maliyet ve cache hit göstergeleri; dönem ve proje filtresi, önceki dönemle karşılaştırma, aktivite grafiği, model dağılımı, proje bazında kullanım |
| Modeller | Arama, sağlayıcı filtresi, en fazla 3 modeli karşılaştırma, güncel ve planlanmış fiyat dönemi, fiyat geçmişi, çalışma alanında deneme |
| İstek kayıtları | Tarih/saat (UTC saklanır, İstanbul saatiyle gösterilir), Çalışıyor/Başarılı/Hata/İptal edildi, arama, proje/model/dönem/durum filtreleri, sayfalama, maliyet dökümü, CSV indirme |
| API anahtarları | Projeye bağlı anahtar oluşturma (düz anahtar yalnızca bir kez gösterilir), kopyalama, iptal etme; son kullanım, anahtar başına istek ve maliyet |
| MCP bağlantıları | Projeye göre listeleme, ekleme, düzenleme, silme, açma/kapatma; kimlik bilgisi gömülü URL'ler ve yerel geliştirme dışındaki HTTP adresleri reddedilir |
| Projeler | Yeni proje (kurumsal hesapta takımlara bağlı), projeye geçiş, istek ve maliyet |
| Organizasyon | (Kurumsal) ad, takımlar, üyeler; yönetici geçici parolayla üye ekler, rol değiştirir, üyeyi takıma ekler veya çıkarır (son yönetici korunur) |
| Faturalandırma | (Kurumsal) etkin abonelik ve geçmişi, plan değiştirme, katalogdaki indirimleri atama/kaldırma, dönem tahmini, harcama raporu (proje bazında; yöneticiye en çok harcayan üyeler), kesilmiş faturalar, fatura detayı, ödeme (kısmi ödeme, başarısız ödeme simülasyonu, aynı referansla tekrar ödeme tek kayıt) ve ödeme geçmişi |
| Bakiye | (Bireysel) kullanılabilir bakiye, bakiye yükleme (simülasyon), yüklemeler ve günlük kullanım hareketleri |
| Sağlayıcı paneli | (Sağlayıcı hesabı) kendi model sunucusunu bağlama (OpenAI uyumlu adres + anahtar, bağlantı denemesi), kendi modelleri, ortak instance kapasitesi, dönem bazında model kullanım istatistikleri (müşteri bilgisi olmadan), model ekleme, yayından kaldırma/yayına alma, ileri tarihli fiyat dönemi |
| Platform yönetimi | (Platform yöneticisi) sağlayıcı başvurularını onaylama/reddetme, sağlayıcı hesabı açma, parola sıfırlama, indirim kataloğu, kapanmış dönem için faturaları kesme |

Hesap türü menüyü belirler: bireysel ve kurumsal hesaplar müşteri ekranlarını, sağlayıcı yalnızca kendi panelini, platform yöneticisi platform ekranını görür. Kurumsal görüntüleyici ekranları görür ama değiştiremez. Hesap penceresinden (sol alttaki kullanıcı) ad ve parola değiştirilir, çıkış yapılır. `Ctrl/⌘ + K` komut menüsünü, `Ctrl/⌘ + Shift + O` yeni sohbeti açar. `Enter` mesaj gönderir, `Shift + Enter` yeni satır ekler.

## Sağlayıcı olmak

1. **Başvuru:** Giriş ekranında *Sağlayıcı olarak başvur* (ya da kayıtta hesap türü *Model sağlayıcısı*): sağlayıcı adı, e-posta, parola, kapasite, isteğe bağlı sunucu adresi ve not.
2. **Onay:** Platform yöneticisi *Platform yönetimi > Sağlayıcı başvuruları*'ndan onaylar ya da reddeder. Onaylanan sağlayıcı başvuruda seçtiği parolayla girer; yönetici parolayı görmez. Reddedilen başvurunun e-postası yeniden kullanılabilir.
3. **İlk giriş:** Sağlayıcı panelindeki *Başlarken* adımları: sunucunu bağla, ilk modelini ekle, fiyat ve kapasiteni kontrol et.

Başvuru ayrı bir tablo değil, kapalı ve bekleyen bir `provider` satırıdır (`db/25_provider_application.sql`). Şema ara rapordaki 19 tabloda kalır.

## Model sunucuları: sağlayıcı sunucusu ve yerel yedek

- Sağlayıcı, panelindeki **Model sunucun** bölümünden kendi OpenAI uyumlu sunucusunu bağlar (`…/v1` adresi ve isteğe bağlı anahtar). Anahtar API'de hiç geri döndürülmez.
- Bir modele istek gelince sağlayıcının sunucusu kısa bir yoklamaya (`GET …/models`, 3 sn, 30 sn önbellek) cevap veriyorsa istek oraya gider. Sunucu tanımlı değilse ya da cevap vermiyorsa platformun yerel llama.cpp sunucusu (`LLM_BASE_URL`, `LLM_MODEL`) **yedek** olarak yanıtlar.
- Karar istek ayrılmadan önce verilir; yanıtlayan sunucu `inference_request.served_model`'e yazılır (ör. `Açık Model Lab · Llama 3.1 8B` ya da `qwen3-0.6b`).
- Arayüz bunu her yerde gösterir: model kartında *Sağlayıcı sunucusu* / *Yerel model* etiketi, mesaj kutusunun altında isteğin nereye gideceği, her yanıtın üstünde *SAĞLAYICI SUNUCUSU*, *YEREL MODEL* ya da *YEREL YEDEK · sağlayıcı sunucusu cevap vermedi*.
- **Bilinen eksik — anahtar şifrelenmeden saklanır.** `provider.endpoint_key` veritabanında düz metindir. Gerekçe: proje beta ve yerel kurulumda çalışıyor, veritabanına yalnızca uygulama ve yönetici erişiyor, anahtar API'den hiç dönmüyor; parola gibi tek yönlü özetlenemez çünkü sağlayıcı sunucusuna her istekte aynen gönderilir. Şifreleme bir anahtar yönetimi kararı (gizli anahtar nerede durur, nasıl döndürülür) gerektirdiği için bu sprintte yapılmadı. Gerçek kullanımdan önce: uygulama katmanında AES-GCM ile şifreleme (gizli anahtar veritabanında değil `.env`'de ayrı bir değişkende) ya da bir gizli bilgi yöneticisi.
- Örnek veride Açık Model Lab'ın sunucusu yerel llama-server'ı gösterir (`http://127.0.0.1:8080/v1`), böylece yönlendirme lokalde de görülür.

## Veri ve maliyet davranışı

- Ekranlar veriyi girişten sonra `src/store.js` ile API'den yükler; her yazmadan sonra yeniden okur, böylece ekran veritabanıyla aynı kalır.
- Tutarları ve fatura durumlarını veritabanı hesaplar (`sp_inference_finish`, `sp_invoice_generate`, `sp_payment_record`); arayüz yalnızca gösterir.
- Giriş token toplamına cache hit dahildir. Maliyet: `((giriş − cache) × giriş_fiyatı + çıkış × çıkış_fiyatı + cache × cache_fiyatı) / 1.000.000`. Yalnızca başarılı istekler ücretlendirilir.
- Fiyat değişikliği eski dönemi düzenlemez, ileri tarihli yeni bir dönem açar; her istek başladığı anda geçerli olan fiyatla kaydedilir.
- Sohbet içeriği veritabanına yazılmaz; yalnızca istek kaydı (token, süre, maliyet) tutulur.
- MCP sunucularına bağlanılmaz; ödeme ve bakiye yükleme simülasyondur, kart bilgisi istenmez.

## Doğrulama

Komutlar için yukarıdaki [Testler](#testler) bölümüne bak. Arayüz testleri (`tests/app.test.cjs`) sahte bir API ile giriş, hesap türüne göre sayfalar, anahtar oluşturma, akışlı yanıt ve sağlayıcı panelini sınar; backend ve SQL testleri gerçek MySQL ile çalışır.

## Dosyalar

Kod, üç kişinin paralel çalışabilmesi için alanlara bölünmüştür. Sahiplik ve çalışma kuralları için [CONTRIBUTING.md](CONTRIBUTING.md) dosyasına bak.

- `index.html` — başlangıç sayfası, erişilebilir diyalog/toast alanları ve betiklerin yükleme sırası.
- `styles.css` — tasarım sistemi, masaüstü ve mobil düzen.
- `assets/fonts/` — yerel Manrope/Geist Mono yazı tipleri ve lisansları.
- `src/core.js` — ortak kabuk: yardımcılar, modül kaydı (`UKUS.register` / `UKUS.provide`), düzen, modal ve olay yönlendirme.
- `src/api.js` — API istemcisi (aynı kaynak ya da `<meta name="ukus-api">` adresi).
- `src/accounts.js` — giriş, kayıt, ilk parola, hesap penceresi ve hesap türüne göre açılan sayfalar.
- `src/identity.js` — müşteri, proje, organizasyon, takım ve üye ekranları.
- `src/models.js` — model kataloğu, fiyat dönemleri ve sağlayıcı paneli.
- `src/access.js` — API anahtarları ve MCP bağlantıları.
- `src/inference.js` — çalışma alanı (akışlı inference) ve istek kayıtları.
- `src/billing.js` — abonelik, indirim, fatura, ödeme ve bireysel bakiye.
- `src/overview.js` — kullanım ve maliyet paneli.
- `src/platform.js` — platform yöneticisi ekranı.
- `src/store.js` — hesabın verilerini API'den ekranların biçimine yükler.
- `src/main.js` — tüm modüller kaydolduktan sonra uygulamayı başlatır.
- `backend/` — FastAPI: `app.py` (uygulama, statik dosyalar, alan modüllerinin kurulumu), `db.py` (MySQL havuzu), `errors.py` (hata gövdesi ve MySQL hata kodu eşlemesi), `session.py` (oturumdaki kullanıcı), `health.py`; alan başına alt paketler (`backend/identity`, `backend/catalog`, `backend/inference`, `backend/billing`); her alanın SQL sorguları kendi `queries.py` dosyasındadır, uç noktalar `routes.py` / `auth.py` / `org.py` gibi dosyalarda.
- `db/` — MySQL şeması (`00`–`60`), alan başına seed'ler (`db/seed/`), örnek veri (`db/sample/`) ve SQL testleri (`db/tests/`).
- `.env.example` — ayar değişkenleri; `.env` olarak kopyalanır.
- `deploy/` — `docker-compose.yml` (Docker ile MySQL 8.4) ve `wsl/llama-server.sh` (Windows'ta WSL ile model sunucusu).
- `requirements.txt` — kurulum gereksinimleri: sistem araçlarının sürümleri ve Python paketleri.
- `tests/app.test.cjs` — arayüz akış testleri (sahte API); `tests/helpers/fixture.cjs` ortak jsdom kurulumudur.
- `tests/api/` — backend testleri (pytest); `tests/identity_api/` — kimlik uçlarının testleri.
- `tools/check.mjs` — tüm betiklerde sözdizimi kontrolü; `tools/db_setup.py` — veritabanı kurulumu; `tools/test_all.py` — bütün testler; `tools/dev.mjs` — `npm run dev`.
