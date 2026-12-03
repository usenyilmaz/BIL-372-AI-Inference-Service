"""Katalog sorguları: model kataloğu, API anahtarları, istek kayıtları, sağlayıcı paneli ve MCP bağlantıları.

Değerler her zaman %s parametresiyle bağlanır; dinamik SQL yalnızca sabit parçalardan kurulur. Veritabanı hataları
(1062, 1452, 3819, 45xxx) yutulmaz. Müşteri/sahiplik kimliği oturumdan gelir. `conn` PyMySQL bağlantısıdır:
autocommit açık, satırlar dict.
"""


def list_models(conn) -> list[dict]:
    """Yayındaki modeller, sağlayıcı adı, şu an geçerli fiyat ve varsa planlanmış bir sonraki fiyat.

    Fiyatlar USD / 1M token. Geçerli fiyatı olmayan model listelenmez; sonraki dönem yoksa next* alanları None.
    Sağlayıcı adına, sonra model adına göre sıralı.
    """
    # Geçerli dönem: valid_from <= şimdi olanların en yenisi; sonraki dönem: valid_from > şimdi olanların en erkeni.
    # (model_id, valid_from) benzersiz olduğu için iki alt sorgu da tek satıra eşleşir.
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT m.model_id AS id, m.name, m.provider_id AS providerId, pr.name AS providerName,
                   m.context_length AS contextLength,
                   cur.input_price AS inputPrice, cur.output_price AS outputPrice,
                   cur.cache_hit_price AS cacheHitPrice, cur.valid_from AS priceValidFrom,
                   nxt.input_price AS nextInputPrice, nxt.output_price AS nextOutputPrice,
                   nxt.cache_hit_price AS nextCacheHitPrice, nxt.valid_from AS nextValidFrom
            FROM ai_model m
            JOIN provider pr     ON pr.provider_id = m.provider_id
            JOIN model_price cur ON cur.model_id = m.model_id
                                AND cur.valid_from = (SELECT MAX(x.valid_from) FROM model_price x
                                                      WHERE x.model_id = m.model_id AND x.valid_from <= UTC_TIMESTAMP(6))
            LEFT JOIN model_price nxt ON nxt.model_id = m.model_id
                                     AND nxt.valid_from = (SELECT MIN(y.valid_from) FROM model_price y
                                                           WHERE y.model_id = m.model_id AND y.valid_from > UTC_TIMESTAMP(6))
            WHERE m.is_active
            ORDER BY pr.name, m.name, m.model_id
            """
        )
        return cur.fetchall()


def insert_api_key(conn, project_id: int, owner_user_id: int | None, label: str, key_hash: str, key_hint: str) -> int:
    """Yeni API anahtarı kaydı; yeni key_id döner.

    Düz anahtar veritabanına yazılmaz: çağıran SHA-256 özetini (key_hash) ve son karakterlerini (key_hint) verir.
    owner_user_id kurumsal üyedir, bireysel hesapta None. Aynı özet 1062, sahip projenin organizasyonundan
    değilse 45114, olmayan proje 1452 verir.
    """
    conn.begin()
    try:
        with conn.cursor() as cur:
            cur.execute(
                "INSERT INTO api_key (project_id, label, key_hash, key_hint) VALUES (%s, %s, %s, %s)",
                (project_id, label, key_hash, key_hint),
            )
            key_id = cur.lastrowid
            if owner_user_id is not None:
                cur.execute(
                    "INSERT INTO api_key_owner (key_id, owner_user_id) VALUES (%s, %s)",
                    (key_id, owner_user_id),
                )
        conn.commit()
        return key_id
    except BaseException:
        conn.rollback()
        raise


def _request_scope(customer_id: int, member_user_id: int | None) -> tuple[list[str], list]:
    """İstek sorgularının ortak kapsamı: müşterinin projeleri; member_user_id verilirse yalnızca üyenin takımlarınınki."""
    where, args = ["p.customer_id = %s"], [customer_id]
    if member_user_id is not None:
        where.append(
            "EXISTS (SELECT 1 FROM team_project tp JOIN org_user_team ut ON ut.team_id = tp.team_id"
            " WHERE tp.project_id = p.project_id AND ut.user_id = %s)"
        )
        args.append(member_user_id)
    return where, args


def list_requests(
    conn,
    customer_id: int,
    member_user_id: int | None,
    project_id: int | None,
    model_id: int | None,
    status: str | None,
    from_at,
    to_at,
    limit: int,
    offset: int,
    period: str | None = None,
    search: str | None = None,
) -> dict:
    """İstek kayıtları: {"total", "items"}; en yeni önce, sayfa sayfa.

    member_user_id verilirse yalnızca o üyenin takımlarının projeleri. project_id, model_id, status, from_at, to_at,
    period ('YYYY-MM', Europe/Istanbul dönemi) ve search None ise filtre yoktur; tarih aralığı [from_at, to_at)
    created_at'e uygulanır. search istek numarasıyla tam, model, proje ya da anahtar adıyla kısmi eşleşir.
    total sayfadan bağımsızdır. durationMs: finished_at − created_at (ms), çalışan istekte None.
    """
    where, args = _request_scope(customer_id, member_user_id)
    if project_id is not None:
        where.append("p.project_id = %s")
        args.append(project_id)
    if model_id is not None:
        where.append("mp.model_id = %s")
        args.append(model_id)
    if status is not None:
        where.append("r.status = %s")
        args.append(status)
    if from_at is not None:
        where.append("r.created_at >= %s")
        args.append(from_at)
    if to_at is not None:
        where.append("r.created_at < %s")
        args.append(to_at)
    if period is not None:
        where.append("r.created_at >= fn_billing_period_start(%s) AND r.created_at < fn_billing_period_end(%s)")
        args += [period, period]
    if search:
        like = "%" + search.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        where.append("(r.request_id = %s OR m.name LIKE %s OR p.name LIKE %s OR k.label LIKE %s)")
        args += [int(search) if search.isdigit() else 0, like, like, like]
    keys = " FROM inference_request r JOIN api_key k ON k.key_id = r.key_id JOIN project p ON p.project_id = k.project_id"
    models = (
        " JOIN model_price mp ON mp.price_id = r.price_id"
        " JOIN ai_model m     ON m.model_id = mp.model_id"
        " JOIN provider pr    ON pr.provider_id = m.provider_id"
    )
    condition = " WHERE " + " AND ".join(where)
    # Her isteğin fiyat dönemi, modeli ve sağlayıcısı vardır (NOT NULL yabancı anahtarlar); bu birleştirmeler satır
    # sayısını değiştirmez. Sayım yalnızca model ya da arama süzgecinde onlara ihtiyaç duyar.
    count_source = keys + (models if model_id is not None or search else "") + condition
    with conn.cursor() as cur:
        cur.execute("SELECT COUNT(*) AS total" + count_source, args)
        total = cur.fetchone()["total"]
        cur.execute(
            "SELECT r.request_id AS id, p.project_id AS projectId, p.name AS projectName,"
            " k.key_id AS keyId, k.label AS keyLabel, m.model_id AS modelId, m.name AS modelName,"
            " pr.name AS providerName, r.served_by AS servedBy,"
            # Sağlayıcı yanıtladığında model ve sağlayıcı fiyat zincirinden bellidir; kayıtta yalnızca yerel model adı var.
            " IF(r.served_by = 'provider', CONCAT(pr.name, ' · ', m.name), r.local_model) AS servedModel,"
            " r.status, r.error_code AS errorCode,"
            " r.input_tokens AS inputTokens, r.output_tokens AS outputTokens, r.cache_hit_tokens AS cacheHitTokens,"
            " r.cost, r.created_at AS createdAt, r.finished_at AS finishedAt,"
            " CAST(TIMESTAMPDIFF(MICROSECOND, r.created_at, r.finished_at) DIV 1000 AS SIGNED) AS durationMs"
            + keys
            + models
            + condition
            + " ORDER BY r.created_at DESC, r.request_id DESC LIMIT %s OFFSET %s",
            [*args, limit, offset],
        )
        return {"total": total, "items": cur.fetchall()}


def request_summary(conn, customer_id: int, member_user_id: int | None) -> list[dict]:
    """Kullanım özeti: dönem ('YYYY-MM', Europe/Istanbul), anahtar ve model başına toplamlar.

    Genel bakış, proje kartları, anahtar kullanımı ve açık dönem bu satırlardan toplanır; arayüz istek satırlarını
    indirmez. requests her durumu sayar; token toplamları bütün istekleri, cost yalnızca başarılı istekleri kapsar.
    lastAt satırdaki son isteğin zamanıdır (anahtarın son kullanımı).
    """
    where, args = _request_scope(customer_id, member_user_id)
    with conn.cursor() as cur:
        # İç sorgu fiyat dönemine göre toplar; model adı küçük sonuç üzerinde birleştirilir.
        cur.execute(
            """
            SELECT s.period, s.keyId, s.projectId, m.model_id AS modelId, m.name AS modelName,
                   pr.name AS providerName,
                   CAST(SUM(s.requests) AS UNSIGNED)   AS requests,
                   CAST(SUM(s.success) AS UNSIGNED)    AS success,
                   CAST(SUM(s.errors) AS UNSIGNED)     AS errors,
                   CAST(SUM(s.cancelled) AS UNSIGNED)  AS cancelled,
                   CAST(SUM(s.inputTokens) AS UNSIGNED)    AS inputTokens,
                   CAST(SUM(s.outputTokens) AS UNSIGNED)   AS outputTokens,
                   CAST(SUM(s.cacheHitTokens) AS UNSIGNED) AS cacheHitTokens,
                   SUM(s.cost) AS cost, MAX(s.lastAt) AS lastAt
            FROM (
              SELECT DATE_FORMAT(CONVERT_TZ(r.created_at, '+00:00', '+03:00'), '%%Y-%%m') AS period,
                     k.key_id AS keyId, p.project_id AS projectId, r.price_id,
                     COUNT(*) AS requests, SUM(r.status = 'success') AS success,
                     SUM(r.status = 'error') AS errors, SUM(r.status = 'cancelled') AS cancelled,
                     SUM(r.input_tokens) AS inputTokens, SUM(r.output_tokens) AS outputTokens,
                     SUM(r.cache_hit_tokens) AS cacheHitTokens,
                     SUM(CASE WHEN r.status = 'success' THEN r.cost ELSE 0 END) AS cost,
                     MAX(r.created_at) AS lastAt
              FROM inference_request r
              JOIN api_key k ON k.key_id = r.key_id
              JOIN project p ON p.project_id = k.project_id
              WHERE """
            + " AND ".join(where)
            + """
              GROUP BY period, k.key_id, p.project_id, r.price_id
            ) AS s
            JOIN model_price mp ON mp.price_id = s.price_id
            JOIN ai_model m     ON m.model_id = mp.model_id
            JOIN provider pr    ON pr.provider_id = m.provider_id
            GROUP BY s.period, s.keyId, s.projectId, m.model_id, m.name, pr.name
            ORDER BY s.period, s.keyId, m.model_id
            """,
            args,
        )
        return cur.fetchall()


def request_daily(conn, customer_id: int, member_user_id: int | None, period: str, project_id: int | None) -> list[dict]:
    """'YYYY-MM' döneminde (Europe/Istanbul) gün başına istek sayısı; isteği olmayan gün satır vermez."""
    where, args = _request_scope(customer_id, member_user_id)
    if project_id is not None:
        where.append("p.project_id = %s")
        args.append(project_id)
    with conn.cursor() as cur:
        cur.execute(
            "SELECT DATE_FORMAT(CONVERT_TZ(r.created_at, '+00:00', '+03:00'), '%%Y-%%m-%%d') AS day,"
            " COUNT(*) AS requests"
            " FROM inference_request r JOIN api_key k ON k.key_id = r.key_id JOIN project p ON p.project_id = k.project_id"
            " WHERE " + " AND ".join(where) + " AND r.created_at >= fn_billing_period_start(%s)"
            " AND r.created_at < fn_billing_period_end(%s)"
            " GROUP BY day ORDER BY day",
            [*args, period, period],
        )
        return cur.fetchall()


def provider_stats(conn, provider_id: int, period: str) -> list[dict]:
    """Sağlayıcının bütün modelleri için 'YYYY-MM' (Europe/Istanbul) döneminin istatistikleri; model adına göre.

    requests her durumu sayar. successRate = success / (success + errors + cancelled), bitmiş istek yoksa None.
    Token toplamları ve gelir yalnızca başarılı isteklerden. Müşteri bilgisi dönmez.
    """
    # LEFT JOIN: isteği olmayan model de bir satır verir (COUNT(r.request_id) = 0). Dönem koşulu ON'dadır;
    # WHERE'de olsaydı isteksiz modeller elenirdi.
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT m.model_id AS modelId, m.name AS modelName, m.is_active AS isActive,
                   COUNT(r.request_id) AS requests,
                   CAST(COALESCE(SUM(r.status = 'success'), 0) AS UNSIGNED)   AS success,
                   CAST(COALESCE(SUM(r.status = 'error'), 0) AS UNSIGNED)     AS errors,
                   CAST(COALESCE(SUM(r.status = 'cancelled'), 0) AS UNSIGNED) AS cancelled,
                   CAST(COALESCE(SUM(r.status = 'running'), 0) AS UNSIGNED)   AS running,
                   ROUND(SUM(r.status = 'success')
                         / NULLIF(SUM(r.status IN ('success', 'error', 'cancelled')), 0), 4) AS successRate,
                   CAST(COALESCE(SUM(CASE WHEN r.status = 'success' THEN r.input_tokens END), 0) AS UNSIGNED)     AS inputTokens,
                   CAST(COALESCE(SUM(CASE WHEN r.status = 'success' THEN r.output_tokens END), 0) AS UNSIGNED)    AS outputTokens,
                   CAST(COALESCE(SUM(CASE WHEN r.status = 'success' THEN r.cache_hit_tokens END), 0) AS UNSIGNED) AS cacheHitTokens,
                   COALESCE(SUM(CASE WHEN r.status = 'success' THEN r.cost END), 0) AS revenue
            FROM ai_model m
            LEFT JOIN model_price mp      ON mp.model_id = m.model_id
            LEFT JOIN inference_request r ON r.price_id = mp.price_id
                                         AND r.created_at >= fn_billing_period_start(%s)
                                         AND r.created_at <  fn_billing_period_end(%s)
            WHERE m.provider_id = %s
            GROUP BY m.model_id, m.name, m.is_active
            ORDER BY m.name, m.model_id
            """,
            (period, period, provider_id),
        )
        return cur.fetchall()


