"""Katalog sorgularının (backend/catalog/queries.py) testleri: katalog, anahtarlar, istek kayıtları, sağlayıcı paneli, MCP.

MySQL ister (UKUS_TEST_MYSQL=1). Seed: Anthropic (Claude Sonnet, Claude Haiku) ve OpenAI (GPT-4o); şema diğer
testlerle paylaşılır, bu yüzden testler kendi eklediği satırları benzersiz adlarla ayırır.
"""

import json
import uuid
from decimal import Decimal

import httpx
import pytest

from backend.catalog import keys


def test_catalog_lists_active_models_with_current_and_next_price(as_user, sql):
    tag = uuid.uuid4().hex[:6]
    # Yayında, şu an geçerli fiyatı ve planlanmış bir sonraki fiyatı olan bir model.
    sql("INSERT INTO ai_model (provider_id, name) VALUES (2, %s)", (f"Catalog Future {tag}",))
    future = sql("SELECT model_id FROM ai_model WHERE name = %s", (f"Catalog Future {tag}",))[0]["model_id"]
    sql(
        """INSERT INTO model_price (model_id, input_price, output_price, cache_hit_price, valid_from) VALUES
           (%s, 1, 2, 0.1, '2020-01-01'), (%s, 0.5, 1, 0.05, '2020-06-01'), (%s, 3, 4, 0.3, '2099-01-01'),
           (%s, 9, 9, 0.9, '2099-06-01')""",
        (future, future, future, future),
    )
    # Yayından kaldırılmış bir model ve henüz fiyatı başlamamış bir model listede olmamalı.
    sql("INSERT INTO ai_model (provider_id, name, is_active) VALUES (2, %s, FALSE)", (f"Catalog Off {tag}",))
    off = sql("SELECT model_id FROM ai_model WHERE name = %s", (f"Catalog Off {tag}",))[0]["model_id"]
    sql(
        "INSERT INTO model_price (model_id, input_price, output_price, cache_hit_price, valid_from) VALUES (%s, 1, 1, 1, '2020-01-01')",
        (off,),
    )
    sql("INSERT INTO ai_model (provider_id, name) VALUES (2, %s)", (f"Catalog Later {tag}",))
    later = sql("SELECT model_id FROM ai_model WHERE name = %s", (f"Catalog Later {tag}",))[0]["model_id"]
    sql(
        "INSERT INTO model_price (model_id, input_price, output_price, cache_hit_price, valid_from) VALUES (%s, 1, 1, 1, '2099-01-01')",
        (later,),
    )

    response = as_user("individual", 2).get("/api/models")
    assert response.status_code == 200, response.text
    rows = response.json()
    by_id = {r["id"]: r for r in rows}
    assert off not in by_id and later not in by_id

    sonnet = by_id[1]
    assert (sonnet["name"], sonnet["providerId"], sonnet["providerName"]) == ("Claude Sonnet", 1, "Anthropic")
    assert [Decimal(sonnet[k]) for k in ("inputPrice", "outputPrice", "cacheHitPrice")] == [
        Decimal(3),
        Decimal(15),
        Decimal("0.3"),
    ]
    assert sonnet["priceValidFrom"].startswith("2026-09-30T21:00:00")
    assert sonnet["nextInputPrice"] is None and sonnet["nextValidFrom"] is None

    f = by_id[future]
    assert [Decimal(f[k]) for k in ("inputPrice", "outputPrice", "cacheHitPrice")] == [
        Decimal("0.5"),
        Decimal(1),
        Decimal("0.05"),
    ]
    assert f["priceValidFrom"].startswith("2020-06-01")
    assert [Decimal(f[k]) for k in ("nextInputPrice", "nextOutputPrice", "nextCacheHitPrice")] == [
        Decimal(3),
        Decimal(4),
        Decimal("0.3"),
    ]
    assert f["nextValidFrom"].startswith("2099-01-01")  # en yakın planlanmış dönem

    order = [(r["providerName"], r["name"]) for r in rows]
    assert order == sorted(order)
    assert [n for p, n in order if p == "Anthropic"][:2] == ["Claude Haiku", "Claude Sonnet"]


