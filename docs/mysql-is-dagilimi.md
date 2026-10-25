# MySQL görev dağılımı

UKUŞ AI Inference as a Service - BİL 372

25 Ekim 2026 - Üç kişilik uygulama planı

## Amaç ve kapsam

Ara rapordaki 16 temel varlık ve 3 ara ilişki, toplam 19 MySQL tablosu olarak kurulacak. Bu belge, oluşturma işini raporda adı geçen Anıl Serdar Ünal, Ural Şenyılmaz ve Yavuz Selim Oktar arasında paylaştırır. Mevcut arayüze eklenen sağlayıcı kapasitesi de bu plana dahildir. Buradaki görevler uygulanacak işleri tarif eder; bu teslimde SQL şeması veya gerçek veritabanı bağlantısı oluşturulmaz.

## Sorumlular ve iş yükü

- **Anıl Serdar Ünal:** Kimlik, organizasyon, takım ve proje yönetimindeki 8 tablo. Diğer iki kişinin kullanacağı müşteri ve proje anahtarlarını önce tanımlar.
- **Ural Şenyılmaz:** Sağlayıcı, model, fiyatlandırma, erişim ve inference alanındaki 6 tablo. Token maliyeti, istek yaşam döngüsü ve eşzamanlı instance kapasitesinin sahibidir.
- **Yavuz Selim Oktar:** Abonelik, indirim, fatura ve ödeme alanındaki 5 tablo. Finansal tutarlılığı ve üç parçanın birlikte kurulup doğrulanmasını koordine eder.

Dağılım yalnızca tablo sayısına göre yapılmadı. Anıl'ın grubundaki küçük alt tür ve ara tablolar daha çok sayıda; Ural'ın kapasite/fiyat mantığı ile Yavuz'un faturalandırma ve bütünleştirme işi daha karmaşıktır. Her tablo için tek bir ana sorumlu vardır.

## Başlamadan önce ortak sözleşme

- **Hedef:** Plan MySQL 8.4 için hazırlanmıştır. Tüm tablolar InnoDB, karakter kümesi `utf8mb4`, ortak karşılaştırma düzeni `utf8mb4_0900_ai_ci` kullanır. Windows/Linux ad farklarını önlemek için fiziksel tablo adları küçük harfli `snake_case` olur; aşağıdaki adlar rapordaki mantıksal adlardır.
- **Kimlik ve zaman:** Ana kimlikler `BIGINT UNSIGNED`; bunlara bağlanan FK alanları aynı tip ve işarette olur. Alt türlerde müşteri kimliği yeniden üretilmez. Zamanlar UTC olarak `DATETIME(6)` içinde tutulur; görüntüleme saat dilimini arayüz dönüştürür.
- **Tutar ve kısıtlar:** Para/fiyat için `DECIMAL`, token için negatif olmayan tam sayılar kullanılır. Zorunlu ilişkiler `NOT NULL`, isteğe bağlı fatura ilişkisi `NULL` olabilir. FK, UNIQUE ve CHECK adları açıkça verilir. Kullanım/fatura geçmişinde varsayılan silme politikası RESTRICT; geçmiş kayıtlar fiziksel olarak silinmez.
- **İş kuralı sınırı:** MySQL CHECK, aynı satırdaki değerleri kontrol eder; alt sorgu veya başka tabloya bakarak toplamlık, kapasite ya da müşteri eşleşmesi kuramaz. Bu kurallar için aşağıdaki transaction ve kontrollü yazma akışları hazırlanır. [1-5]

<!-- pagebreak -->

# Anıl Serdar Ünal

Kimlik, organizasyon ve proje yönetimi - 8 tablo

## Oluşturulacak tablolar

