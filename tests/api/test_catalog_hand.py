"""Ural'ın elle yazacağı sorguların testleri (backend/catalog/hand.py). CI bunları çalıştırmaz (pytest -m "not hand").

    pytest -m hand -k U_H1      # yalnızca U-H1
    pytest -m hand -k U_H       # Ural'ın hepsi

MySQL ister (UKUS_TEST_MYSQL=1). Seed: Anthropic (Claude Sonnet, Claude Haiku) ve OpenAI (GPT-4o); şema diğer
testlerle paylaşılır, bu yüzden testler kendi eklediği satırları benzersiz adlarla ayırır.
"""
import json
import uuid
from decimal import Decimal

import httpx
import pytest

from backend.catalog import keys

pytestmark = pytest.mark.hand


def test_U_H1_catalog_lists_active_models_with_current_and_next_price(as_user, sql):
    tag = uuid.uuid4().hex[:6]
    # Yayında, şu an geçerli fiyatı ve planlanmış bir sonraki fiyatı olan bir model.
    sql("INSERT INTO ai_model (provider_id, name) VALUES (2, %s)", (f"U-H1 Future {tag}",))
    future = sql("SELECT model_id FROM ai_model WHERE name = %s", (f"U-H1 Future {tag}",))[0]["model_id"]
    sql("""INSERT INTO model_price (model_id, input_price, output_price, cache_hit_price, valid_from) VALUES
           (%s, 1, 2, 0.1, '2020-01-01'), (%s, 0.5, 1, 0.05, '2020-06-01'), (%s, 3, 4, 0.3, '2099-01-01'),
           (%s, 9, 9, 0.9, '2099-06-01')""", (future, future, future, future))
    # Yayından kaldırılmış bir model ve henüz fiyatı başlamamış bir model listede olmamalı.
    sql("INSERT INTO ai_model (provider_id, name, is_active) VALUES (2, %s, FALSE)", (f"U-H1 Off {tag}",))
    off = sql("SELECT model_id FROM ai_model WHERE name = %s", (f"U-H1 Off {tag}",))[0]["model_id"]
    sql("INSERT INTO model_price (model_id, input_price, output_price, cache_hit_price, valid_from) VALUES (%s, 1, 1, 1, '2020-01-01')", (off,))
    sql("INSERT INTO ai_model (provider_id, name) VALUES (2, %s)", (f"U-H1 Later {tag}",))
    later = sql("SELECT model_id FROM ai_model WHERE name = %s", (f"U-H1 Later {tag}",))[0]["model_id"]
    sql("INSERT INTO model_price (model_id, input_price, output_price, cache_hit_price, valid_from) VALUES (%s, 1, 1, 1, '2099-01-01')", (later,))

    response = as_user("individual", 2).get("/api/models")
    assert response.status_code == 200, response.text
    rows = response.json()
    by_id = {r["id"]: r for r in rows}
    assert off not in by_id and later not in by_id

    sonnet = by_id[1]
    assert (sonnet["name"], sonnet["providerId"], sonnet["providerName"]) == ("Claude Sonnet", 1, "Anthropic")
    assert [Decimal(sonnet[k]) for k in ("inputPrice", "outputPrice", "cacheHitPrice")] == [Decimal(3), Decimal(15), Decimal("0.3")]
    assert sonnet["priceValidFrom"].startswith("2026-09-30T21:00:00")
    assert sonnet["nextInputPrice"] is None and sonnet["nextValidFrom"] is None

    f = by_id[future]
    assert [Decimal(f[k]) for k in ("inputPrice", "outputPrice", "cacheHitPrice")] == [Decimal("0.5"), Decimal(1), Decimal("0.05")]
    assert f["priceValidFrom"].startswith("2020-06-01")
    assert [Decimal(f[k]) for k in ("nextInputPrice", "nextOutputPrice", "nextCacheHitPrice")] == [Decimal(3), Decimal(4), Decimal("0.3")]
    assert f["nextValidFrom"].startswith("2099-01-01")            # en yakın planlanmış dönem

    order = [(r["providerName"], r["name"]) for r in rows]
    assert order == sorted(order)
    assert [n for p, n in order if p == "Anthropic"][:2] == ["Claude Haiku", "Claude Sonnet"]


def test_U_H5_insert_api_key_stores_only_the_digest(as_user, sql):
    from backend.catalog import hand
    from backend.db import Pool
    plain, key_hash, hint = keys.generate()
    with Pool(1).connection() as conn:
        key_id = hand.insert_api_key(conn, 1, 2, "u-h5", key_hash, hint)
        assert isinstance(key_id, int)
        row = sql("SELECT project_id, owner_user_id, label, key_hash, key_hint, revoked_at FROM api_key WHERE key_id = %s", (key_id,))[0]
        assert row == {"project_id": 1, "owner_user_id": 2, "label": "u-h5", "key_hash": key_hash, "key_hint": hint, "revoked_at": None}
        assert sql("SELECT COUNT(*) AS n FROM api_key WHERE key_hash = %s", (plain,))[0]["n"] == 0
        individual = hand.insert_api_key(conn, 3, None, "u-h5-personal", keys.digest(plain + "x"), "abcd")
        assert sql("SELECT owner_user_id FROM api_key WHERE key_id = %s", (individual,))[0]["owner_user_id"] is None

        import pymysql
        with pytest.raises(pymysql.MySQLError) as same:
            hand.insert_api_key(conn, 1, 2, "u-h5-again", key_hash, hint)
        assert same.value.args[0] == 1062
        with pytest.raises(pymysql.MySQLError) as foreign:
            hand.insert_api_key(conn, 3, 2, "u-h5-wrong-org", keys.digest(plain + "y"), "wxyz")
        assert foreign.value.args[0] % 65536 == 45114