def test_insert_api_key_stores_only_the_digest(as_user, sql):
    from backend.catalog import queries
    from backend.db import Pool

    plain, key_hash, hint = keys.generate()
    with Pool(1).connection() as conn:
        key_id = queries.insert_api_key(conn, 1, 2, "key", key_hash, hint)
        assert isinstance(key_id, int)
        row = sql(
            "SELECT project_id, owner_user_id, label, key_hash, key_hint, revoked_at FROM api_key LEFT JOIN api_key_owner USING (key_id) WHERE key_id = %s",
            (key_id,),
        )[0]
        assert row == {
            "project_id": 1,
            "owner_user_id": 2,
            "label": "key",
            "key_hash": key_hash,
            "key_hint": hint,
            "revoked_at": None,
        }
        assert sql("SELECT COUNT(*) AS n FROM api_key WHERE key_hash = %s", (plain,))[0]["n"] == 0
        individual = queries.insert_api_key(conn, 3, None, "key-personal", keys.digest(plain + "x"), "abcd")
        assert (
            sql(
                "SELECT owner_user_id FROM api_key LEFT JOIN api_key_owner USING (key_id) WHERE key_id = %s",
                (individual,),
            )[0]["owner_user_id"]
            is None
        )

        import pymysql

        with pytest.raises(pymysql.MySQLError) as same:
            queries.insert_api_key(conn, 1, 2, "key-again", key_hash, hint)
        assert same.value.args[0] == 1062
        with pytest.raises(pymysql.MySQLError) as foreign:
            queries.insert_api_key(conn, 3, 2, "key-wrong-org", keys.digest(plain + "y"), "wxyz")
        assert foreign.value.args[0] % 65536 == 45114
        assert not sql("SELECT key_id FROM api_key WHERE label = 'key-wrong-org'")


def test_workspace_creates_the_members_own_key_on_first_use(as_user, sql, monkeypatch):
    from backend.inference import llm

    body = (
        "".join(
            f"data: {json.dumps(c)}\n\n"
            for c in (
                {"choices": [{"delta": {"content": "Selam"}}]},
                {"choices": [], "usage": {"prompt_tokens": 3, "completion_tokens": 1}},
            )
        )
        + "data: [DONE]\n\n"
    )
    monkeypatch.setattr(llm, "transport", httpx.MockTransport(lambda r: httpx.Response(200, content=body.encode())))
    sql(
        "UPDATE api_key JOIN api_key_owner USING (key_id) SET revoked_at = UTC_TIMESTAMP(6) WHERE owner_user_id = 1 AND revoked_at IS NULL"
    )
    client = as_user("organization", 1)  # yönetici, kendi etkin anahtarı yok
    first = client.post(
        "/api/inference", json={"modelId": 1, "projectId": 2, "messages": [{"role": "user", "content": "selam"}]}
    )
    assert first.status_code == 200, first.text
    owned = sql(
        "SELECT key_id, project_id, label FROM api_key JOIN api_key_owner USING (key_id) WHERE owner_user_id = 1 AND revoked_at IS NULL"
    )
    assert len(owned) == 1 and owned[0]["project_id"] == 2
    again = client.post(
        "/api/inference", json={"modelId": 1, "projectId": 2, "messages": [{"role": "user", "content": "yine"}]}
    )
    assert again.status_code == 200
    assert (
        len(
            sql(
                "SELECT key_id FROM api_key JOIN api_key_owner USING (key_id) WHERE owner_user_id = 1 AND revoked_at IS NULL"
            )
        )
        == 1
    )  # ikinci anahtar yok


# ---- İstek kayıtları -------------------------------------------------------------------------------------------------


