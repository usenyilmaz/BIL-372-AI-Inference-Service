# Veritabanı normalizasyonu

Şema, Elmasri-Navathe'nin iki bölümüne göre gözden geçirildi:

- **Bölüm 14:** 1NF, 2NF, 3NF ve tasarım kuralları.
- **Bölüm 9:** ER/EER'den ilişkisel modele eşleme.

Bulunan sorunların yedisi düzeltildi. Bazı tekrarlar bilinçli olarak kaldı; gerekçeleri aşağıda.

**Sonuç:**

- 19 tablo 22'ye çıktı.
- Bilinçli istisnalar dışında her tablo 3NF'de.
- Türetilebilen değerler saklanmıyor; ya üretilmiş sütun ya da görünüm.

## Yapılan düzeltmeler

| # | Önce | Sorun | Sonra |
| --- | --- | --- | --- |
| 1 | `payment.method = 'fail'` ödemenin sonucunu belirliyordu | **3NF:** `method → status` geçişli bağımlılığı | `method` yalnızca `saved` / `transfer`. Sonuç (`status`) bağımsız. Başarısız ödeme simülasyonu yordamlara `p_simulate_failure` ile, API'ye `simulateFailure` ile gelir. |
| 2 | `invoice.period_start`, `period_end` saklanıyordu | **3NF:** `period → period_start, period_end` | Sütunlar silindi. Sınırlar `fn_billing_period_start/end(period)` ile hesaplanır. |
| 3 | `inference_request.served_model` "Sağlayıcı · model" metni | **1NF:** bölünebilir değer. **3NF:** sağlayıcı ve model `price_id` zincirinden zaten belli. | `served_by` (`provider` / `local` / `fallback`) ve `local_model` (yalnızca yerel model yanıtladığında dolu). |
| 4 | `inference_request.created_at` ve `started_at` | Tekrar: hep aynı değerle yazılıyordu | `started_at` silindi. |
| 5 | Giriş bilgileri üç tabloya dağılmıştı (`customer`/`individual_user`, `org_user`, `provider`). E-posta tekliği bir kilit yordamıyla korunuyordu. | **Eşleme Adım 9:** anahtarları farklı süper sınıfların kategorisi (union type) yapay anahtarla eşlenmemişti. `customer.email`, giriş adresinin kopyasıydı. | Yeni **`account`** tablosu (yapay anahtar `account_id`): e-posta, parola özeti, kapalı/son giriş, parola değiştirme zorunluluğu. `email UNIQUE` artık gerçek bir kısıt; `sp_identity_claim_email` ve `GET_LOCK` kalktı. |
| 6 | `provider.endpoint_*` ve `provider.application_*` çoğu satırda NULL'dı | **"NULL'ları azaltın"** kuralı; **Adım 3** (1:1, FK yaklaşımı) | Yeni **`provider_endpoint`** ve **`provider_application`** tabloları (PK aynı zamanda FK). Başvuru durumu saklanmaz: `decided_at` boşsa bekliyor. |
| 7 | `invoice.status` saklanıyor ve her ödemede güncelleniyordu. `discount_amount` ve `total` elle yazılıyordu. | Türetilmiş öznitelikler: ödemelerle ya da satırın kendisiyle çelişebilirdi | Durum **`v_invoice_balance`** görünümünden gelir (`fn_invoice_status`). `discount_amount` ve `total` **üretilmiş (GENERATED) sütun**dur. Fatura artık hiç güncellenmez (`trg_invoice_no_update`). |

## Bilinçli istisnalar

- **`org_user_team.organization_id`, `team_project.organization_id`**
  - **Kural açısından:** `user_id → organization_id` kısmi bağımlılığı, yani 2NF ihlali.
  - **Neden duruyor:** Sütun, bileşik yabancı anahtarların parçası. Başka kurumun üyesinin, takımının ya da projesinin bağlanmasını veritabanı kendisi engeller.
  - **Anomali yok:** Değer iki FK ile denetlendiği için çelişemez.
  - **Alternatifi daha zayıf:** Sütunu kaldırıp aynı kuralı bir tetikleyiciyle korumak.