def test_U_H5_workspace_creates_the_members_own_key_on_first_use(as_user, sql, monkeypatch):
    from backend.inference import llm
    body = "".join(f"data: {json.dumps(c)}\n\n" for c in (
        {"choices": [{"delta": {"content": "Selam"}}]},
        {"choices": [], "usage": {"prompt_tokens": 3, "completion_tokens": 1}})) + "data: [DONE]\n\n"
    monkeypatch.setattr(llm, "transport", httpx.MockTransport(lambda r: httpx.Response(200, content=body.encode())))
    sql("UPDATE api_key SET revoked_at = UTC_TIMESTAMP(6) WHERE owner_user_id = 1 AND revoked_at IS NULL")
    client = as_user("organization", 1)                      # yönetici, kendi etkin anahtarı yok
    first = client.post("/api/inference", json={"modelId": 1, "projectId": 2, "messages": [{"role": "user", "content": "selam"}]})
    assert first.status_code == 200, first.text
    owned = sql("SELECT key_id, project_id, label FROM api_key WHERE owner_user_id = 1 AND revoked_at IS NULL")
    assert len(owned) == 1 and owned[0]["project_id"] == 2
    again = client.post("/api/inference", json={"modelId": 1, "projectId": 2, "messages": [{"role": "user", "content": "yine"}]})
    assert again.status_code == 200
    assert len(sql("SELECT key_id FROM api_key WHERE owner_user_id = 1 AND revoked_at IS NULL")) == 1   # ikinci anahtar yok


# ---- U-H2: istek kayıtları ------------------------------------------------------------------------------------------

def fresh_individual(db_client, sql):
    """A new individual customer with two projects and a key in each; signed in on db_client."""
    from starlette.responses import Response
    from backend.identity import auth
    email = f"u-h2-{uuid.uuid4().hex[:10]}@example.test"
    assert db_client.post("/api/auth/signup", json={"kind": "individual", "fullName": "U-H2", "email": email,
                                                    "password": "u-h2-test-password"}).status_code == 201
    cid = sql("SELECT customer_id FROM customer WHERE email = %s", (email,))[0]["customer_id"]
    first = sql("SELECT project_id FROM project WHERE customer_id = %s", (cid,))[0]["project_id"]
    sql("INSERT INTO project (customer_id, name) VALUES (%s, 'second')", (cid,))
    second = sql("SELECT project_id FROM project WHERE customer_id = %s AND name = 'second'", (cid,))[0]["project_id"]
    sql("INSERT INTO api_key (project_id, label, key_hash, key_hint) VALUES (%s, 'k-second', SHA2(%s, 256), 'ks02')", (second, email))
    k1 = sql("SELECT key_id FROM api_key WHERE project_id = %s", (first,))[0]["key_id"]
    k2 = sql("SELECT key_id FROM api_key WHERE project_id = %s", (second,))[0]["key_id"]
    with auth.connect() as conn:
        row = auth.row_by_id(conn, "individual", cid)
    response = Response()
    auth.issue_cookie(response, "individual", row)
    db_client.cookies.clear()
    db_client.cookies.set(auth.COOKIE, response.headers["set-cookie"].split(";", 1)[0].split("=", 1)[1])
    return cid, (first, k1), (second, k2)


def add_request(sql, key, price, status, created, cost="0", tokens=(10, 5, 2), served="qwen3-0.6b"):
    finished = None if status == "running" else created.replace(" 10:00:00", " 10:00:01.250000")
    sql("""INSERT INTO inference_request (idempotency_key, key_id, price_id, status, input_tokens, output_tokens,
           cache_hit_tokens, cost, max_instances_at_request, served_model, created_at, started_at, last_heartbeat_at,
           finished_at, error_code) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, 4, %s, %s, %s, %s, %s, %s)""",
        (uuid.uuid4().hex, key, price, status, *tokens, cost, served, created, created, created, finished,
         "llm_timeout" if status == "error" else None))
    return sql("SELECT MAX(request_id) AS id FROM inference_request")[0]["id"]


