"""Yavuz'un elle yazılacak sorguları (docs/sprint-2-veritabani.md > "Elle yazılacak sorgular").

Ortak kurallar:
- conn: backend.db havuzundan gelen PyMySQL bağlantısı (autocommit açık, satırlar dict). `with conn.cursor() as cur:`
- Değerler her zaman parametre (%s); f-string ya da string birleştirme yok.
- Müşteri / organizasyon kimliği çağırandan gelir (oturumdan alınmıştır); WHERE koşulunda mutlaka bulunur.
- Tutarlar Decimal döner; routes.py bunları metne çevirir.
- Veritabanı hataları yutulmaz; ortak eşleyici (backend/errors.py) HTTP koduna çevirir.
- Test: `python -m pytest -m hand -k Y_H<n>` (UKUS_TEST_MYSQL=1 ile, tests/api/test_billing_hand.py).
"""
from datetime import datetime
from decimal import Decimal


def top_spenders(conn, organization_id: int, period: str, min_spent: Decimal) -> list[dict]:
    # [Y-H1] Kurumsal hesapta seçili dönemde min_spent USD'den fazla harcayan üyeler, büyükten küçüğe.
    # Çıktı: [{"userId", "fullName", "email", "requests", "spent"}]
    # api_key.owner_user_id (B11) Ural'ın U2 işiyle gelir.
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT ou.user_id AS userId, ou.full_name AS fullName, ou.email,
                   COUNT(*) AS requests, SUM(r.cost) AS spent
            FROM org_user ou
            JOIN api_key k           ON k.owner_user_id = ou.user_id
            JOIN inference_request r ON r.key_id = k.key_id
            WHERE ou.organization_id = %s
              AND r.status = 'success'
              AND r.created_at >= fn_billing_period_start(%s)
              AND r.created_at <  fn_billing_period_end(%s)
            GROUP BY ou.user_id, ou.full_name, ou.email
            HAVING SUM(r.cost) > %s
            ORDER BY spent DESC, ou.user_id
            """,
            (organization_id, period, period, min_spent),
        )
        return cur.fetchall()


def invoices(conn, customer_id: int) -> list[dict]:
    # [Y-H2] Kurumsal müşterinin kullanım faturaları (kind='usage'), en yeni dönem önce.
    # Çıktı: [{"id", "period", "subtotal", "discountRate", "discountAmount", "total", "paid", "remaining", "status", "issuedAt"}]
    # paid = sadece başarılı ödemeler; ödemesi olmayan fatura da listelenir (LEFT JOIN + koşullu toplam).
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT i.invoice_id AS id, i.period, i.subtotal,
                   i.discount_rate AS discountRate, i.discount_amount AS discountAmount, i.total,
                   COALESCE(SUM(CASE WHEN pay.status = 'success' THEN pay.amount END), 0) AS paid,
                   i.total - COALESCE(SUM(CASE WHEN pay.status = 'success' THEN pay.amount END), 0) AS remaining,
                   i.status, i.issued_at AS issuedAt
            FROM invoice i
            LEFT JOIN payment pay ON pay.invoice_id = i.invoice_id
            WHERE i.customer_id = %s
              AND i.kind = 'usage'
            GROUP BY i.invoice_id
            ORDER BY i.period DESC, i.invoice_id DESC
            """,
            (customer_id,),
        )
        return cur.fetchall()


def invoice_detail(conn, customer_id: int, invoice_id: int) -> list[dict] | None:
    # [Y-H3] Faturanın model başına dökümü, tutara göre büyükten küçüğe.
    # Çıktı: [{"modelId", "model", "requests", "inputTokens", "outputTokens", "cacheHitTokens", "amount"}];
    # fatura bu müşterinin değilse ya da yoksa None (route 404 döner).
    with conn.cursor() as cur:
        cur.execute("SELECT 1 FROM invoice WHERE invoice_id = %s AND customer_id = %s", (invoice_id, customer_id))
        if cur.fetchone() is None:
            return None
        # SUM(BIGINT) MySQL'de DECIMAL döner; token sayıları tamsayı olarak dönsün diye UNSIGNED'a çevrilir.
        cur.execute(
            """
            SELECT m.model_id AS modelId, m.name AS model,
                   COUNT(*) AS requests,
                   CAST(SUM(r.input_tokens) AS UNSIGNED)     AS inputTokens,
                   CAST(SUM(r.output_tokens) AS UNSIGNED)    AS outputTokens,
                   CAST(SUM(r.cache_hit_tokens) AS UNSIGNED) AS cacheHitTokens,
                   SUM(r.cost) AS amount
            FROM inference_request r
            JOIN model_price p ON p.price_id = r.price_id
            JOIN ai_model m    ON m.model_id = p.model_id
            WHERE r.invoice_id = %s
            GROUP BY m.model_id, m.name
            ORDER BY amount DESC, m.model_id
            """,
            (invoice_id,),
        )
        return cur.fetchall()


