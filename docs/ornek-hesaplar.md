# Örnek hesaplar

Veritabanı örnek veriyle kurulduğunda giriş yapılabilen hesaplar. Kurulum:

```powershell
.\run-local.cmd -Sample          # ya da: python -m tools.db_setup --reset --sample
```

Sonra <http://127.0.0.1:3000> adresini aç.

**Bu sayfada listelenen örnek giriş hesaplarının demo parolası: `ukus-sample-2026`**

| Hesap türü | E-posta | Ad | Ne görür? |
| --- | --- | --- | --- |
| Bireysel | `user@example.com` | Deniz Kaya | Çalışma alanı, genel bakış, modeller, kayıtlar, anahtarlar, MCP, projeler, bakiye |
| Kurum yöneticisi | `elif@workspace.example` | Elif Kaya | Müşteri ekranları + organizasyon (üye/takım yönetimi), faturalandırma, harcama raporu |
| Kurum yöneticisi | `deniz@workspace.example` | Deniz Kaya | Seed'deki ilk yönetici. E-posta bütün hesaplarda tek olduğu için bireysel hesaptan (`user@example.com`) ayrı bir adres |
| Kurum geliştiricisi | `mert@workspace.example` | Mert Demir | Yalnızca kendi takımının projeleri, anahtarları ve kayıtları |
| Kurum geliştiricisi | `zeynep@workspace.example` | Zeynep Aydın | Yalnızca kendi takımının projeleri |
| Kurum geliştiricisi | `platform@example.com` | Burak Yılmaz | Platform takımının projeleri |
| Kurum geliştiricisi | `research@example.com` | Selin Arslan | Araştırma takımının projeleri |
| Kurum görüntüleyicisi | `can@workspace.example` | Can Öztürk | Ekranları görür, değiştiremez |
| Sağlayıcı | `ops@openlab.example` | Açık Model Lab | Sağlayıcı paneli: kapasite, modeller, fiyat dönemleri, istatistik |
| Sağlayıcı | `partners@anthropic.example.com` | Anthropic | Sağlayıcı paneli |
| Sağlayıcı | `partners@openai.example.com` | OpenAI | Sağlayıcı paneli |
| Platform yöneticisi | `admin@ukus.local` | — | Platform yönetimi: sağlayıcı açma, parola sıfırlama, indirimler, dönem faturaları |

**Yeni sağlayıcı:** Giriş ekranındaki *Sağlayıcı olarak başvur* ile başvurulur. Platform yöneticisi (`admin@ukus.local`) *Platform yönetimi > Sağlayıcı başvuruları*'ndan onaylayınca sağlayıcı, başvuruda seçtiği parolayla girer.

Platform yöneticisi veritabanında değil `.env`'de tanımlıdır (`ADMIN_EMAIL`, `ADMIN_PASSWORD_HASH`). `.\run-local.cmd -Sample`, `.env`'de yönetici yoksa yukarıdaki hesabı yazar; kendi yöneticini tanımladıysan ona dokunmaz.

Google, DeepSeek, Meta ve Mistral örnek sağlayıcıları model kataloğunu doldurur. Bunlara demo parolası atanmaz ve account_credential tablosunda kayıtları yoktur.

Bireysel proje anahtarları ve kurum üyesi atanmamış eski anahtarlar api_key_owner tablosunda satır taşımaz. Anahtarın projesi api_key.project_id ile her zaman bellidir.

Bu hesaplar yalnızca yerel geliştirme içindir. Gerçek bir sunucuda örnek veri yüklenmez ve parolalar değiştirilir.
