"""U5: fiyat dönemleri, API anahtarları ve istek kayıtları uçlarının yetki ve doğrulama kuralları (MySQL ile).

Sorguların kendisi (katalog, istek kayıtları, anahtar ekleme) tests/api/test_catalog_queries.py içinde sınanır.
Seed: müşteri 1 kurumsal (üye 1 yönetici, üye 2 geliştirici; üye 2 yalnızca
Platform takımında → proje 1 ve 2), müşteri 2 bireysel (proje 3). Şema diğer testlerle paylaşılır.
"""

import uuid

import pytest


def add_key(sql, project_id, owner=None, label=None):
    label = label or "t-" + uuid.uuid4().hex[:8]
    sql(
        "INSERT INTO api_key (project_id, label, key_hash, key_hint) VALUES (%s, %s, SHA2(%s, 256), 'tkey')",
        (project_id, label, uuid.uuid4().hex),
    )
    key_id = sql("SELECT LAST_INSERT_ID() AS id")[0]["id"]
    if owner is not None:
        sql("INSERT INTO api_key_owner (key_id, owner_user_id) VALUES (%s, %s)", (key_id, owner))
    return key_id


def add_member_account(sql, email, password_hash, role, name):
    """Kurum 1'e üye ekler (giriş hesabı account'ta) ve user_id döner."""
    sql("INSERT INTO account (account_type, email) VALUES ('org_user', %s)", (email,))
    sql("INSERT INTO account_credential (account_id, password_hash) VALUES (LAST_INSERT_ID(), %s)", (password_hash,))
    sql(
        "INSERT INTO org_user (organization_id, account_id, full_name, role)"
        " SELECT 1, account_id, %s, %s FROM account WHERE email = %s",
        (name, role, email),
    )
    return sql(
        "SELECT u.user_id FROM org_user u JOIN account a ON a.account_id = u.account_id WHERE a.email = %s", (email,)
    )[0]["user_id"]


def add_viewer(sql):
    email = f"u5-viewer-{uuid.uuid4().hex[:8]}@example.test"
    uid = add_member_account(sql, email, "x", "viewer", "U5 Viewer")
    sql("INSERT INTO org_user_team (user_id, team_id, organization_id) VALUES (%s, 1, 1)", (uid,))
    return uid


def as_member(db_client, sql, user_id):
    from argon2 import PasswordHasher
    from starlette.responses import Response

    from backend.identity import auth

    # Oturum parola özeti olan hesap ister; seed üyelerinde yoksa verilir (test sırasından bağımsız olsun diye).
    sql(
        "REPLACE INTO account_credential (account_id, password_hash)"
        " SELECT account_id, %s FROM org_user WHERE user_id = %s",
        (PasswordHasher().hash("member-test-password"), user_id),
    )
    with auth.connect() as conn:
        row = auth.row_by_id(conn, "organization", user_id)
    response = Response()
    auth.issue_cookie(response, "organization", row)
    db_client.cookies.clear()
    db_client.cookies.set(auth.COOKIE, response.headers["set-cookie"].split(";", 1)[0].split("=", 1)[1])
    return db_client


def test_catalog_routes_require_a_session(db_client):
    db_client.cookies.clear()
    for method, path in [
        ("get", "/api/models"),
        ("get", "/api/models/1/prices"),
        ("get", "/api/keys"),
        ("post", "/api/keys"),
        ("delete", "/api/keys/1"),
        ("get", "/api/requests"),
    ]:
        response = getattr(db_client, method)(path, **({"json": {}} if method == "post" else {}))
        assert response.status_code == 401, path


def test_price_periods_are_listed_oldest_first(as_user):
    periods = as_user("individual", 2).get("/api/models/1/prices").json()
    assert [p["id"] for p in periods][:2] == [1, 2]
    assert periods[0]["inputPrice"] == "3.60000000" and periods[1]["validFrom"].startswith("2026-09-30T21:00:00")
    assert as_user("individual", 2).get("/api/models/999999/prices").status_code == 404


