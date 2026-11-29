"""SQL exercises assigned to Anıl. Connections use parameterized SQL and dictionary rows."""

def find_login(conn, email: str):
    """Return kind, id, password_hash and disabled_at for the login email, or None."""
    # Anıl with hand [A-H1]
    # Amaç: E-postayla giriş yapacak hesabı bul.
    # Girdi: email, giriş formundaki e-posta adresidir.
    # Çıktı: kind, id, password_hash ve disabled_at alanlarını içeren tek sözlük. Eşleşme yoksa None.
    # Bireysel: customer(customer_id, email) ve individual_user(customer_id, password_hash, disabled_at).
    # İki tablodaki customer_id aynı kişiyi gösterir. Bireysel giriş adresi customer.email alanıdır.
    # Kurumsal: org_user(user_id, email, password_hash, disabled_at). Üyenin giriş adresi org_user.email alanıdır.
    # Sağlayıcı: provider(provider_id, email, password_hash, disabled_at).
    # Çıktıdaki id sırasıyla customer_id, user_id veya provider_id olur. kind hesap türünden gelir.
    # Kural: Türler individual, organization ve provider. Kapalı hesabı da döndür; parola ve durum kontrolünü giriş ucu yapar.
    # SQL: Değerleri %s parametreleriyle bağla. f-string veya metin birleştirme kullanma.
    # Test: pytest -m hand -k A_H1
    raise NotImplementedError("Anıl with hand [A-H1]")


def record_account_event(conn, kind: str, account_id: int, event: str):
    """Set the current account's UTC login or disable timestamp. Return nothing."""
    # Anıl with hand [A-H7]
    # Amaç: Doğrulanmış girişin veya hesap kapatmanın zamanını kaydet.
    # Girdi: kind hesap türüdür. account_id girişte doğrulanmış hesaptan, kapatmada oturumdan gelir. event: login veya disable.
    # Çıktı: Dönüş değeri yok. Yalnızca belirtilen hesap güncellenir.
    # Hesap anahtarları: individual_user.customer_id, org_user.user_id, provider.provider_id.
    # Üç tabloda da last_login_at ve disabled_at, NULL alabilen DATETIME(6) sütunlarıdır.
    # account_id kurumsal oturumda üyeyi (org_user.user_id) gösterir.
    # Kural: login için last_login_at, disable için disabled_at alanına UTC_TIMESTAMP(6) yaz. Tür ve olayı sabit seçeneklerden eşleştir. Kapatma transaction’ını çağıran uç yönetir.
    # SQL: Değerleri %s parametreleriyle bağla. f-string veya metin birleştirme kullanma.
    # Test: pytest -m hand -k A_H7
    raise NotImplementedError("Anıl with hand [A-H7]")


def members(conn, organization_id: int, team: int | None):
    """List active organization members with id, fullName, email, role and teams; optional team filter."""
    # Anıl with hand [A-H2]
    # Amaç: Kurumun aktif üyelerini takımlarıyla birlikte listele.
    # Girdi: organization_id oturumdan gelir. team isteğe bağlı takım kimliğidir.
    # Çıktı: Her üye için id, fullName, email, role ve teams. Her takımın id ve name alanları vardır.
    # Üye: org_user(user_id, organization_id, full_name, email, role, disabled_at). Aktif üyede disabled_at NULL olur.
    # Üyelik: org_user_team(user_id, team_id, organization_id). Takım: team(team_id, organization_id, name).
    # API eşlemesi: user_id → id, full_name → fullName. teams listesindeki id ve name, team.team_id ve team.name alanlarıdır.
    # Kural: Kurum sınırını koru. Filtre yokken takımsız üyelerin teams alanı boş liste olmalı. Aynı üyeyi iki kez döndürme.
    # SQL: Değerleri %s parametreleriyle bağla. f-string veya metin birleştirme kullanma.
    # Test: pytest -m hand -k A_H2
    raise NotImplementedError("Anıl with hand [A-H2]")