- **Customer:** `customer_id`, benzersiz `email` ve `customer_type` alanlarını kurar. Tür yalnızca bireysel veya organizasyon olabilir. Bu anahtar Project, Subscription ve Invoice için ortak müşteri kimliğidir.
- **IndividualUser:** `customer_id` hem PK hem Customer FK'sıdır; `full_name` tutulur. Kendi AUTO_INCREMENT kimliği olmaz. Yalnızca bireysel müşteri türüne bağlanır.
- **Organization:** `customer_id` hem PK hem Customer FK'sıdır; `org_name` zorunludur. Team ve OrgUser bu müşteri kimliğine bağlanır. Yalnızca organizasyon müşteri türüne ait kayıt kabul eder.
- **OrgUser:** `user_id`, `email`, `full_name`, `role` ve `organization_id` alanlarını kurar. Organizasyon FK'sı Organization'a gider. Aynı organizasyonda aynı e-posta tekrarına izin verilmez; roller ortak bir izin listesiyle sınırlandırılır.
- **Team:** `team_id`, `name` ve `organization_id` alanlarını kurar. Organizasyon FK'sı zorunludur. Aynı organizasyonda takım adı benzersiz olur.
- **OrgUserTeam:** Üye-takım eşleşmesinde `(user_id, team_id)` bileşik PK kullanır. `organization_id` da taşınır. OrgUser ve Team üzerinde açık UNIQUE anahtarlar tanımlanarak iki bileşik FK ile üyenin ve takımın aynı organizasyondan olması sağlanır.
- **Project:** `project_id`, `name` ve `customer_id` alanlarını kurar. Proje tek bir Customer'a aittir; bireysel müşteri de doğrudan proje sahibi olabilir. APIKey ve MCPConnection için `project_id` sözleşmesini teslim eder.
- **TeamProject:** `(team_id, project_id)` bileşik PK kullanır. Ek `organization_id`, Team'in organizasyonu ve Project'in `customer_id` değeriyle bileşik FK üzerinden eşleştirilir. Böylece bir takım başka müşterinin projesine bağlanamaz.

## Kritik bütünlük işi

Customer'ın iki alt türünden tam olarak birine ait olması yalnızca iki FK ile tamamlanmaz. Anıl, tür uyuşmasını sağlayan kısıtları ve ana kayıtla uygun alt kaydı aynı transaction içinde oluşturan kontrollü yazma yordamını teslim eder. Uygulama hesabına bu akışı atlayarak doğrudan müşteri ekleme yetkisi verilmez. Yarım kalan işlem rollback olur; iki alt türün birden oluşturulması reddedilir.

Bileşik FK'ların hedefleri için `(user_id, organization_id)`, `(team_id, organization_id)` ve `(project_id, customer_id)` açık UNIQUE anahtarları tanımlanır. Ara ilişki alanlarında NULL kullanılmaz. Bu genişletmeler tablo sayısını artırmaz. [1,2]

## Teslim ve kabul

`10_identity.sql`, kendine ait seed/test dosyaları ve müşteri oluşturma yordamı teslim edilir. Bireysel müşteri, organizasyon, iki takım ve iki proje örneği hazırlanır. Yinelenen üyelik, farklı organizasyondan takım üyeliği, başka müşterinin projesine takım bağlama ve iki müşteri türünü aynı anda kullanma senaryoları reddedilmelidir. Ural ve Yavuz'a örnek `customer_id` ve `project_id` değerleri ile alan tipleri iletilir.

<!-- pagebreak -->

# Ural Şenyılmaz

Sağlayıcı, model, erişim ve inference - 6 tablo

## Oluşturulacak tablolar

- **Provider:** `provider_id`, `name`, `email` ve `max_instances` alanlarını kurar. Kapasite pozitif tam sayıdır ve sağlayıcının bütün modelleri için ortaktır. Arayüzdeki `maxInstances` bu alana karşılık gelir; her modele ayrı limit yazılmaz.
- **AIModel:** `model_id`, `name` ve zorunlu `provider_id` FK'sını kurar. Aynı sağlayıcıda model adı benzersiz olur. Arayüzdeki `providerId`, bu FK'ya eşlenir. Modelin sağlayıcısı geçmiş istekler varken değiştirilmez; gerekiyorsa yeni model kaydı açılır.
- **ModelPrice:** `price_id`, `model_id`, `input_price`, `output_price`, `cache_hit_price` ve `valid_from` alanlarını kurar. Fiyatlar USD / 1 milyon token birimindedir ve `DECIMAL(18,8)` kullanır. `(model_id, valid_from)` benzersizdir. Kullanılmış fiyat kaydı değiştirilmez; yeni dönem için yeni kayıt açılır.
- **APIKey:** `key_id` ve zorunlu `project_id` FK'sını kurar. Etiket, anahtar özeti/hash'i ve iptal zamanı ekler. Gerçek anahtarın tamamı düz metin tutulmaz; oluşturulduğunda bir kez gösterilir. İptal edilmiş anahtarla yeni inference başlatılmaz, eski kullanım kayıtları korunur.
- **MCPConnection:** `mcp_id`, `server_url` ve zorunlu `project_id` FK'sını kurar. Bağlantı adı ve etkinlik durumu ekler. URL biçimi kontrollü yazma katmanında doğrulanır; bağlantı kimlik bilgileri bu URL'ye düz metin gömülmez.
- **InferenceRequest:** `request_id`, `created_at`, üç token sayacı, `cost`, `key_id`, `price_id` ve isteğe bağlı `invoice_id` alanlarını kurar. APIKey, ModelPrice ve Invoice'a FK verir. `status`, başlangıç/bitiş zamanı, benzersiz istek/idempotency anahtarı ve `max_instances_at_request` ekler; maliyet `DECIMAL(20,8)` olur.