def balance_history(conn, customer_id: int) -> list[dict]:
    # [Y-H4] Bireysel bakiye hareketleri tek listede, en yeni önce:
    #   topup: başarılı her yükleme ödemesi (amount > 0, requests = 0)
    #   usage: faturasız başarılı isteklerin gün (UTC) başına toplamı (amount < 0, requests = istek sayısı)
    # Çıktı: [{"at", "kind", "amount", "requests"}]
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT pay.paid_at AS `at`, 'topup' AS kind, pay.amount AS amount, 0 AS requests
            FROM payment pay
            JOIN invoice i ON i.invoice_id = pay.invoice_id
            WHERE i.customer_id = %s
              AND i.kind = 'topup'
              AND pay.status = 'success'

            UNION ALL

            SELECT CAST(DATE(r.created_at) AS DATETIME(6)) AS `at`, 'usage' AS kind,
                   -SUM(r.cost) AS amount, COUNT(*) AS requests
            FROM inference_request r
            JOIN api_key k ON k.key_id = r.key_id
            JOIN project p ON p.project_id = k.project_id
            WHERE p.customer_id = %s
              AND r.status = 'success'
              AND r.invoice_id IS NULL
            GROUP BY CAST(DATE(r.created_at) AS DATETIME(6))

            ORDER BY `at` DESC, kind
            """,
            (customer_id, customer_id),
        )
        return cur.fetchall()


def project_spend(conn, customer_id: int, period: str) -> list[dict]:
    # [Y-H5] Kurumsal müşteride proje başına dönem harcaması ve toplam içindeki yüzdesi (0–100, 2 ondalık).
    # Çıktı: [{"projectId", "project", "requests", "spent", "share"}], spent'e göre büyükten küçüğe;
    # o dönemde isteği olmayan projeler listelenmez (INNER JOIN).
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT p.project_id AS projectId, p.name AS project,
                   COUNT(*) AS requests, SUM(r.cost) AS spent,
                   COALESCE(ROUND(100 * SUM(r.cost) / NULLIF(SUM(SUM(r.cost)) OVER (), 0), 2), 0) AS share
            FROM project p
            JOIN api_key k           ON k.project_id = p.project_id
            JOIN inference_request r ON r.key_id = k.key_id
            WHERE p.customer_id = %s
              AND r.status = 'success'
              AND r.created_at >= fn_billing_period_start(%s)
              AND r.created_at <  fn_billing_period_end(%s)
            GROUP BY p.project_id, p.name
            ORDER BY spent DESC, p.project_id
            """,
            (customer_id, period, period),
        )
        return cur.fetchall()


def create_discount(conn, name: str, rate: Decimal, valid_from: datetime, valid_to: datetime | None) -> int:
    # [Y-H6] İndirim kataloğuna yeni indirim; yeni discount_id döner.
    # CHECK ihlali 3819 -> 400, ad tekrarı 1062 -> 409: yakalanmaz, ortak eşleyici çevirir.
    with conn.cursor() as cur:
        cur.execute(
            "INSERT INTO discount (name, rate, valid_from, valid_to) VALUES (%s, %s, %s, %s)",
            (name, rate, valid_from, valid_to),
        )
        return cur.lastrowid


def update_discount(conn, discount_id: int, name: str | None, valid_to: datetime | None) -> bool:
    # [Y-H7] İndirimi yeniden adlandırmak ya da erken bitirmek (yalnızca verilen alanlar değişir).
    # İndirim varsa True, yoksa False (route 404 döner). trg_discount_guard kuralları uygular (45312 -> 409).
    with conn.cursor() as cur:
        # rowcount, değer aynıysa da 0 olur; "var mı?" sorusu ayrı sorulur.
        cur.execute("SELECT 1 FROM discount WHERE discount_id = %s", (discount_id,))
        if cur.fetchone() is None:
            return False
        # Sadece sabit SQL parçaları birleştirilir; değerler parametre listesinde.
        sets, values = [], []
        if name is not None:
            sets.append("name = %s")
            values.append(name)
        if valid_to is not None:
            sets.append("valid_to = %s")
            values.append(valid_to)
        if sets:
            cur.execute("UPDATE discount SET " + ", ".join(sets) + " WHERE discount_id = %s", (*values, discount_id))
        return True