def fresh_individual(db_client, sql):
    """A new individual customer with two projects and a key in each; signed in on db_client."""
    from starlette.responses import Response

    from backend.identity import auth

    email = f"log-{uuid.uuid4().hex[:10]}@example.test"
    assert (
        db_client.post(
            "/api/auth/signup",
            json={"kind": "individual", "fullName": "Log test", "email": email, "password": "log-test-password"},
        ).status_code
        == 201
    )
    cid = sql(
        "SELECT i.customer_id FROM individual_user i JOIN account a ON a.account_id = i.account_id WHERE a.email = %s",
        (email,),
    )[0]["customer_id"]
    first = sql("SELECT project_id FROM project WHERE customer_id = %s", (cid,))[0]["project_id"]
    sql("INSERT INTO project (customer_id, name) VALUES (%s, 'second')", (cid,))
    second = sql("SELECT project_id FROM project WHERE customer_id = %s AND name = 'second'", (cid,))[0]["project_id"]
    sql(
        "INSERT INTO api_key (project_id, label, key_hash, key_hint) VALUES (%s, 'k-second', SHA2(%s, 256), 'ks02')",
        (second, email),
    )
    k1 = sql("SELECT key_id FROM api_key WHERE project_id = %s", (first,))[0]["key_id"]
    k2 = sql("SELECT key_id FROM api_key WHERE project_id = %s", (second,))[0]["key_id"]
    with auth.connect() as conn:
        row = auth.row_by_id(conn, "individual", cid)
    response = Response()
    auth.issue_cookie(response, "individual", row)
    db_client.cookies.clear()
    db_client.cookies.set(auth.COOKIE, response.headers["set-cookie"].split(";", 1)[0].split("=", 1)[1])
    return cid, (first, k1), (second, k2)


def add_request(sql, key, price, status, created, cost="0", tokens=(10, 5, 2), served="qwen3-0.6b", by="local"):
    finished = None if status == "running" else created.replace(" 10:00:00", " 10:00:01.250000")
    sql(
        """INSERT INTO inference_request (idempotency_key, key_id, price_id, status, input_tokens, output_tokens,
           cache_hit_tokens, cost, max_instances_at_request, served_by, local_model, created_at, last_heartbeat_at,
           finished_at, error_code) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, 4, %s, %s, %s, %s, %s, %s)""",
        (
            uuid.uuid4().hex,
            key,
            price,
            status,
            *tokens,
            cost,
            by,
            None if by == "provider" else served,
            created,
            created,
            finished,
            "llm_timeout" if status == "error" else None,
        ),
    )
    return sql("SELECT MAX(request_id) AS id FROM inference_request")[0]["id"]


def test_request_log_filters_pages_and_counts(db_client, sql):
    _cid, (p1, k1), (p2, k2) = fresh_individual(db_client, sql)
    ids = [
        add_request(sql, k1, 2, "success", f"2026-10-{d:02d} 10:00:00", cost="0.5") for d in range(1, 23)
    ]  # 22 başarılı
    err = add_request(sql, k2, 4, "error", "2026-10-25 10:00:00")
    run = add_request(sql, k2, 4, "running", "2026-11-02 10:00:00")

    def get(q=""):
        response = db_client.get("/api/requests" + q)
        assert response.status_code == 200, response.text
        return response

    first = get().json()
    assert first["total"] == 24 and first["pageSize"] == 20 and len(first["items"]) == 20
    assert [r["id"] for r in first["items"]][:3] == [run, err, ids[-1]]  # en yeni önce
    second = get("?page=2").json()
    assert [r["id"] for r in second["items"]] == [ids[3], ids[2], ids[1], ids[0]] and second["total"] == 24

    r = next(x for x in first["items"] if x["id"] == ids[-1])
    assert (r["projectId"], r["keyId"], r["modelId"], r["modelName"], r["providerName"]) == (
        p1,
        k1,
        1,
        "Claude Sonnet",
        "Anthropic",
    )
    assert (r["servedModel"], r["status"], r["inputTokens"], r["outputTokens"], r["cacheHitTokens"]) == (
        "qwen3-0.6b",
        "success",
        10,
        5,
        2,
    )
    assert r["cost"] == "0.50000000" and r["durationMs"] == 1250 and r["finishedAt"].startswith("2026-10-22T10:00:01")
    running = first["items"][0]
    assert running["durationMs"] is None and running["finishedAt"] is None and running["cost"] == "0.00000000"
    assert first["items"][1]["errorCode"] == "llm_timeout"

    assert [x["id"] for x in get(f"?projectId={p2}").json()["items"]] == [run, err]
    assert get("?modelId=3").json()["total"] == 2
    assert [x["id"] for x in get("?status=error").json()["items"]] == [err]
    assert get(f"?projectId={p1}&status=error").json() == {"items": [], "total": 0, "page": 1, "pageSize": 20}
    assert get("?from=2026-10-20&to=2026-10-22").json()["total"] == 3  # bitiş günü dahil
    assert get("?from=2026-10-25").json()["total"] == 2
    assert get("?to=2026-10-01").json()["total"] == 1