## Fiyat ve kapasite mantığı

İstek başlarken o model için `valid_from` değeri istek zamanını aşmayan en yeni fiyat seçilir; bulunan `price_id` isteğe yazılır. Giriş sayacına cache token dahildir. Maliyet, cache dışı giriş ile çıkış ve cache hit tutarlarının toplamıdır; sonuç tek bir ortak yuvarlama kuralıyla 8 ondalığa yazılır. `cache_hit_tokens <= input_tokens` ve negatif olmayan tutarlar satır kısıtlarıyla korunur.

Bir `running` istek bir instance kullanır. Sağlayıcı kimliği ModelPrice ve AIModel ilişkileri üzerinden bulunur; aynı sağlayıcıdaki farklı modeller ve projeler ortak limiti paylaşır. Durum `success`, `error` veya `cancelled` olduğunda kapasite bırakılır. Yeniden gelen aynı istek kimliği ikinci slot veya ikinci ücret oluşturmamalıdır. Transaction sırası 5. sayfada tanımlıdır.

## Teslim ve kabul

`20_models_access.sql` ilk beş tabloyu, `40_inference.sql` son tabloyu oluşturur. Ural kapasite ayırma/sonlandırma yordamlarını ve testlerini de teslim eder. İki sağlayıcı, aynı sağlayıcıda iki model, iki fiyat dönemi ve iptal edilmiş bir anahtar içeren seed hazırlanır. Eski fiyatın korunması, kapasite taşmaması ve hata/iptalde slotun bırakılması kanıtlanır.

<!-- pagebreak -->

# Yavuz Selim Oktar

Abonelik, indirim, fatura ve ödeme - 5 tablo

## Oluşturulacak tablolar

- **Subscription:** `subscription_id`, `plan` ve zorunlu `customer_id` FK'sını kurar. Başlangıç/bitiş zamanı ve etkinlik durumu ekler. Bu ilk sürümde bir müşterinin aynı anda en fazla bir etkin aboneliği vardır; değiştirme işlemi kontrollü transaction ile yapılır.
- **Discount:** `discount_id` ve `rate` alanlarını kurar. İndirim adı ile geçerlilik başlangıcı/bitişi eklenir. Oran `DECIMAL(5,2)` olup 0 ile 100 arasındadır; bitiş başlangıçtan önce olamaz.
- **SubscriptionDiscount:** `(subscription_id, discount_id)` bileşik PK kullanır ve iki ana tabloya FK verir. Yinelenen atama reddedilir. İlk sürümde geçerli indirimler toplanarak uygulanır ve toplam oran yüzde 100'ü geçemez; bu iş kuralı işlem içinde doğrulanır.
- **Invoice:** `invoice_id`, `period` ve zorunlu `customer_id` FK'sını kurar. Dönem başlangıç/bitişi, ara toplam, uygulanmış indirim oranı, indirim tutarı, nihai toplam, para birimi ve durum ekler. İlk sürümde müşteri/dönem/para birimi birleşimi benzersizdir; tarihler yarı açık aralıkla yorumlanır.
- **Payment:** `payment_id`, `amount` ve zorunlu `invoice_id` FK'sını kurar. İşlem zamanı, durum ve benzersiz ödeme işlem referansı/idempotency anahtarı ekler. Tutar pozitif `DECIMAL(20,8)` olur; aynı ödeme bildirimi ikinci tahsilat kaydı oluşturamaz.

## Faturaya bağlama ve ödeme

Yavuz, faturalanmamış başarılı istekleri döneme ve müşteriye göre seçer. İsteğin müşterisi APIKey, Project ve Customer ilişkisiyle bulunur. Başka müşterinin faturasıyla eşleştirme reddedilir. `invoice_id` başlangıçta NULL kalabilir; fatura oluşturulurken seçilen istekler aynı transaction içinde bağlanır. Hatalı/iptal istekler için mevcut demo politikası sıfır maliyettir; gerçek sağlayıcının kısmi ücret davranışı ayrıca kararlaştırılmalıdır.