def test_U_H2_request_log_filters_pages_and_counts(db_client, sql):
    _cid, (p1, k1), (p2, k2) = fresh_individual(db_client, sql)
    ids = [add_request(sql, k1, 2, "success", f"2026-10-{d:02d} 10:00:00", cost="0.5") for d in range(1, 23)]   # 22 başarılı
    err = add_request(sql, k2, 4, "error", "2026-10-25 10:00:00")
    run = add_request(sql, k2, 4, "running", "2026-11-02 10:00:00")
    def get(q=""):
        response = db_client.get("/api/requests" + q)
        assert response.status_code == 200, response.text
        return response

    first = get().json()
    assert first["total"] == 24 and first["pageSize"] == 20 and len(first["items"]) == 20
    assert [r["id"] for r in first["items"]][:3] == [run, err, ids[-1]]            # en yeni önce
    second = get("?page=2").json()
    assert [r["id"] for r in second["items"]] == [ids[3], ids[2], ids[1], ids[0]] and second["total"] == 24

    r = next(x for x in first["items"] if x["id"] == ids[-1])
    assert (r["projectId"], r["keyId"], r["modelId"], r["modelName"], r["providerName"]) == (p1, k1, 1, "Claude Sonnet", "Anthropic")
    assert (r["servedModel"], r["status"], r["inputTokens"], r["outputTokens"], r["cacheHitTokens"]) == ("qwen3-0.6b", "success", 10, 5, 2)
    assert r["cost"] == "0.50000000" and r["durationMs"] == 1250 and r["finishedAt"].startswith("2026-10-22T10:00:01")
    running = first["items"][0]
    assert running["durationMs"] is None and running["finishedAt"] is None and running["cost"] == "0.00000000"
    assert first["items"][1]["errorCode"] == "llm_timeout"

    assert [x["id"] for x in get(f"?projectId={p2}").json()["items"]] == [run, err]
    assert get("?modelId=3").json()["total"] == 2
    assert [x["id"] for x in get("?status=error").json()["items"]] == [err]
    assert get(f"?projectId={p1}&status=error").json() == {"items": [], "total": 0, "page": 1, "pageSize": 20}
    assert get("?from=2026-10-20&to=2026-10-22").json()["total"] == 3                 # bitiş günü dahil
    assert get("?from=2026-10-25").json()["total"] == 2
    assert get("?to=2026-10-01").json()["total"] == 1


def test_U_H2_request_log_never_shows_other_customers_or_other_teams(db_client, as_user, sql):
    _cid, (p1, k1), _ = fresh_individual(db_client, sql)
    mine = add_request(sql, k1, 2, "success", "2026-10-05 10:00:00", cost="0.1")
    admin = as_user("organization", 1)
    probe = admin.get("/api/requests")
    assert probe.status_code == 200, probe.text
    assert mine not in {r["id"] for r in admin.get("/api/requests?from=2026-10-05&to=2026-10-05").json()["items"]}

    # Kurumsal: takımı olmayan projenin isteği yönetici görür, geliştirici görmez.
    sql("INSERT INTO project (customer_id, name) VALUES (1, %s)", ("u-h2-secret-" + uuid.uuid4().hex[:6],))
    secret = sql("SELECT MAX(project_id) AS id FROM project WHERE customer_id = 1")[0]["id"]
    sql("INSERT INTO api_key (project_id, label, key_hash, key_hint) VALUES (%s, 'k-secret', SHA2(%s, 256), 'kscr')", (secret, uuid.uuid4().hex))
    hidden = add_request(sql, sql("SELECT key_id FROM api_key WHERE project_id = %s", (secret,))[0]["key_id"], 2, "success",
                         "2026-10-06 10:00:00", cost="0.1")
    visible = add_request(sql, 1, 2, "success", "2026-10-06 10:00:00", cost="0.1")      # anahtar 1 → proje 1 (Platform)
    seen_by_admin = {r["id"] for r in admin.get("/api/requests?from=2026-10-06&to=2026-10-06").json()["items"]}
    assert {hidden, visible} <= seen_by_admin
    developer = as_user("organization", 2)
    seen = developer.get("/api/requests?from=2026-10-06&to=2026-10-06").json()
    assert visible in {r["id"] for r in seen["items"]} and hidden not in {r["id"] for r in seen["items"]}


# ---- U-H5 uç noktası: POST /api/keys --------------------------------------------------------------------------------

def test_U_H5_new_key_is_shown_once_and_stored_as_digest(as_user, sql):
    client = as_user("organization", 2)                              # geliştirici: proje 1 erişimi var
    created = client.post("/api/keys", json={"projectId": 1, "label": "  u-h5-api  "})
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["key"].startswith("uk_") and body["hint"] == body["key"][-4:] and body["label"] == "u-h5-api"
    row = sql("SELECT key_hash, owner_user_id, project_id FROM api_key WHERE key_id = %s", (body["id"],))[0]
    assert row == {"key_hash": keys.digest(body["key"]), "owner_user_id": 2, "project_id": 1}
    listed = next(k for k in client.get("/api/keys").json() if k["id"] == body["id"])
    assert "key" not in listed and listed["hint"] == body["hint"] and listed["ownerUserId"] == 2

    personal = as_user("individual", 2).post("/api/keys", json={"projectId": 3, "label": "u-h5-personal"})
    assert personal.status_code == 201
    assert sql("SELECT owner_user_id FROM api_key WHERE key_id = %s", (personal.json()["id"],))[0]["owner_user_id"] is None
