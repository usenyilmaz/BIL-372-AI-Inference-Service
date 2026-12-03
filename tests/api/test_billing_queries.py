"""Faturalama sorgularının (backend/billing/queries.py) API üzerinden beklenen sonuçları. MySQL ister (UKUS_TEST_MYSQL=1).

Her test kendi verisini 2025 dönemlerine yazar; seed ve diğer testlerle karışmaz.
"""

import uuid
from decimal import Decimal


def ref():
    return "h_" + uuid.uuid4().hex


def add_request(sql, key_id, at, cost, price_id=2, input_tokens=1000, output_tokens=100, cache=0, status="success"):
    sql(
        """INSERT INTO inference_request (idempotency_key, key_id, price_id, status, input_tokens, output_tokens,
             cache_hit_tokens, cost, max_instances_at_request, served_by, local_model, created_at, last_heartbeat_at,
             finished_at)
           VALUES (%s, %s, %s, %s, %s, %s, %s, %s, 4, 'local', 'qwen3-0.6b', %s, %s, %s)""",
        (
            ref(),
            key_id,
            price_id,
            status,
            input_tokens,
            output_tokens,
            cache,
            cost if status == "success" else 0,
            at,
            at,
            at,
        ),
    )


def individual_key(sql):
    rows = sql("SELECT key_id FROM api_key WHERE project_id = 3 AND label = 'report-test'")
    if rows:
        return rows[0]["key_id"]
    sql(
        "INSERT INTO api_key (project_id, label, key_hash, key_hint) VALUES (3, 'report-test', SHA2(%s, 256), 'ht01')",
        (ref(),),
    )
    return sql("SELECT LAST_INSERT_ID() AS id")[0]["id"]


def test_top_spenders(as_user, sql):
    for user in (1, 2):
        sql(
            "INSERT INTO api_key (project_id, label, key_hash, key_hint) VALUES (1, %s, SHA2(%s, 256), 'hs01')",
            (f"spender-{user}-{uuid.uuid4().hex[:6]}", ref()),
        )
        key = sql("SELECT LAST_INSERT_ID() AS id")[0]["id"]
        sql("INSERT INTO api_key_owner (key_id, owner_user_id) VALUES (%s, %s)", (key, user))
        for _ in range(user):  # üye 1: 1 istek, üye 2: 2 istek
            add_request(sql, key, "2025-01-10 10:00:00", Decimal("1.5"))
        add_request(sql, key, "2025-01-11 10:00:00", Decimal("9"), status="error")  # sayılmaz
    rows = as_user("organization", 1).get("/api/org/billing/top-spenders?period=2025-01&min=2").json()
    assert [(r["userId"], r["requests"], Decimal(r["spent"])) for r in rows] == [(2, 2, Decimal("3"))]
    assert {"userId", "fullName", "email", "requests", "spent"} <= set(rows[0])
    everyone = as_user("organization", 1).get("/api/org/billing/top-spenders?period=2025-01&min=0.5").json()
    assert [r["userId"] for r in everyone] == [2, 1]