Fatura, isteklerde saklanan maliyetlerin toplamından üretilir. İndirim ve tutarlar fatura üzerinde anlık görüntü olarak saklanır; daha sonra Discount veya ModelPrice değişince geçmiş fatura yeniden hesaplanmaz. Dönem sonu anı bir sonraki döneme aittir; sınırdaki bir istek iki faturada yer alamaz.

Başarılı ödemelerin toplamı fatura tutarını tamamlayınca fatura ödenmiş olur; kısmi ve başarısız ödeme ayrılır. Aynı faturaya eşzamanlı ödeme işlenirken fatura satırı kilitlenir; fazla ödeme bu ilk sürümde reddedilir. Finansal kayıtlarda silme yerine durum/iptal akışı kullanılır. [3,4]

## Teslim ve kabul

`30_billing.sql`, finansal seed/test dosyaları ve faturalama/ödeme yordamları teslim edilir. Yavuz ayrıca ortak kurulum sırasını ve `50_business_rules.sql` bütünleştirmesini koordine eder; Anıl'ın müşteri, Ural'ın kapasite yordamlarının içeriğini sahipleri yazar. Tekrarlanan faturalama/ödeme çağrısı, geçersiz indirim, dönem sınırı ve müşteri uyuşmazlığı senaryoları test edilir.

<!-- pagebreak -->

# Birlikte çalışma ve kurulum sırası

Bağımlılıklar ve ortak transaction protokolü

## Önce sözleşme, sonra paralel geliştirme

Üç kişi ilk oturumda anahtar tiplerini, fiziksel adları, durum değerlerini ve alanların NULL kurallarını birlikte kesinleştirir. Anıl Customer/Project anahtarlarını, Ural model/fiyat/kapasite alanlarını, Yavuz Invoice anahtarı ve dönem tanımını paylaşır. Ardından herkes kendi dosyasında paralel çalışabilir; bu dokümandaki dosya adları gelecekteki SQL teslim hedefleridir.

## Çalıştırılacak dosyalar

- **1. Anıl - `00_database.sql`:** Veritabanı, ortak karakter kümesi ve oturum ayarlarını hazırlar. Uygulama bağlantılarında UTC ve katı SQL modu kullanılır.
- **2. Anıl - `10_identity.sql`:** Customer; ardından IndividualUser/Organization; sonra OrgUser, Team ve Project; en son OrgUserTeam ile TeamProject kurulur.
- **3. Ural - `20_models_access.sql`:** Provider, AIModel ve ModelPrice bu sırayla; ardından mevcut Project'e bağlı APIKey ve MCPConnection kurulur.
- **4. Yavuz - `30_billing.sql`:** Subscription ve Discount; ardından SubscriptionDiscount; sonra Invoice ve Payment kurulur. Bu dosya Customer'a bağımlıdır.
- **5. Ural - `40_inference.sql`:** APIKey, ModelPrice ve Invoice hazır olduktan sonra InferenceRequest kurulur. `invoice_id` NULL olabilse de referans verilen Invoice tablosu önce bulunmalıdır.
- **6. Yavuz koordinasyonunda - `50_business_rules.sql`:** Üç sahibin yazma yordamları ve ortak kontrolleri birleştirilir; seed ve testler en son çalıştırılır. Yanlış sıralama FK kontrolleri kapatılarak gizlenmez.

## Instance kapasitesinin atomik korunması

Ural, kapasite işlemlerinde READ COMMITTED transaction kullanır ve ilgili Provider satırını `SELECT ... FOR UPDATE` ile kilitler. Bu kilit alındıktan sonra güncel `running` istekler sayılır. Limit doluysa işlem reddedilir; boşsa fiyat ve erişim doğrulanır, tek bir `running` InferenceRequest eklenir ve commit edilir. Sayım ile ekleme aynı kısa transaction içindedir. [3,5]

Dış AI isteği commit sonrasında yapılır; ağ yanıtı boyunca MySQL kilidi tutulmaz. Başarı, hata, iptal ve kapasite değiştirme akışları da önce aynı Provider satırını kilitler. Limit aktif sayının altına indirilemez. Uzun süre açık kalan istekler için zaman aşımı/heartbeat temizliği hazırlanır. Tekrarlanan bitirme çağrısı slotu ikinci kez bırakamaz; aktif sayı kaynağı durum kayıtlarıdır, ayrı bir kontrolsüz sayaç değildir.

`running` sayımı için istek durumu ve fiyat ilişkisini destekleyen indeksler eklenir; sorgu planı incelenir. Ön yüzdeki `providerId` ve `maxInstances`, API/DTO katmanında `provider_id` ve `max_instances` alanlarına çevrilir. Sekme içindeki mevcut demo limiti, bu sunucu denetiminin yerine geçmez.

