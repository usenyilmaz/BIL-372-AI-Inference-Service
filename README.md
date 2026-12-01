# UKUŞ AI Console

BİL 372 ara raporundaki AI inference hizmeti için, OpenCode benzeri bir geliştirici çalışma alanı. Seçilen **C / Studio** tasarımı; Türkçe, mobil uyumlu ve etkileşimli **ön yüz prototipi**.

Arayüz ve API tek bir FastAPI sürecinden sunulur (`backend/`); MySQL şeması (19 tablo, yordamlar, seed ve testler) `db/` altındadır. Giriş, organizasyon, model kataloğu, API anahtarları, istek kayıtları, sağlayıcı paneli, MCP bağlantıları, bakiye ve faturalama veritabanına bağlıdır; sohbet yerel bir LLM'e (llama.cpp) gider. MCP sunucusuna bağlanılmaz ve gerçek ödeme alınmaz. Model adları temsilidir; fiyatlar ve faturalar örnektir. Siteyi dolu görmek için [Demo verisi](#demo-verisi) bölümüne bak.

Backend olmadan açılan statik sürüm (GitHub Pages, `serve.py`) sayfa belleğindeki demo veriyle çalışır; yenilemeyle sıfırlanır.

## Temalar

Sağ üstteki tema düğmesiyle **Studio (açık)** ve **Obsidian (koyu)** arasında geçiş yap. İlk açılışta Obsidian seçilir; sonraki açılışlarda tercih hatırlanır. Tema değiştirmek sohbeti, yazılan mesajı veya sayfa durumunu sıfırlamaz. Tarayıcı depolaması kapalı olduğunda geçiş yine çalışır; tercih kaydedilmez.

Geçici alternatif prototipler ve tasarım galerileri kaldırılmıştır.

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
2. **`.env`:** yoksa oluşturur (oturum anahtarı, `root`, GitHub Pages izni). MySQL parolası boşsa bir kez sorar.
3. **Veritabanı:** MySQL bağlantısını dener, `ukus` veritabanı yoksa örnek verilerle kurar.
4. **Model:** llama.cpp'yi WSL'e kurar (yoksa) ve llama-server + Qwen3-0.6B'yi ayrı pencerede başlatır (`127.0.0.1:8080`; ilk seferde ~640 MB model iner).
5. **Backend:** `http://127.0.0.1:3000`'de başlatır. Ctrl+C ile durur.

Seçenekler: `.\run-local.cmd -Reset` veritabanını silip yeniden kurar, `.\run-local.cmd -Demo` siteyi dolduran [demo verisiyle](#demo-verisi) kurar, `.\run-local.cmd -NoLlm` model olmadan başlatır. GitHub Pages sitesi de bu sunucuyu kullanır (*Çalışma alanı > Yerel sunucuya bağlan*). Adım adım kurulum aşağıda.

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

### Demo verisi

Örnek veri yalnızca testlerin ihtiyaç duyduğu birkaç satırdır. Ekranları dolu görmek için veritabanını demo verisiyle kur:

```bash
python -m tools.db_setup --reset --demo     # ya da Windows'ta: .\run-local.cmd -Demo
```

[db/demo/demo_data.sql](db/demo/demo_data.sql) seed'in üstüne şunları ekler. Tarihler kurulum anına göredir, bu yüzden demo her gün güncel görünür:

- **Kurum ekibi:** 7 üye (yönetici, geliştirici, görüntüleyici), 3 takım, takımlara bağlı projeler.
- **Kullanım:** son ~90 güne yayılmış ~1.400 istek; 5 model, 3 sağlayıcı; başarılı, hatalı ve iptal edilmiş istekler.
- **Katalog:** gelecekte başlayan fiyat dönemleri ("sonraki fiyat") ve yayından kaldırılmış bir model.
- **Faturalama:** kapanmış son üç ayın faturaları (ödenmiş, kısmen ödenmiş, açık), başarısız ödeme denemesi, indirim kampanyası.
- **Bakiye:** bireysel hesapta yüklemeler (biri başarısız) ve günlük kullanım hareketleri.
- **Erişim:** sahipli API anahtarları ve MCP bağlantıları.

Demo hesaplarının hepsinin parolası **`ukus-demo-2026`**:

| Hesap | E-posta | Ne görülür? |
| --- | --- | --- |
| Bireysel | `user@example.com` | bakiye ve hareketler, projeler, anahtarlar, istek kayıtları, MCP |
| Kurum yöneticisi | `elif@workspace.example` | organizasyon, üyeler ve takımlar, faturalar, proje harcaması, en çok harcayanlar |
| Kurum geliştiricisi | `mert@workspace.example` | yalnızca kendi takımının projeleri ve istekleri |
| Kurum görüntüleyicisi | `can@workspace.example` | salt okunur ekranlar |
| Sağlayıcı | `ops@openlab.example` | kapasite, modeller, fiyat dönemleri, dönem istatistikleri |
| Platform yöneticisi | `.env`'deki `ADMIN_EMAIL` | indirim kataloğu, fatura kesme |

Demo verisi geliştirme veritabanı içindir; testler kendi atılabilir şemalarını kurar ve bundan etkilenmez.

## Çalıştırma

### Uygulama (arayüz + API)

```bash
python -m backend          # ya da: npm run dev (aynı komutu .venv ile, otomatik yeniden yüklemeyle başlatır)
```

Tarayıcıda **http://127.0.0.1:3000** adresini aç. Arayüz ve `/api/*` tek bir FastAPI sürecinden gelir. **http://127.0.0.1:3000/api/health** veritabanı ve LLM durumunu gösterir: `{"ok":true,"database":"ok","llm":"ok"}`. Ayarlanmamış olan `not_configured`, ulaşılamayan `error` döner. API belgesi **http://127.0.0.1:3000/docs** adresindedir.

Başka adres/port için `.env`'de `HOST` ve `PORT` (Pi'de `HOST=0.0.0.0`, `PORT=8000`) ya da doğrudan uvicorn: `uvicorn backend.app:create_app --factory --host 0.0.0.0 --port 8000`.