def test_request_log_never_shows_other_customers_or_other_teams(db_client, as_user, sql):
    _cid, (p1, k1), _ = fresh_individual(db_client, sql)
    mine = add_request(sql, k1, 2, "success", "2026-10-05 10:00:00", cost="0.1")
    admin = as_user("organization", 1)
    probe = admin.get("/api/requests")
    assert probe.status_code == 200, probe.text
    assert mine not in {r["id"] for r in admin.get("/api/requests?from=2026-10-05&to=2026-10-05").json()["items"]}

    # Kurumsal: takımı olmayan projenin isteği yönetici görür, geliştirici görmez.
    sql("INSERT INTO project (customer_id, name) VALUES (1, %s)", ("log-secret-" + uuid.uuid4().hex[:6],))
    secret = sql("SELECT MAX(project_id) AS id FROM project WHERE customer_id = 1")[0]["id"]
    sql(
        "INSERT INTO api_key (project_id, label, key_hash, key_hint) VALUES (%s, 'k-secret', SHA2(%s, 256), 'kscr')",
        (secret, uuid.uuid4().hex),
    )
    hidden = add_request(
        sql,
        sql("SELECT key_id FROM api_key WHERE project_id = %s", (secret,))[0]["key_id"],
        2,
        "success",
        "2026-10-06 10:00:00",
        cost="0.1",
    )
    visible = add_request(sql, 1, 2, "success", "2026-10-06 10:00:00", cost="0.1")  # anahtar 1 → proje 1 (Platform)
    seen_by_admin = {r["id"] for r in admin.get("/api/requests?from=2026-10-06&to=2026-10-06").json()["items"]}
    assert {hidden, visible} <= seen_by_admin
    developer = as_user("organization", 2)
    seen = developer.get("/api/requests?from=2026-10-06&to=2026-10-06").json()
    assert visible in {r["id"] for r in seen["items"]} and hidden not in {r["id"] for r in seen["items"]}