<!-- pagebreak -->

# Tamamlanma ve ortak kontrol

Teslim ölçütleri, gözden geçirme ve kaynaklar

## Her kişinin teslim paketi

Her sorumlu kendi oluşturma dosyalarını, küçük bir seed kümesini, olumlu/olumsuz test sorgularını ve hangi iş kurallarını nerede uyguladığını açıklayan kısa notu teslim eder. Kimlik bilgileri veya gerçek kullanıcı verisi seed'e konulmaz. Yavuz temiz bir MySQL 8.4 veritabanında bütün dosyaları sırayla çalıştırarak 19 tablonun birlikte kurulmasını doğrular.

## Birleşik kabul senaryoları

- **Yapı:** INFORMATION_SCHEMA üzerinden 19 tablonun, tüm PK/FK/UNIQUE/CHECK tanımlarının ve ihtiyaç duyulan indekslerin varlığı doğrulanır. Anıl 8, Ural 6, Yavuz 5 tablonun sahibidir; eksik veya iki kez sahiplenilmiş tablo kalmaz.
- **Müşteri ve erişim:** Bireysel hesap takımsız proje açabilir; kurumsal hesap takım/proje ilişkilerini yönetebilir. Çapraz organizasyon üyeliği ve başka müşterinin projesine bağlanma reddedilir. Müşteri türünün toplam ve ayrık olma kuralı kontrollü yazma akışında test edilir.
- **Kullanım ve fiyat:** Giriş/çıkış/cache sayıları negatif olamaz; cache girişten büyük olamaz. Yeni fiyat eklense bile eski isteğin maliyeti değişmez. İptal anahtarıyla yeni istek başlatılamaz.
- **Eşzamanlı kapasite:** Limit 1 iken iki ayrı veritabanı bağlantısından aynı sağlayıcının farklı modellerine eşzamanlı istek gönderilir; yalnızca biri başlar. Başka sağlayıcı etkilenmez. Hata/iptal/zaman aşımı slotu bırakır; limit aktif sayının altına indirilemez.
- **Finans:** Aynı müşteri ve dönem için yinelenen faturalama tek sonuç üretir; başka müşterinin isteği faturaya alınamaz. Eski faturanın indirimi sabit kalır. Aynı ödeme referansı iki kez işlenmez; başarısız ödeme toplamı artırmaz.
- **Tekrar ve hata:** Yarım kalan iş transaction ile geri alınır. Çakışan yazma, tekrar deneme ve servis kapanması senaryoları çalıştırılır; yeniden başlayan süreç kapasiteyi sızdırmamalıdır. FK kontrolleri açıkken temiz kurulum ve testler başarılı olmalıdır.

## İnceleme ve birleştirme

Anıl Ural'ın proje erişim bağlantılarını, Ural Yavuz'un istek/fatura eşleştirmesini, Yavuz Anıl'ın müşteri/organizasyon bütünlüğünü gözden geçirir. Herkes kendi bölümünü küçük bir dalda geliştirir; ana dalda ortak alan adı ve tip değişikliği diğer iki kişiye bildirilmeden yapılmaz. Yavuz bütünleştirme sonucunu toplar; son kabulü üç kişi birlikte verir.

## Dayanaklar

Proje kapsamı, ekip adları ve 19 varlık: kullanıcı tarafından sağlanan “UKUŞ AI Inference As Service” ara raporu, sayfa 1-4. Kapasite gereksinimi: mevcut UKUŞ AI arayüzündeki sağlayıcı-instance akışı. Veri tipleri ve transaction yaklaşımı bu iş bölümünün uygulama kararlarıdır.

- [1] [MySQL 8.4 - FOREIGN KEY Constraints](https://dev.mysql.com/doc/refman/8.4/en/create-table-foreign-keys.html)
- [2] [MySQL 8.4 - CHECK Constraints](https://dev.mysql.com/doc/refman/8.4/en/create-table-check-constraints.html)
- [3] [MySQL 8.4 - Locking Reads](https://dev.mysql.com/doc/refman/8.4/en/innodb-locking-reads.html)
- [4] [MySQL 8.4 - DECIMAL / NUMERIC](https://dev.mysql.com/doc/refman/8.4/en/fixed-point-types.html)
- [5] [MySQL 8.4 - Transaction Isolation Levels](https://dev.mysql.com/doc/refman/8.4/en/innodb-transaction-isolation-levels.html)