def projects(conn, user):
    """Return visible projects as id, name, requests and cost for the current billing month."""
    # Anıl with hand [A-H3]
    # Amaç: Görülebilen projelerin bu ayki istek sayısını ve maliyetini getir.
    # Girdi: user oturumdaki hesabı, müşteri kimliğini ve rolü taşır.
    # Çıktı: Proje başına id, name, requests ve cost. Kullanımı olmayan projede iki toplam da sıfırdır.
    # Oturum: user.kind, user.role, user.customerId ve user.id. Kurumsal üyede user.id üyenin, user.customerId kurumun kimliğidir.
    # Proje: project(project_id, customer_id, name). Çıktıdaki id, project_id alanıdır.
    # Görünürlük: org_user_team(user_id, team_id, organization_id) ve team_project(team_id, project_id, organization_id).
    # Kullanım: api_key(key_id, project_id) projeyi inference_request(request_id, key_id, created_at, cost) kayıtlarına bağlar.
    # requests hesaplanan istek sayısıdır. Dönem alanı inference_request.created_at, tutar alanı inference_request.cost (DECIMAL(20,8)).
    # Kural: Bireysel hesap kendi projelerini, kurum yöneticisi kurumun tamamını, diğer üyeler kendi takımlarının projelerini görür.
    # Dönem: UTC fatura ayının başlangıcı dahil, sonraki ayın başlangıcı hariç. Birden çok takım aynı projeye bağlıysa kullanımı iki kez sayma.
    # SQL: Değerleri %s parametreleriyle bağla. f-string veya metin birleştirme kullanma.
    # Test: pytest -m hand -k A_H3
    raise NotImplementedError("Anıl with hand [A-H3]")


def add_membership(conn, organization_id: int, team_id: int, user_id: int):
    """Link an existing member to a team in the authenticated organization."""
    # Anıl with hand [A-H4]
    # Amaç: Kurumdaki bir üyeyi aynı kurumdaki takıma ekle.
    # Girdi: organization_id oturumdan, team_id URL’den, user_id istek gövdesinden gelir.
    # Çıktı: Dönüş değeri yok. API başarılı eklemede 204 döner.
    # Üyelik: org_user_team(user_id, team_id, organization_id). Birincil anahtar (user_id, team_id) çiftidir.
    # Dış anahtarlar: (user_id, organization_id) → org_user(user_id, organization_id);
    # (team_id, organization_id) → team(team_id, organization_id). İki bağlantıda da aynı kurum kimliği kullanılır.
    # Kural: Üyelikte kurum kimliğini koru. Tekrarlanan bağın 1062, geçersiz dış anahtarın 1452 hatasını ortak işleyiciye bırak.
    # SQL: Değerleri %s parametreleriyle bağla. f-string veya metin birleştirme kullanma.
    # Test: pytest -m hand -k A_H4
    raise NotImplementedError("Anıl with hand [A-H4]")


def create_project(conn, user, name: str, team_ids: list[int]):
    """Atomically create the customer's project and team links. Return {id, name}."""
    # Anıl with hand [A-H5]
    # Amaç: Müşterinin projesini oluştur ve seçilen takımlara bağla.
    # Girdi: user oturumdan gelir. name proje adıdır. team_ids uçta doğrulanmış, tekrarsız listedir.
    # Çıktı: Yeni projenin id ve name alanlarını içeren sözlük.
    # Proje: project(project_id, customer_id, name, created_at). customer_id için user.customerId kullanılır.
    # project_id otomatik üretilir. name VARCHAR(120), created_at varsayılan olarak UTC zamanıdır.
    # Takım bağı: team_project(team_id, project_id, organization_id). Birincil anahtar (team_id, project_id) çiftidir.
    # organization_id, team.organization_id ve proje sahibi project.customer_id ile eşleşir. Yanıttaki id yeni project_id değeridir.
    # Kural: Müşteri kimliğini oturumdan al. Projeyi ve tüm takım bağlarını tek transaction içinde yaz. Bir bağ başarısızsa projeyi de geri al.
    # SQL: Değerleri %s parametreleriyle bağla. f-string veya metin birleştirme kullanma.
    # Test: pytest -m hand -k A_H5
    raise NotImplementedError("Anıl with hand [A-H5]")


def change_role(conn, organization_id: int, member_id: int, role: str):
    """Change an active member's role atomically, preserving the last active admin."""
    # Anıl with hand [A-H6]
    # Amaç: Aktif kurum üyesinin rolünü değiştir.
    # Girdi: organization_id oturumdan, member_id URL’den gelir. role değeri admin, developer veya viewer olabilir.
    # Çıktı: Dönüş değeri yok. Başarıda API 204, son yönetici korumasında 409 döner.
    # Üye: org_user(user_id, organization_id, role, disabled_at). member_id → user_id; oturumdaki user.customerId → organization_id.
    # role VARCHAR(16) alanıdır. Aktif üyede disabled_at NULL olur. Yönetici sayısı yalnızca aynı kurumun aktif üyelerinden hesaplanır.
    # Kural: Kontrol ve değişikliği aynı transaction içinde yap. Eşzamanlı iki değişiklik de kurumu aktif yöneticisiz bırakamamalı.
    # SQL: Değerleri %s parametreleriyle bağla. f-string veya metin birleştirme kullanma.
    # Test: pytest -m hand -k A_H6
    raise NotImplementedError("Anıl with hand [A-H6]")