def test_invoices(as_user, sql):
    add_request(sql, 1, "2025-02-10 10:00:00", Decimal("0.25"))
    sql("CALL sp_invoice_generate(1, '2025-02', @i, @o)")
    invoice = sql("SELECT @i AS id")[0]["id"]
    rows = as_user("organization", 1).get("/api/invoices").json()
    periods = [r["period"] for r in rows]
    assert periods == sorted(periods, reverse=True), "en yeni dönem önce"
    row = next(r for r in rows if int(r["id"]) == invoice)
    assert (row["status"], Decimal(row["paid"]), Decimal(row["remaining"])) == ("open", 0, Decimal(row["total"]))
    assert {"subtotal", "discountRate", "discountAmount", "total", "issuedAt"} <= set(row)
    sql("CALL sp_payment_record(%s, 0.05, 'saved', TRUE, %s, @a, @b, @c, @d)", (invoice, ref()))  # başarısız: sayılmaz
    sql("CALL sp_payment_record(%s, 0.10, 'saved', FALSE, %s, @a, @b, @c, @d)", (invoice, ref()))
    row = next(r for r in as_user("organization", 1).get("/api/invoices").json() if int(r["id"]) == invoice)
    assert (row["status"], Decimal(row["paid"])) == ("partial", Decimal("0.10"))
    assert Decimal(row["remaining"]) == Decimal(row["total"]) - Decimal("0.10")
    paid_seed = next(r for r in rows if r["period"] == "2026-08")
    assert paid_seed["status"] == "paid" and Decimal(paid_seed["remaining"]) == 0
    topups = sql("SELECT COUNT(*) AS n FROM invoice WHERE customer_id = 1 AND kind = 'topup'")[0]["n"]
    assert topups == 0 and len(rows) == sql("SELECT COUNT(*) AS n FROM invoice WHERE customer_id = 1")[0]["n"]


def test_invoice_detail(as_user, sql):
    add_request(
        sql, 1, "2025-03-05 10:00:00", Decimal("0.01"), price_id=2, input_tokens=1000, output_tokens=200, cache=100
    )
    add_request(sql, 2, "2025-03-06 10:00:00", Decimal("0.02"), price_id=2, input_tokens=500, output_tokens=100)
    sql("CALL sp_invoice_generate(1, '2025-03', @i, @o)")
    invoice = sql("SELECT @i AS id")[0]["id"]
    model = sql(
        "SELECT m.model_id, m.name FROM model_price p JOIN ai_model m ON m.model_id = p.model_id WHERE p.price_id = 2"
    )[0]
    detail = as_user("organization", 2).get(f"/api/invoices/{invoice}").json()
    assert len(detail["items"]) == 1
    item = detail["items"][0]
    assert (int(item["modelId"]), item["model"], item["requests"]) == (model["model_id"], model["name"], 2)
    assert (item["inputTokens"], item["outputTokens"], item["cacheHitTokens"]) == (1500, 300, 100)
    assert Decimal(item["amount"]) == Decimal("0.03")
    assert detail["payments"] == []
    assert as_user("organization", 1).get("/api/invoices/999999").status_code == 404
    reference = ref()
    as_user("individual", 2).post("/api/balance/topups", json={"amount": "1.00", "reference": reference})
    top_up = sql("SELECT invoice_id FROM payment WHERE reference = %s", (reference,))[0]["invoice_id"]
    assert as_user("organization", 1).get(f"/api/invoices/{top_up}").status_code == 404, "başka müşterinin faturası"


def test_balance_history(as_user, sql):
    client = as_user("individual", 2)
    key = individual_key(sql)
    add_request(sql, key, "2025-04-01 08:00:00", Decimal("0.4"))
    add_request(sql, key, "2025-04-01 20:00:00", Decimal("0.1"))
    add_request(sql, key, "2025-04-01 21:00:00", Decimal("5"), status="error")
    reference = ref()
    client.post("/api/balance/topups", json={"amount": "2.00", "reference": reference})
    client.post(
        "/api/balance/topups", json={"amount": "7.00", "method": "saved", "simulateFailure": True, "reference": ref()}
    )
    rows = client.get("/api/balance/history").json()
    times = [r["at"] for r in rows]
    assert times == sorted(times, reverse=True), "en yeni önce"
    usage = [r for r in rows if r["kind"] == "usage" and r["at"].startswith("2025-04-01")]
    assert [(Decimal(r["amount"]), r["requests"]) for r in usage] == [(Decimal("-0.5"), 2)]
    topups = [Decimal(r["amount"]) for r in rows if r["kind"] == "topup"]
    assert Decimal("2") in topups and Decimal("7") not in topups, "başarısız yükleme listelenmez"
    assert all(r["requests"] == 0 for r in rows if r["kind"] == "topup")
    assert sum(Decimal(r["amount"]) for r in rows) == Decimal(client.get("/api/balance").json()["available"]), (
        "çalışan istek yokken"
    )