def test_request_summary_daily_month_and_search(db_client, sql):
    """#66: arayüz satırları indirmez; özet, günlük sayı, dönem ve arama sunucuda hesaplanır (Europe/Istanbul)."""
    _cid, (p1, k1), (p2, k2) = fresh_individual(db_client, sql)
    october = add_request(sql, k1, 2, "success", "2026-10-15 10:00:00", cost="0.25")
    add_request(sql, k1, 2, "success", "2026-10-31 22:00:00", cost="0.5")  # İstanbul'da 1 Kasım 01.00
    add_request(sql, k2, 4, "error", "2026-11-02 10:00:00")
    add_request(sql, k2, 4, "cancelled", "2026-11-02 10:00:00")

    def get(path):
        response = db_client.get(path)
        assert response.status_code == 200, response.text
        return response.json()

    rows = {(r["period"], r["keyId"], r["modelId"]): r for r in get("/api/requests/summary")}
    assert set(rows) == {("2026-10", k1, 1), ("2026-11", k1, 1), ("2026-11", k2, 3)}
    assert (rows[("2026-10", k1, 1)]["requests"], rows[("2026-10", k1, 1)]["cost"]) == (1, "0.25000000")
    assert rows[("2026-11", k1, 1)]["cost"] == "0.50000000" and rows[("2026-11", k1, 1)]["projectId"] == p1
    failed = rows[("2026-11", k2, 3)]
    assert (failed["requests"], failed["success"], failed["errors"], failed["cancelled"]) == (2, 0, 1, 1)
    assert (failed["cost"], failed["inputTokens"], failed["projectId"]) == ("0.00000000", 20, p2)
    assert failed["lastAt"].startswith("2026-11-02T10:00:00")

    assert get("/api/requests/daily?month=2026-11") == [
        {"day": "2026-11-01", "requests": 1},
        {"day": "2026-11-02", "requests": 2},
    ]
    assert get(f"/api/requests/daily?month=2026-11&projectId={p2}") == [{"day": "2026-11-02", "requests": 2}]
    assert db_client.get("/api/requests/daily?month=2026-13").status_code == 422
    assert db_client.get("/api/requests/daily").status_code == 422

    assert get("/api/requests?month=2026-11")["total"] == 3
    assert [r["id"] for r in get("/api/requests?month=2026-10")["items"]] == [october]
    assert get("/api/requests?q=second")["total"] == 2  # proje adı
    assert [r["id"] for r in get(f"/api/requests?q={october}")["items"]] == [october]  # istek numarası
    assert get("/api/requests?q=%25")["total"] == 0  # % joker değil, düz karakter
    assert get("/api/requests?q=Sonnet&month=2026-11")["total"] == 1  # model adı ve dönem birlikte
    assert db_client.get("/api/requests?month=2026-1").status_code == 422


# ---- POST /api/keys -----------------------------------------------------------------------------------------------


def test_new_key_is_shown_once_and_stored_as_digest(as_user, sql):
    client = as_user("organization", 2)  # geliştirici: proje 1 erişimi var
    created = client.post("/api/keys", json={"projectId": 1, "label": "  key-api  "})
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["key"].startswith("uk_") and body["hint"] == body["key"][-4:] and body["label"] == "key-api"
    row = sql(
        "SELECT key_hash, owner_user_id, project_id FROM api_key LEFT JOIN api_key_owner USING (key_id) WHERE key_id = %s",
        (body["id"],),
    )[0]
    assert row == {"key_hash": keys.digest(body["key"]), "owner_user_id": 2, "project_id": 1}
    listed = next(k for k in client.get("/api/keys").json() if k["id"] == body["id"])
    assert "key" not in listed and listed["hint"] == body["hint"] and listed["ownerUserId"] == 2

    personal = as_user("individual", 2).post("/api/keys", json={"projectId": 3, "label": "key-personal"})
    assert personal.status_code == 201
    assert (
        sql(
            "SELECT owner_user_id FROM api_key LEFT JOIN api_key_owner USING (key_id) WHERE key_id = %s",
            (personal.json()["id"],),
        )[0]["owner_user_id"]
        is None
    )


# ---- Sağlayıcı paneli ------------------------------------------------------------------------------------------------


def provider_client(db_client, sql, provider_id):
    from test_provider import as_provider  # pytest bu klasörü sys.path'e ekler (__init__.py yok)

    return as_provider(db_client, sql, provider_id)


def new_provider_model(client, tag):
    created = client.post(
        "/api/provider/models",
        json={
            "name": f"Provider {tag} {uuid.uuid4().hex[:6]}",
            "inputPrice": "2",
            "outputPrice": "8",
            "cacheHitPrice": "0.2",
        },
    )
    assert created.status_code == 201, created.text
    return created.json()["id"], created.json()["priceId"]