def test_providers_and_platform_admin_cannot_use_customer_routes(as_user):
    client = as_user("admin", 0)
    assert client.get("/api/keys").status_code == 403
    assert client.get("/api/requests").status_code == 403


def test_keys_are_scoped_to_the_customer_and_never_return_the_key(as_user, sql):
    personal = add_key(sql, 3)
    org = add_key(sql, 1, owner=1)
    mine = {k["id"]: k for k in as_user("individual", 2).get("/api/keys").json()}
    assert personal in mine and org not in mine
    assert set(mine[personal]) == {
        "id",
        "label",
        "hint",
        "projectId",
        "projectName",
        "ownerUserId",
        "ownerName",
        "createdAt",
        "revokedAt",
    }
    admin = {k["id"]: k for k in as_user("organization", 1).get("/api/keys").json()}
    assert org in admin and personal not in admin and admin[org]["ownerName"] == "Deniz Kaya"
    only_one = as_user("organization", 1).get("/api/keys?projectId=1").json()
    assert {k["projectId"] for k in only_one} == {1}


def test_team_limited_member_sees_only_their_teams_projects(db_client, sql):
    sql("INSERT INTO project (customer_id, name) VALUES (1, %s)", ("u5-secret-" + uuid.uuid4().hex[:6],))
    secret = sql("SELECT MAX(project_id) AS id FROM project WHERE customer_id = 1")[0]["id"]
    hidden_key = add_key(sql, secret, owner=1)
    client = as_member(db_client, sql, 2)  # geliştirici, Platform takımı
    assert hidden_key not in {k["id"] for k in client.get("/api/keys").json()}
    assert client.get(f"/api/keys?projectId={secret}").json() == []
    assert client.delete(f"/api/keys/{hidden_key}").status_code == 404
    assert client.get(f"/api/requests?projectId={secret}").status_code == 404
    assert client.post("/api/keys", json={"projectId": secret, "label": "x"}).status_code == 404


def test_other_customers_key_is_not_found(as_user, sql):
    personal = add_key(sql, 3)
    assert as_user("organization", 1).delete(f"/api/keys/{personal}").status_code == 404
    assert as_user("individual", 2).get("/api/requests?projectId=1").status_code == 404


def test_revoking_a_key_is_permanent_and_idempotent(as_user, sql):
    personal = add_key(sql, 3)
    client = as_user("individual", 2)
    assert client.delete(f"/api/keys/{personal}").status_code == 204
    revoked = sql("SELECT revoked_at FROM api_key WHERE key_id = %s", (personal,))[0]["revoked_at"]
    assert revoked is not None
    assert client.delete(f"/api/keys/{personal}").status_code == 204
    assert sql("SELECT revoked_at FROM api_key WHERE key_id = %s", (personal,))[0]["revoked_at"] == revoked


def test_viewer_cannot_create_or_revoke_and_developer_revokes_only_own(db_client, sql):
    viewer = as_member(db_client, sql, add_viewer(sql))
    assert viewer.post("/api/keys", json={"projectId": 1, "label": "nope"}).status_code == 403
    others = add_key(sql, 1, owner=1)
    assert viewer.delete(f"/api/keys/{others}").status_code == 403

    developer = as_member(db_client, sql, 2)
    assert developer.delete(f"/api/keys/{others}").status_code == 403
    own = add_key(sql, 1, owner=2)
    assert developer.delete(f"/api/keys/{own}").status_code == 204


@pytest.mark.parametrize(
    "query", ["status=queued", "page=0", "from=2026-13-01", "projectId=0", "from=2026-10-02&to=2026-10-01"]
)
def test_request_log_filters_are_validated(as_user, query):
    response = as_user("individual", 2).get("/api/requests?" + query)
    assert response.status_code in (400, 422), query


def test_new_key_body_is_validated(as_user):
    client = as_user("individual", 2)
    assert client.post("/api/keys", json={"projectId": 3, "label": "   "}).status_code == 422
    assert client.post("/api/keys", json={"projectId": 3, "label": "x", "keyHash": "a" * 64}).status_code == 422