### Yerel LLM (llama-server)

Beta'da katalogdaki bütün modeller tek bir yerel modele gider: **Qwen3-0.6B**, llama.cpp `llama-server` ile. Sohbet etmek için uygulamayla birlikte çalışır durumda olmalı (`.env`: `LLM_BASE_URL=http://127.0.0.1:8080/v1`).

- **Windows:** [llama.cpp sürümleri](https://github.com/ggml-org/llama.cpp/releases) sayfasından `llama-*-bin-win-cpu-x64.zip` dosyasını indirip bir klasöre aç.
  - **Smart App Control açıksa** (Windows 11; *Windows Güvenliği > Uygulama ve tarayıcı denetimi*) imzasız `llama-server.exe` çalışmaz (`0xC0E90002`). Kapatmak yerine WSL'de çalıştır:
    - **Kurulum:** `llama-*-bin-ubuntu-x64.tar.gz`'yi WSL'de `~/llama.cpp/<sürüm>/` altına aç ve `~/llama.cpp/current`'ı `llama-server`'ın klasörüne bağla (ayrıntı [deploy/wsl/llama-server.sh](deploy/wsl/llama-server.sh) başında).
    - **Başlatma:** `wsl -d Ubuntu -- bash deploy/wsl/llama-server.sh`. WSL, `127.0.0.1:8080`'i Windows'a yansıtır; `.env` değişmez.
- **macOS:** `brew install llama.cpp`. **Linux:** kaynak koddan derle ([docs/pi-kurulum.md](docs/pi-kurulum.md) > 4).

```bash
llama-server -hf Qwen/Qwen3-0.6B-GGUF:Q8_0 --host 127.0.0.1 --port 8080 -c 4096 --parallel 2
```

Model (< 1 GB) ilk çalıştırmada indirilir. `/api/health` yanıtında `"llm":"ok"` görünür. Bu ayarlarla (CPU, Q8_0) ilk token yaklaşık 0,4 sn'de gelir; aynı istem tekrar gönderilince giriş tokenlarının çoğu önbellekten okunur ve cache hit olarak ücretlendirilir. Raspberry Pi 5 dağıtımı için: [docs/pi-kurulum.md](docs/pi-kurulum.md).

**Canlı demo (GitHub Pages):** main'e her birleşmede arayüzün demo sürümü https://usenyilmaz.github.io/BIL-372-AI-Inference-Service/ adresine yayınlanır (`.github/workflows/pages.yml`). Orada API yoktur; arayüz demo verisiyle açılır.

Backend olmadan sadece statik ön izleme için `python serve.py --port 3000` kullanılabilir; `/api/*` bu modda çalışmaz ve arayüz demo verisiyle açılır. `index.html` doğrudan tarayıcıda da açılabilir. Manrope ve Geist Mono yazı tipleri, lisanslarıyla birlikte `assets/fonts/` içinde yereldir; internet bağlantısı gerektirmez.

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

6. **Elle deneme:** `python -m tools.db_setup --reset --demo`, sonra `python -m backend` ve <http://127.0.0.1:3000> adresinde [demo hesaplarından](#demo-verisi) biriyle giriş yap.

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
| Çalışma alanı | Model seçimi, hazır istemler, akış halinde demo yanıt, durdurma, oturum geçmişi, model parametreleri, API kod örneği |
| Genel bakış | İstek kayıtlarından hesaplanan istek, token, maliyet ve cache hit göstergeleri; dönem (ay) ve proje filtresi, önceki dönemle karşılaştırma, günlük/aylık aktivite grafiği, model dağılımı, proje bazında kullanım tablosu |
| Modeller | Arama, sağlayıcı filtresi, en fazla 3 modeli karşılaştırma, güncel fiyat dönemi ve fiyat geçmişi, Playground’da deneme |
| İstek kayıtları | Tarih/saat (UTC saklanır, İstanbul saatiyle gösterilir), Çalışıyor/Başarılı/Hata/İptal edildi durumları, arama, proje/model/dönem/durum filtreleri, 20'şerli sayfalama, maliyet dökümü, filtrelenmiş CSV indirme |
| API anahtarları | Projeye bağlı demo anahtar oluşturma, bir kez gösterme, kopyalama, iptal etme; oluşturulma/iptal tarihi, son kullanım, anahtar başına istek ve maliyet. Çalışma alanındaki istekler seçili anahtarla kaydedilir; iptal edilmiş anahtarla yeni istek başlatılamaz |
| MCP bağlantıları | Projeye göre listeleme, demo bağlantı ekleme, düzenleme (ad, URL, proje), silme, açma/kapatma; kimlik bilgisi gömülü (kullanıcı:parola@ veya token/anahtar parametreli) URL'ler, yerel geliştirme dışındaki HTTP adresleri ve projede tekrar eden adres/ad reddedilir |
| Projeler | Yeni proje oluşturma, bir veya birden fazla takıma atama (bireysel hesapta takımsız), projeye geçiş, kayıtlardan hesaplanan istek/maliyet |
| Organizasyon | Organizasyon adını düzenleme; takım oluşturma, yeniden adlandırma, silme; takım ↔ üye ve takım ↔ proje çoka-çok ilişkileri; üye ekleme (organizasyonda tekrar eden e-posta engellenir), rol ve takım düzenleme, üyeyi çıkarma (son yönetici korunur). E-posta veya davet gönderilmez |
| Faturalandırma | Etkin abonelik ve abonelik geçmişi (plan değişince eski abonelik sona erer); abonelik indirimleri: katalogdan atama, yeni indirim tanımlama, kaldırma, geçerlilik tarihleri ve geçerli+başlamamış indirim toplamı için %100 sınırı; kayıtlardan hesaplanan dönem tahmini ve bütçe; kapanan her ay için faturalanmamış başarılı isteklerden üretilen faturalar (ara toplam, dönem başında geçerli indirim, toplam, ödenen, kalan; tutarlar SQL ile aynı kuralla 8 ondalığa yuvarlanır), fatura detayı (model dökümü, ödemeler), ödeme ekranı (kısmi ödeme, başarısız ödeme simülasyonu, fazla ödeme ve aynı referansla tekrar ödeme reddi), ödeme geçmişi |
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
- `backend/` — FastAPI: `app.py` (uygulama, statik dosyalar, alan modüllerinin kurulumu), `db.py` (MySQL havuzu), `errors.py` (hata gövdesi ve MySQL hata kodu eşlemesi), `session.py` (oturumdaki kullanıcı), `health.py`; alan başına alt paketler (`backend/identity`, `backend/catalog`, `backend/inference`, `backend/billing`); her alanın SQL sorguları kendi `queries.py` dosyasındadır, uç noktalar `routes.py` / `auth.py` / `org.py` gibi dosyalarda.
- `serve.py` — Python ile yalnızca statik ön izleme (`/api/*` route'larını çalıştırmaz).
- `db/` — MySQL şeması (`00`–`60`), alan başına seed'ler (`db/seed/`), demo verisi (`db/demo/`) ve SQL testleri (`db/tests/`).
- `.env.example` — ayar değişkenleri; `.env` olarak kopyalanır.
- `deploy/` — Raspberry Pi dağıtımı: `docker-compose.yml` (MySQL 8.4), `systemd/` (llama-server, ukus-api); rehber [docs/pi-kurulum.md](docs/pi-kurulum.md).
- `requirements.txt` — kurulum gereksinimleri: sistem araçlarının sürümleri ve Python paketleri.
- `tests/*.test.cjs` — alan başına kullanıcı akışı testleri; `tests/helpers/fixture.cjs` ortak jsdom kurulumudur.
- `tests/api/` — backend testleri (pytest); `tests/identity_api/` — kimlik uçlarının testleri.
- `tools/check.mjs` — tüm betiklerde sözdizimi kontrolü; `tools/db_setup.py` — veritabanı kurulumu; `tools/test_all.py` — bütün testler; `tools/dev.mjs` — `npm run dev`.
