"""Check the HTTP contract around the identity queries (backend/identity/queries.py)."""

from backend.identity import auth, queries


def test_authenticated_login_and_own_account_closure(client, as_user, monkeypatch):
    as_user("individual", 2)
    client.cookies.clear()
    seen = []
    monkeypatch.setattr(queries, "find_login", lambda conn, mail: {"kind": "individual", "id": 2})
    monkeypatch.setattr(queries, "record_account_event", lambda conn, kind, uid, event: seen.append((kind, uid, event)))
    credentials = {"email": "user@example.com", "password": "test-account-password"}
    assert client.post("/api/auth/login", json=credentials).status_code == 200
    assert client.get("/api/auth/me").json()["customerId"] == "2"
    assert client.request("DELETE", "/api/account", json={"currentPassword": "wrong"}).status_code == 403
    assert (
        client.request("DELETE", "/api/account", json={"currentPassword": credentials["password"]}).status_code == 204
    )
    assert seen == [("individual", 2, "login"), ("individual", 2, "disable")]
    assert client.get("/api/auth/me").status_code == 401


def test_tenant_guard_before_queries(client, as_user, monkeypatch):
    as_user("organization", 1)
    new = client.post(
        "/api/auth/signup",
        json={
            "email": "other@example.test",
            "password": "test-only-password",
            "kind": "organization",
            "fullName": "Other",
            "organizationName": "Other Org",
        },
    ).json()
    with auth.connect() as conn:
        other = auth.one(conn, "SELECT user_id FROM org_user WHERE organization_id=%s", (new["customerId"],))["user_id"]
        team = auth.one(conn, "CALL sp_org_team_save(%s,NULL,%s)", (new["customerId"], "Other team"))["id"]
    assert client.patch(f"/api/org/members/{other}", json={"role": "viewer"}).status_code == 404
    assert client.post(f"/api/org/teams/{team}/members", json={"userId": 1}).status_code == 404
    assert client.post("/api/projects", json={"name": "foreign", "teamIds": [team]}).status_code == 404
    assert client.delete(f"/api/org/teams/{team}").status_code == 404
    assert client.delete(f"/api/org/members/{other}").status_code == 404
    assert client.get(f"/api/org/members?team={team}").status_code == 404


def test_org_routes_answer_for_an_admin(client, as_user):
    as_user("organization", 1)
    for method, path, body in [
        ("GET", "/api/org/members", None),
        ("GET", "/api/projects", None),
        ("POST", "/api/org/teams/1/members", {"userId": 3}),
        ("POST", "/api/projects", {"name": "boundary-test", "teamIds": [1]}),
        ("PATCH", "/api/org/members/3", {"role": "viewer"}),
    ]:
        response = client.request(method, path, json=body)
        assert response.is_success, response.text
