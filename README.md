# UKUŞ AI Console

Birden fazla model sağlayıcısını tek bir geliştirici konsolunda toplayan AI inference hizmeti. Projeler, API anahtarları, akışlı sohbet, kullanım ve maliyet takibi, kurumsal faturalandırma, bireysel ön ödemeli bakiye ve sağlayıcı paneli içerir. Arayüz Türkçe ve mobil uyumludur; **Studio (açık)** ve **Obsidian (koyu)** tema arasında sağ üstten geçilir.

- **Backend:** FastAPI (`backend/`), arayüzü ve `/api/*`'yi tek süreçten sunar.
- **Veritabanı:** MySQL 8 (`db/`): 26 tablo, yordamlar, tetikleyiciler, görünümler, testler. Normalizasyon kararları: [docs/normalizasyon.md](docs/normalizasyon.md).
- **Model:** Yerel llama.cpp (Qwen3-0.6B). Sağlayıcılar kendi OpenAI uyumlu sunucularını bağlayabilir; yerel model yedektir.
- **Kapsam dışı:** MCP sunucularına bağlanılmaz, gerçek ödeme alınmaz. Fiyatlar ve faturalar örnektir.

| Çalışma alanı | Genel bakış |
| --- | --- |
| ![Çalışma alanı](docs/ekranlar/calisma-alani.png) | ![Genel bakış](docs/ekranlar/genel-bakis.png) |
| **Faturalandırma (kurumsal)** | **Sağlayıcı paneli** |
| ![Faturalandırma](docs/ekranlar/faturalandirma.png) | ![Sağlayıcı paneli](docs/ekranlar/saglayici-paneli.png) |
| **Organizasyon** | **Bakiye (bireysel)** |
| ![Organizasyon](docs/ekranlar/organizasyon.png) | ![Bakiye](docs/ekranlar/bakiye.png) |

## Hızlı başlangıç

Windows'ta Git, Python 3.12, MySQL 8.0 ve MySQL Connector/ODBC Unicode sürücüsü kuruluysa depo klasöründe çalıştırın.

```powershell
.\run-local.cmd -Sample
```

Sonra <http://127.0.0.1:3000> adresini aç. Aşağıda listelenen giriş hesaplarının demo parolası `ukus-sample-2026`:

| Hesap | E-posta |
| --- | --- |
| Bireysel | `user@example.com` |
| Kurum yöneticisi | `elif@workspace.example` |
| Sağlayıcı | `ops@openlab.example` |
| Platform yöneticisi | `admin@ukus.local` |

Bütün hesaplar: [docs/ornek-hesaplar.md](docs/ornek-hesaplar.md).

**`run-local` ne yapar:** Yapılmış adımları atlar, her seferinde aynı komut kullanılır.

1. **Python:** `.venv`'i kurar, paketleri yükler.
2. **`.env`:** Yoksa oluşturur; MySQL parolasını bir kez sorar.
3. **Veritabanı:** Yoksa kurar.
4. **Model:** llama-server'ı WSL'de başlatır.
5. **Backend:** `127.0.0.1:3000`'de başlatır.

**Seçenekler:**

| Seçenek | Ne yapar |
| --- | --- |
| `-Sample` | Veritabanını siteyi dolduran örnek veriyle yeniden kurar |
| `-Reset` | Veritabanını silip yeniden kurar |
| `-NoLlm` | Model sunucusu olmadan başlatır; sohbet dışındaki her ekran çalışır |

## Siteyi sunmak

### Kendi bilgisayarında

`.\run-local.cmd` arayüzü ve API'yi `http://127.0.0.1:3000`'de sunar. Başka adres veya port için `.env`'de `HOST` ve `PORT`.

### GitHub Pages üzerinden (GEÇİCİ)