def test_project_spend(as_user, sql):
    add_request(sql, 1, "2025-05-03 10:00:00", Decimal("0.3"))
    add_request(sql, 2, "2025-05-04 10:00:00", Decimal("0.1"))
    add_request(sql, 2, "2025-05-04 11:00:00", Decimal("1"), status="cancelled")
    rows = as_user("organization", 2).get("/api/org/billing/projects?period=2025-05").json()
    assert [(int(r["projectId"]), r["requests"], Decimal(r["spent"]), Decimal(r["share"])) for r in rows] == [
        (1, 1, Decimal("0.3"), Decimal("75.00")),
        (2, 1, Decimal("0.1"), Decimal("25.00")),
    ]
    assert rows[0]["project"] == "inference-service"
    assert as_user("organization", 1).get("/api/org/billing/projects?period=2025-06").json() == []


def test_create_discount(as_user, sql):
    admin = as_user("admin", 0)
    name = "El yazisi " + uuid.uuid4().hex[:6]  # ASCII: utf8mb4_0900_ai_ci 'ı' ile 'I'yı ayrı harf sayar
    created = admin.post(
        "/api/admin/discounts", json={"name": name, "rate": "12.50", "validFrom": "2026-12-01T00:00:00+03:00"}
    )
    assert created.status_code == 201
    row = sql(
        "SELECT name, rate, valid_from, valid_to FROM discount WHERE discount_id = %s", (int(created.json()["id"]),)
    )[0]
    assert (row["name"], row["rate"], str(row["valid_from"]), row["valid_to"]) == (
        name,
        Decimal("12.50"),
        "2026-11-30 21:00:00",
        None,
    )
    duplicate = admin.post(
        "/api/admin/discounts", json={"name": name.upper(), "rate": "5", "validFrom": "2026-12-01T00:00:00Z"}
    )
    assert duplicate.status_code == 409 and duplicate.json()["code"] == 1062
    reversed_dates = admin.post(
        "/api/admin/discounts",
        json={
            "name": name + " ters",
            "rate": "5",
            "validFrom": "2026-12-01T00:00:00Z",
            "validTo": "2026-11-01T00:00:00Z",
        },
    )
    assert reversed_dates.status_code == 400 and reversed_dates.json()["code"] == 3819
    assert (
        as_user("organization", 1)
        .post("/api/admin/discounts", json={"name": name + "x", "rate": "5", "validFrom": "2026-12-01T00:00:00Z"})
        .status_code
        == 403
    )


def test_update_discount(as_user, sql):
    admin = as_user("admin", 0)
    name = "Güncellenecek " + uuid.uuid4().hex[:6]
    sql("INSERT INTO discount (name, rate, valid_from, valid_to) VALUES (%s, 5, '2026-01-01', '2099-01-01')", (name,))
    discount = sql("SELECT LAST_INSERT_ID() AS id")[0]["id"]
    assert admin.patch(f"/api/admin/discounts/{discount}", json={"name": name + " yeni"}).status_code == 204
    assert admin.patch(f"/api/admin/discounts/{discount}", json={"validTo": "2098-01-01T00:00:00Z"}).status_code == 204
    row = sql("SELECT name, rate, valid_to FROM discount WHERE discount_id = %s", (discount,))[0]
    assert (row["name"], row["rate"], str(row["valid_to"])) == (name + " yeni", Decimal("5.00"), "2098-01-01 00:00:00")
    later = admin.patch(f"/api/admin/discounts/{discount}", json={"validTo": "2099-06-01T00:00:00Z"})
    assert later.status_code == 409 and later.json()["code"] == 45312, "bitiş ileri alınamaz"
    assert admin.patch("/api/admin/discounts/999999", json={"name": "Yok"}).status_code == 404
    assert admin.patch(f"/api/admin/discounts/{discount}", json={}).status_code == 422