def test_new_price_period_for_own_model_only(db_client, sql):
    client = provider_client(db_client, sql, 2)
    model_id, first_price = new_provider_model(client, "Price")
    body = {"inputPrice": "1.25", "outputPrice": "5", "cacheHitPrice": "0.125", "validFrom": "2099-03-01T09:00:00"}
    created = client.post(f"/api/provider/models/{model_id}/prices", json=body)
    assert created.status_code == 201, created.text
    price_id = created.json()["id"]
    row = sql(
        "SELECT model_id, input_price, output_price, cache_hit_price, valid_from FROM model_price WHERE price_id = %s",
        (price_id,),
    )[0]
    assert (row["model_id"], row["input_price"], row["output_price"], row["cache_hit_price"]) == (
        model_id,
        Decimal("1.25"),
        Decimal("5"),
        Decimal("0.125"),
    )
    assert row["valid_from"].isoformat().startswith("2099-03-01T09:00:00")
    assert [p["id"] for p in client.get(f"/api/provider/models/{model_id}/prices").json()] == [first_price, price_id]

    again = client.post(f"/api/provider/models/{model_id}/prices", json=body)
    assert again.status_code == 409  # aynı başlangıç anı (1062)
    foreign = client.post("/api/provider/models/1/prices", json=body)  # Anthropic'in modeli
    assert foreign.status_code == 404
    assert (
        sql("SELECT COUNT(*) AS n FROM model_price WHERE model_id = 1 AND valid_from = '2099-03-01 09:00:00'")[0]["n"]
        == 0
    )
    assert client.post("/api/provider/models/999999/prices", json=body).status_code == 404


def test_take_model_off_sale_and_back(db_client, sql):
    client = provider_client(db_client, sql, 2)
    model_id, _ = new_provider_model(client, "Active")
    off = client.patch(f"/api/provider/models/{model_id}", json={"isActive": False})
    assert off.status_code == 200, off.text
    assert off.json()["isActive"] is False
    assert sql("SELECT is_active FROM ai_model WHERE model_id = %s", (model_id,))[0]["is_active"] == 0
    assert (
        client.patch(f"/api/provider/models/{model_id}", json={"isActive": False}).status_code == 200
    )  # zaten kapalı: 404 değil
    assert client.patch(f"/api/provider/models/{model_id}", json={"isActive": True}).json()["isActive"] is True
    assert client.patch("/api/provider/models/1", json={"isActive": False}).status_code == 404  # başka sağlayıcının
    assert sql("SELECT is_active FROM ai_model WHERE model_id = 1")[0]["is_active"] == 1
    assert client.patch("/api/provider/models/999999", json={"isActive": False}).status_code == 404


def test_stats_per_model_for_the_period_without_customer_data(db_client, sql):
    client = provider_client(db_client, sql, 2)
    model_id, price_id = new_provider_model(client, "Stats")
    idle_id, _ = new_provider_model(client, "Stats idle")
    rows = [  # (durum, oluşturma UTC, giriş, çıkış, cache, maliyet)
        ("success", "2026-03-10 10:00:00", 100, 50, 20, "0.40"),
        ("success", "2026-03-31 20:59:59", 10, 5, 0, "0.10"),  # İstanbul 23:59:59 → Mart
        ("success", "2026-03-31 21:00:00", 999, 999, 0, "9.00"),  # İstanbul 1 Nisan 00:00 → Nisan
        ("error", "2026-03-12 10:00:00", 0, 0, 0, "0"),
        ("cancelled", "2026-03-13 10:00:00", 0, 0, 0, "0"),
        ("running", "2026-03-14 10:00:00", 0, 0, 0, "0"),
    ]
    for status, created, i, o, c, cost in rows:
        sql(
            """INSERT INTO inference_request (idempotency_key, key_id, price_id, status, input_tokens, output_tokens,
               cache_hit_tokens, cost, max_instances_at_request, served_by, local_model, created_at, last_heartbeat_at,
               finished_at)
               VALUES (%s, 1, %s, %s, %s, %s, %s, %s, 6, 'local', 'qwen3-0.6b', %s, UTC_TIMESTAMP(6), %s)""",
            (
                uuid.uuid4().hex,
                price_id,
                status,
                i,
                o,
                c,
                cost,
                created,
                None if status == "running" else created,
            ),
        )
        # Heartbeat şimdi: zamanlanmış temizlik (ev_inference_reap_stale) çalışan satırı test sırasında kapatmasın.
    try:
        response = client.get("/api/provider/stats?period=2026-03")
        assert response.status_code == 200, response.text
        stats = {s["modelId"]: s for s in response.json()}
        s = stats[model_id]
        assert (s["requests"], s["success"], s["errors"], s["cancelled"], s["running"]) == (5, 2, 1, 1, 1)
        assert Decimal(s["successRate"]) == Decimal("0.5")
        assert (s["inputTokens"], s["outputTokens"], s["cacheHitTokens"]) == (110, 55, 20)
        assert Decimal(s["revenue"]) == Decimal("0.5")
        idle = stats[idle_id]
        assert (idle["requests"], idle["successRate"], Decimal(idle["revenue"])) == (0, None, Decimal("0"))
        assert all(m not in stats for m in (1, 2))  # Anthropic'in modelleri yok
        assert set(s) == {
            "modelId",
            "modelName",
            "isActive",
            "requests",
            "success",
            "errors",
            "cancelled",
            "running",
            "successRate",
            "inputTokens",
            "outputTokens",
            "cacheHitTokens",
            "revenue",
        }
        names = [x["modelName"] for x in response.json()]
        assert names == sorted(names)
        april = {x["modelId"]: x for x in client.get("/api/provider/stats?period=2026-04").json()}[model_id]
        assert (april["requests"], Decimal(april["revenue"])) == (1, Decimal("9"))
    finally:
        sql(
            "UPDATE inference_request SET status = 'cancelled', finished_at = created_at WHERE status = 'running' AND price_id = %s",
            (price_id,),
        )