- **Alt tablolardaki sabit tür sütunları** (`customer_type`, `account_type`)
  - Eşleme 8A'da ayrık (disjoint) alt sınıfları kısıtla zorlamanın yolu bunlar: bir müşteri ya da hesap yalnızca bir alt türe bağlanabilir.
- **Anlık görüntüler**
  - **Hangileri:** `invoice.subtotal`, `invoice.discount_rate`, `inference_request.cost`, `inference_request.max_instances_at_request`.
  - **Neden saklanıyor:** O anın kaydı bunlar. Fiyat, indirim ya da kapasite sonradan değişse de kesilmiş fatura ve kapanmış istek değişmemeli.
  - **`cost` neden saf hesap değil:** Bireysel hesapta ayrılan tutarla sınırlanıyor.
- **`invoice.usage_period`, `subscription.active_customer_id`**
  - Üretilmiş sütunlar; MySQL'de olmayan kısmi UNIQUE indeksin yerini tutuyorlar.

## Tablolar (22)

| Alan | Tablolar |
| --- | --- |
| Kimlik (9) | `account`, `customer`, `individual_user`, `organization`, `org_user`, `team`, `project`, `org_user_team`, `team_project` |
| Model ve erişim (7) | `provider`, `provider_endpoint`, `provider_application`, `ai_model`, `model_price`, `api_key`, `mcp_connection` |
| Faturalama (5) | `subscription`, `discount`, `subscription_discount`, `invoice`, `payment` |
| Inference (1) | `inference_request` |

Görünümler: `v_usage_daily`, `v_invoice_balance`.

## Parola ve anahtar sahipliği

Şema, sohbet tablolarıyla 24'e ve bu iki ilişki tablosuyla 26'ya çıktı.
Parola tanımlanmışsa özeti `account_credential` tablosunda tutulur. `account_id` hem birincil anahtar hem `account` tablosuna yabancı anahtardır. `password_hash` boş bırakılamaz. Sadece katalogda bulunan bir sağlayıcının bu tabloda kaydı yoktur.

Kurum üyesi atanmış anahtarın sahipliği `api_key_owner` tablosunda tutulur. `key_id` birincil anahtardır ve `api_key` tablosuna işaret eder. `owner_user_id` zorunludur ve `org_user` tablosuna işaret eder. Tetikleyici, üyenin anahtarın projesiyle aynı kuruma ait olduğunu denetler. Bireysel anahtarlar ve üyesi bilinmeyen eski anahtarlar için sahiplik satırı oluşturulmaz.

## Mevcut kurulumlar

Eski şemayla kurulmuş yerel veritabanı yeniden kurulmalıdır. Bu işlem yerel verileri siler.

```powershell
.\run-local.cmd -Sample   # ya da -Reset
```

`run-local` eski şemayı tanır, ne yapılacağını söyler ve durur. Kendi başına veri silmez. Ayrı bir uygulama hesabı kullanılıyorsa şema yeniden kurulduktan sonra kurulum yöneticisi db/security/ukus_app.sql dosyasını tekrar uygular.

## API ve arayüz

- **Değişmeyenler:**
  - Oturumdaki hesap kimlikleri (`customer_id`, `user_id`, `provider_id`).
  - Bütün uç noktaların adresleri ve cevapları.
- **Değişenler:**
  - **Ödeme ve bakiye yükleme:** gövdede `method: "saved" | "transfer"` ve isteğe bağlı `simulateFailure: true`. Arayüzdeki "Başarısız ödeme (deneme)" seçeneği bunu gönderir.
  - **İstek kayıtları:** her kayıtta yeni `servedBy` alanı (`provider` / `local` / `fallback`) var.
  - **Seed'deki ilk kurum yöneticisi:** artık `deniz@workspace.example`. E-posta bütün hesaplarda tek olduğu için bireysel hesapla (`user@example.com`) aynı adresi kullanamaz.