> **Geçici çözüm.** Kalıcı bir sunucu (barındırma) kurulana kadar Pages sitesi, bir tünel üzerinden bir geliştiricinin bilgisayarındaki sunucuya bağlanır. Kalıcı sunucu gelince bu bölüm, giriş kartındaki geçici sunucu seçimi ve `/api/*` CORS açılımı kaldırılacak. Takip: [#48](https://github.com/usenyilmaz/BIL-372-AI-Inference-Service/issues/48).

Site main'e her birleşmede <https://usenyilmaz.github.io/BIL-372-AI-Inference-Service/> adresine yayınlanır (`.github/workflows/pages.yml`). Pages yalnızca statik dosyaları sunar; giriş ve veriler bir UKUŞ sunucusundan gelir.

Tünel, bilgisayara port açmadan ve ev IP'sini göstermeden bir `https` adresi verir. Ev IP'si doğrudan kullanılamaz: `https` olan Pages sayfası düz `http://IP` adresine istek gönderemez.

1. **Sunucuyu aç** (ilk pencere):

   ```powershell
   .\run-local.cmd -Sample
   ```

   `.env`'deki `CORS_ORIGINS`, `https://usenyilmaz.github.io`'yu içermelidir; `run-local` bunu ilk kurulumda yazar.

2. **Tüneli aç** (ikinci pencere). Cloudflare hesapsız çalışır; bir kez kurulur:

   ```powershell
   winget install Cloudflare.cloudflared        # bir kez
   cloudflared tunnel --url http://127.0.0.1:3000
   ```

   Çıktıdaki `https://….trycloudflare.com` adresini kopyala. `<adres>/api/health` tarayıcıda açılıyorsa tünel çalışıyor demektir.

3. **Adresi siteye ver:**

   ```powershell
   gh variable set UKUS_API_URL --body "https://….trycloudflare.com"
   gh workflow run pages.yml
   ```

   Ya da GitHub'da: *Settings > Secrets and variables > Actions > Variables* altında `UKUS_API_URL`, sonra *Actions > Pages > Run workflow*. Bu bir **değişkendir, secret değil**: adres sayfanın kaynağında herkese görünür.

Bilgisayar, sunucu ve tünel açıkken Pages'i açan herkes bu sunucuya kaydolup giriş yapabilir.

- **Hesapsız tünelin adresi her başlatmada değişir.** Tüneli yeniden açınca 3. adımı tekrarla.
- **Sabit adres için:** ngrok'un ücretsiz sabit alan adı (`ngrok http --url=SENIN-ADIN.ngrok-free.app 3000`) ya da alan adı bağlanmış adlandırılmış bir Cloudflare tüneli.

**Sunucu seçimi (geçici):** Giriş kartındaki *Sunucu (geçici)* listesinde şunlar var:

- bu siteyi sunan sunucu,
- paylaşılan sunucu (`UKUS_API_URL`),
- bu bilgisayar (`127.0.0.1:3000`),
- *Başka adres…*

Yalnızca açık sunucular seçilebilir. Seçim sayfa yenilenmeden uygulanır ve tarayıcıda saklanmaz. Girişten sonra hesap penceresinden de değiştirilebilir.

**Nasıl çalışır:** Pages ile sunucu farklı kökenlerde olduğu için tarayıcı oturum çerezini taşımaz. Sunucu oturum jetonunu `X-UKUS-Session` başlığında döner; site jetonu yalnızca bellekte tutup her istekte başlık olarak gönderir. Yalnızca `CORS_ORIGINS`'teki siteler `/api/*`'ye erişebilir.

**Takaslar:**

- Başlıktaki jeton httpOnly çerez kadar korunaklı değildir (XSS).
- Bilgisayar veya tünel kapalıyken site çalışmaz.
- Herkes kaydolabilir.

## Kurulum (elle)

| Araç | Sürüm |
| --- | --- |
| Git | 2.40+ |
| Python | 3.10+ |
| Node.js (yalnızca arayüz testleri) | 20+ |
| MySQL Server + `mysql` istemcisi | 8.0.4x veya 8.4 |
| llama.cpp `llama-server` | sohbet için |

```bash
git clone https://github.com/usenyilmaz/BIL-372-AI-Inference-Service.git
cd BIL-372-AI-Inference-Service
python -m venv .venv
.venv/Scripts/python -m pip install -r requirements.txt      # macOS/Linux: .venv/bin/python
cp .env.example .env                                          # MYSQL_PWD ve SESSION_SECRET'i doldur
python -m tools.db_setup --reset --sample                     # veritabanı + örnek veri
python -m backend                                             # http://127.0.0.1:3000
```

- **Windows'ta `mysql`:** Genelde `PATH`'te değildir; `C:\Program Files\MySQL\MySQL Server 8.0\bin`'i `PATH`'e ekle ya da `MYSQL_BIN` ile göster.
- **Durum ve belge:** `/api/health` veritabanı ve model durumunu gösterir; API belgesi `/docs`'tadır.
- **Örnek veri:** [db/sample/sample_data.sql](db/sample/sample_data.sql), son ~90 güne yayılmış istekler, kapanmış ayların faturaları, ekip, anahtarlar ve MCP bağlantıları ekler. Tarihler kurulum anına göredir.

### MySQL bağlantısı

UKUŞ varsayılan olarak ODBC kullanır. MySQL Connector/ODBC Unicode sürücüsünü
Python ile aynı mimaride kurun. Şablondaki sürücü adı MySQL ODBC 8.4 Unicode Driver.
Farklı sürücü sürümü kullanıyorsanız .env dosyasındaki MYSQL_ODBC_DRIVER değerini
kurulu sürücünün tam adıyla eşleştirin. Windows'ta adları
Get-OdbcDriver -Platform '64-bit' ile görebilirsiniz. Uygulamayı başlattıktan sonra
/api/health üzerinden veritabanı durumunu kontrol edin.

MySQL Connector/ODBC kullanmayan ortamlarda MYSQL_DRIVER=pymysql açıkça seçilebilir.
Her iki bağlantı yolu da aynı MYSQL_HOST, MYSQL_PORT, MYSQL_DATABASE, MYSQL_USER
ve MYSQL_PWD ayarlarını kullanır.

### Yerel model (llama-server)

```bash
llama-server -hf Qwen/Qwen3-0.6B-GGUF:Q8_0 --host 127.0.0.1 --port 8080 -c 4096 --parallel 2
```

- **Windows:** [llama.cpp sürümlerinden](https://github.com/ggml-org/llama.cpp/releases) `llama-*-bin-win-cpu-x64.zip`.
  - Smart App Control imzasız `llama-server.exe`'yi engelliyorsa WSL'de çalıştır: `wsl -d Ubuntu -- bash deploy/wsl/llama-server.sh`.
- **macOS:** `brew install llama.cpp`.

`.env`: `LLM_BASE_URL=http://127.0.0.1:8080/v1`.

## Testler

```bash
python -m tools.test_all            # arayüz + sözdizimi + backend; MySQL ayarlıysa SQL testleri de
python -m tools.test_all --no-db    # MySQL gerektirenleri atla
```

| Komut | Ne çalıştırır | MySQL |
| --- | --- | --- |
| `npm test` | arayüz akış testleri (jsdom, sahte API) | Hayır |
| `npm run check` | bütün betiklerde sözdizimi | Hayır |
| `python -m pytest` | backend testleri; `UKUS_TEST_MYSQL=1` ile veritabanlı | İsteğe bağlı |
| `node db/tests/run_*.mjs` | SQL testleri (faturalama, kapasite, kimlik) | Evet |

- **Veritabanı:** Testler kendi atılabilir şemalarını kurar; `ukus`'a dokunmaz.
- **CI:** Her PR'da yalnızca değişen alanın testlerini çalıştırır.

## Sık karşılaşılan sorunlar

| Belirti | Çözüm |
| --- | --- |
| `npm.ps1 cannot be loaded` | PowerShell'de `npm.cmd` yaz ya da `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`. |
| `address already in use` | 3000 portu dolu; diğer sunucuyu kapat ya da `.env`'de başka `PORT`. |
| `/api/health` → `"database":"error"` | MySQL çalışmıyor ya da `.env`'deki `MYSQL_*` yanlış. |
| `1045 Access denied` | MySQL root parolası yanlış; aşağıdaki sıfırlama adımları. |
| Türkçe karakterler `?` | `mysql`'e `--default-character-set=utf8mb4` ekle. |
| Giriş kartında "Bu sayfa yalnızca sitenin görünümünü gösteriyor" | Bu adreste sunucu yok; listeden açık bir sunucu seç ya da `run-local` ile aç. |

<details>
<summary>MySQL root parolasını sıfırlama (Windows)</summary>

Yönetici PowerShell'de çalıştır; `YeniParola123` yerine kendi parolanı yaz.

1. Parola dosyasını oluştur:

   ```powershell
   Set-Content -Path C:\mysql-init.txt -Encoding ascii -Value "ALTER USER 'root'@'localhost' IDENTIFIED BY 'YeniParola123';"
   ```

2. Servisi durdur: `Stop-Service MySQL80`
3. MySQL'i dosyayla elle başlat ve "ready for connections" mesajını bekle:

   ```powershell
   & "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysqld.exe" --defaults-file="C:\ProgramData\MySQL\MySQL Server 8.0\my.ini" --init-file=C:\mysql-init.txt --console
   ```

4. İkinci bir pencerede kapat: `mysqladmin -uroot -p shutdown`
5. Servisi başlat (`Start-Service MySQL80`) ve dosyayı sil (`Remove-Item C:\mysql-init.txt`).
6. Yeni parolayı `.env`'deki `MYSQL_PWD` ve `MYSQL_SETUP_PWD`'ye yaz.

</details>

## Özellikler

| Ekran | Kim görür | Neler yapılır |
| --- | --- | --- |
| Çalışma alanı | Bireysel, kurumsal | Akışlı sohbet; her yanıtta kimin cevap verdiği görünür (sağlayıcı sunucusu ya da yerel model); durdurma, oturum geçmişi, API örneği |
| Genel bakış | Bireysel, kurumsal | İstek, token, maliyet ve cache hit; dönem ve proje filtresi, grafikler |
| Modeller | Herkes | Katalog, fiyat dönemleri, karşılaştırma; *Sağlayıcı sunucusu* / *Yerel model* etiketi |
| İstek kayıtları | Bireysel, kurumsal | Filtreler, maliyet dökümü, CSV |
| API anahtarları | Bireysel, kurumsal | Oluşturma (bir kez gösterilir), iptal |
| MCP bağlantıları | Bireysel, kurumsal | Projeye bağlı bağlantılar |
| Projeler, Organizasyon | Kurumsal | Takımlar, üyeler, roller (son yönetici korunur) |
| Faturalandırma | Kurumsal | Abonelik, indirimler, faturalar, ödeme, harcama raporu |
| Bakiye | Bireysel | Bakiye yükleme (simülasyon), hareketler |
| Sağlayıcı paneli | Sağlayıcı | Kendi model sunucusu, modeller, fiyatlar, kapasite, istatistik; ilk girişte *Başlarken* |
| Platform yönetimi | Platform yöneticisi | Sağlayıcı başvuruları, sağlayıcı açma, parola sıfırlama, indirimler, dönem faturaları |

- **Sağlayıcı olmak:** Giriş ekranında *Sağlayıcı olarak başvur*. Platform yöneticisi onaylayınca sağlayıcı kendi parolasıyla girer; sunucusunu, kapasitesini ve modellerini panelinden ayarlar.
- **Model sunucuları:** Sağlayıcının sunucusu kısa bir yoklamaya cevap veriyorsa istek oraya gider. Cevap vermiyorsa ya da sunucu tanımlı değilse yerel llama.cpp yedek olarak yanıtlar. Yanıtlayan sunucu istek kaydına yazılır.
  - Sağlayıcı sunucusu yanıtın ortasında koparsa o kayıt ücretsiz kapanır; yerel yedek yeni bir kayıtla yanıtı baştan üretir ve yalnızca o ücretlenir. Arayüz yarım metni atar ve "YEREL YEDEK · sağlayıcı sunucusu yanıt sırasında koptu" gösterir.
  - Akışlı OpenAI API'sinde gönderilmiş metin geri alınamadığı için yedeğe yalnızca ilk metinden önce geçilir.
- **Maliyet:** `((giriş − cache) × giriş fiyatı + çıkış × çıkış fiyatı + cache × cache fiyatı) / 1.000.000`. Yalnızca başarılı istekler ücretlenir.
  - Tutarları veritabanı hesaplar; arayüz yalnızca gösterir.
  - Fiyat değişikliği ileri tarihli yeni bir dönem açar.
- **Gizlilik:** Sohbet içeriği veritabanına yazılmaz; yalnızca istek kaydı (token, süre, maliyet) tutulur.
- **Şifreleme:** Sağlayıcının sunucu anahtarı veritabanına AES-256-GCM ile şifreli yazılır (`backend/secretbox.py`). Anahtar `.env`'deki `UKUS_DATA_KEY`'dedir, veritabanında değil; `run-local` ilk kurulumda üretir. Bu değer değişirse şifreli değerler çözülemez.

## Bilinen eksikler

| Eksik | Gerekçe | Takip |
| --- | --- | --- |
| Pages için sunucu seçimi ve tünel geçicidir | Kalıcı sunucu henüz yok | [#48](https://github.com/usenyilmaz/BIL-372-AI-Inference-Service/issues/48) |
| Bazı antivirüs web kalkanları (ör. Avast) yolu `/mcp` ile biten cevapları bozar | MCP listesi bu yüzden `/api/mcp/connections`'tan okunur | — |

## Proje yapısı

```text
index.html, styles.css, assets/    arayüzün statik dosyaları
src/                               arayüz modülleri: core (kabuk), api, accounts (oturum), store (veri yükleme),
                                   identity, models, access, inference, billing, overview, platform
backend/                           FastAPI: app.py, db.py, errors.py, cors.py; alan paketleri identity/, catalog/,
                                   inference/, billing/ (her birinin SQL'i kendi queries.py dosyasında)
db/                                şema (00–60), seed/, sample/ (örnek veri), tests/ (SQL testleri)
tests/                             app.test.cjs (arayüz), api/ ve identity_api/ (backend)
tools/                             db_setup.py, dev_setup.py, test_all.py, check.mjs
deploy/                            docker-compose.yml (MySQL), wsl/llama-server.sh
docs/                              örnek hesaplar, ekran görüntüleri, tasarım belgeleri
```

Katkı kuralları: [CONTRIBUTING.md](CONTRIBUTING.md).
