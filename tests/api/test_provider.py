"""U6: sağlayıcı paneli uçları (MySQL ile). Seed: sağlayıcı 1 Anthropic (Claude Sonnet, Claude Haiku), sağlayıcı 2
OpenAI (GPT-4o). İstatistik, fiyat dönemi ve yayın durumu
sorguları tests/api/test_catalog_queries.py içindedir.
"""

import uuid

import pytest


def as_provider(db_client, sql, provider_id):
    from argon2 import PasswordHasher
    from starlette.responses import Response

    from backend.identity import auth

    sql(
        "UPDATE account a JOIN provider p ON p.account_id = a.account_id"
        " SET a.password_hash = COALESCE(a.password_hash, %s) WHERE p.provider_id = %s",
        (PasswordHasher().hash("provider-test-password"), provider_id),
    )
    with auth.connect() as conn:
        row = auth.row_by_id(conn, "provider", provider_id)
    response = Response()
    auth.issue_cookie(response, "provider", row)
    db_client.cookies.clear()
    db_client.cookies.set(auth.COOKIE, response.headers["set-cookie"].split(";", 1)[0].split("=", 1)[1])
    return db_client


def test_provider_panel_is_for_provider_accounts_only(db_client, as_user):
    db_client.cookies.clear()
    assert db_client.get("/api/provider").status_code == 401
    for kind, ident in [("individual", 2), ("organization", 1), ("admin", 0)]:
        client = as_user(kind, ident)
        assert client.get("/api/provider").status_code == 403, kind
        assert client.get("/api/provider/models").status_code == 403, kind


def test_provider_sees_own_profile_and_models_only(db_client, sql):
    client = as_provider(db_client, sql, 1)
    me = client.get("/api/provider").json()
    assert (me["id"], me["name"], me["email"]) == (1, "Anthropic", "partners@anthropic.example.com")
    assert me["maxInstances"] > 0 and me["running"] >= 0
    names = {m["name"] for m in client.get("/api/provider/models").json()}
    assert {"Claude Sonnet", "Claude Haiku"} <= names and "GPT-4o" not in names


def test_capacity_can_change_but_not_below_running(db_client, sql):
    client = as_provider(db_client, sql, 2)
    before = client.get("/api/provider").json()["maxInstances"]
    assert client.patch("/api/provider", json={"maxInstances": before + 1}).json()["maxInstances"] == before + 1
    assert client.patch("/api/provider", json={"maxInstances": 0}).status_code == 422
    sql(
        """INSERT INTO inference_request (idempotency_key, key_id, price_id, status, max_instances_at_request,
             served_by, local_model)
           VALUES (%s, 1, 5, 'running', 9, 'local', 'qwen3-0.6b'), (%s, 1, 5, 'running', 9, 'local', 'qwen3-0.6b')""",
        (uuid.uuid4().hex, uuid.uuid4().hex),
    )
    try:
        refused = client.patch("/api/provider", json={"maxInstances": 1})
        assert refused.status_code == 409 and refused.json()["error"] == "limit_below_active"
    finally:
        sql(
            "UPDATE inference_request SET status = 'cancelled', finished_at = UTC_TIMESTAMP(6) WHERE status = 'running' AND price_id = 5"
        )
        client.patch("/api/provider", json={"maxInstances": before})


def test_adding_a_model_opens_its_first_price(db_client, sql):
    client = as_provider(db_client, sql, 2)
    name = "U6 Test " + uuid.uuid4().hex[:6]
    created = client.post(
        "/api/provider/models",
        json={"name": f"  {name} ", "inputPrice": "1.5", "outputPrice": "6", "cacheHitPrice": "0.15"},
    )
    assert created.status_code == 201, created.text
    model_id = created.json()["id"]
    model = next(m for m in client.get("/api/provider/models").json() if m["id"] == model_id)
    assert (model["name"], model["isActive"], model["running"]) == (name, True, 0)
    periods = client.get(f"/api/provider/models/{model_id}/prices").json()
    assert len(periods) == 1 and periods[0]["inputPrice"] == "1.50000000"
    assert (
        client.post(
            "/api/provider/models", json={"name": name, "inputPrice": "1", "outputPrice": "1", "cacheHitPrice": "1"}
        ).status_code
        == 409
    )
    assert (
        client.post(
            "/api/provider/models", json={"name": "x", "inputPrice": "-1", "outputPrice": "1", "cacheHitPrice": "1"}
        ).status_code
        == 422
    )
    owner = sql("SELECT provider_id FROM ai_model WHERE model_id = %s", (model_id,))[0]["provider_id"]
    assert owner == 2


def test_other_providers_model_is_not_found(db_client, sql):
    client = as_provider(db_client, sql, 2)  # OpenAI; model 1 Anthropic'in
    assert client.get("/api/provider/models/1/prices").status_code == 404


def test_new_price_must_start_in_the_future(db_client, sql):
    client = as_provider(db_client, sql, 1)
    body = {"inputPrice": "1", "outputPrice": "1", "cacheHitPrice": "1"}
    assert (
        client.post("/api/provider/models/1/prices", json={**body, "validFrom": "2020-01-01T00:00:00"}).status_code
        == 400
    )
    assert (
        client.post(
            "/api/provider/models/1/prices", json={**body, "validFrom": "2099-01-01T00:00:00", "extra": 1}
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/provider/models/1/prices", json={**body, "inputPrice": "-1", "validFrom": "2099-01-01T00:00:00"}
        ).status_code
        == 422
    )


@pytest.mark.parametrize("period", ["2026-13", "2026-1", "abc"])
def test_stats_period_is_validated(db_client, sql, period):
    assert as_provider(db_client, sql, 1).get(f"/api/provider/stats?period={period}").status_code == 422