# ---- MCP bağlantısını güncelleme -----------------------------------------------------------------------------------


def test_update_name_url_and_switch_only_for_own_connection(as_user, sql):
    client = as_user("individual", 2)
    created = client.post(
        "/api/mcp",
        json={"projectId": 3, "name": "MCP " + uuid.uuid4().hex[:6], "serverUrl": "https://a.example.com/mcp"},
    )
    assert created.status_code == 201, created.text
    mcp = created.json()["id"]

    off = client.patch(f"/api/mcp/{mcp}", json={"isEnabled": False})
    assert off.status_code == 200, off.text
    assert (
        off.json()["isEnabled"] is False and off.json()["serverUrl"] == "https://a.example.com/mcp"
    )  # diğer alanlar durur
    assert client.patch(f"/api/mcp/{mcp}", json={"isEnabled": False}).status_code == 200  # aynı değer: 404 değil

    new_name = "MCP yeni " + uuid.uuid4().hex[:6]
    changed = client.patch(
        f"/api/mcp/{mcp}", json={"name": new_name, "serverUrl": "https://b.example.com/mcp/v2"}
    ).json()
    assert (changed["name"], changed["serverUrl"], changed["isEnabled"]) == (
        new_name,
        "https://b.example.com/mcp/v2",
        False,
    )
    row = sql("SELECT name, server_url, is_enabled FROM mcp_connection WHERE mcp_id = %s", (mcp,))[0]
    assert (row["name"], row["server_url"], row["is_enabled"]) == (new_name, "https://b.example.com/mcp/v2", 0)

    other = client.post(
        "/api/mcp",
        json={"projectId": 3, "name": "MCP other " + uuid.uuid4().hex[:6], "serverUrl": "https://c.example.com"},
    ).json()
    clash = client.patch(f"/api/mcp/{other['id']}", json={"name": new_name})
    assert clash.status_code == 409  # aynı projede aynı ad (1062)

    from backend.catalog import queries
    from backend.db import Pool

    with Pool(1).connection() as conn:
        assert queries.update_mcp_connection(conn, 1, mcp, None, None, True) is False  # başka müşteri: dokunmaz
        assert queries.update_mcp_connection(conn, 2, 999999, "x", None, None) is False
    assert sql("SELECT is_enabled FROM mcp_connection WHERE mcp_id = %s", (mcp,))[0]["is_enabled"] == 0