def insert_price(
    conn, provider_id: int, model_id: int, input_price, output_price, cache_hit_price, valid_from
) -> int | None:
    """Sağlayıcının kendi modeli için yeni fiyat dönemi; yeni price_id ya da model bu sağlayıcının değilse None.

    Eski dönemler değişmez. Aynı (model_id, valid_from) 1062, negatif fiyat 3819 verir.
    """
    # Sahiplik INSERT ... SELECT'in WHERE'inde: model başka sağlayıcınınsa ya da yoksa hiç satır eklenmez.
    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO model_price (model_id, input_price, output_price, cache_hit_price, valid_from)
            SELECT m.model_id, %s, %s, %s, %s
            FROM ai_model m
            WHERE m.model_id = %s AND m.provider_id = %s
            """,
            (input_price, output_price, cache_hit_price, valid_from, model_id, provider_id),
        )
        return cur.lastrowid if cur.rowcount == 1 else None


def set_model_active(conn, provider_id: int, model_id: int, active: bool) -> bool:
    """Sağlayıcının modelini yayından kaldırır / yayına alır. Model bu sağlayıcının değilse False."""
    with conn.cursor() as cur:
        # rowcount yalnızca değişen satırları sayar (zaten istenen durumdaysa 0); sahiplik ayrı sorulur.
        cur.execute("SELECT 1 FROM ai_model WHERE model_id = %s AND provider_id = %s", (model_id, provider_id))
        if cur.fetchone() is None:
            return False
        cur.execute(
            "UPDATE ai_model SET is_active = %s WHERE model_id = %s AND provider_id = %s",
            (active, model_id, provider_id),
        )
        return True


def update_mcp_connection(
    conn, customer_id: int, mcp_id: int, name: str | None, server_url: str | None, is_enabled: bool | None
) -> bool:
    """MCP bağlantısının adını, URL'sini ya da durumunu değiştirir (None = değiştirme).

    Bağlantı bu müşterinin projesinde değilse False. Aynı projede aynı ad 1062 verir.
    """
    with conn.cursor() as cur:
        cur.execute(
            """SELECT 1 FROM mcp_connection c JOIN project p ON p.project_id = c.project_id
                       WHERE c.mcp_id = %s AND p.customer_id = %s""",
            (mcp_id, customer_id),
        )
        if cur.fetchone() is None:
            return False
        cur.execute(
            """
            UPDATE mcp_connection c
            JOIN project p ON p.project_id = c.project_id
            SET c.name       = COALESCE(%s, c.name),
                c.server_url = COALESCE(%s, c.server_url),
                c.is_enabled = COALESCE(%s, c.is_enabled)
            WHERE c.mcp_id = %s AND p.customer_id = %s
            """,
            (name, server_url, is_enabled, mcp_id, customer_id),
        )
        return True
