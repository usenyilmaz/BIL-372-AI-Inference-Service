import secrets

from backend.identity import auth


def test_signup(client):
    data = dict(
        email="signup@example.test",
        password="test-only-password",
        fullName="Ada",
        kind="organization",
        organizationName="Ada Lab",
    )
    result = client.post("/api/auth/signup", json=data)
    assert result.status_code == 201 and result.json()["apiKey"].startswith("uk_")
    assert client.post("/api/auth/signup", json=data).status_code == 409


def test_session_and_logout(client):
    assert client.get("/api/auth/me").status_code == 401
    client.cookies.set(auth.COOKIE, "invalid")
    assert client.get("/api/auth/me").status_code == 401
    client.cookies.clear()
    args = dict(email="admin@example.test", password="test-only-password")
    login = client.post("/api/auth/login", json=args)
    assert login.status_code == 200 and "HttpOnly" in login.headers["set-cookie"]
    assert client.get("/api/auth/me").json()["kind"] == "admin"
    assert client.post("/api/auth/logout").status_code == 204
    assert client.get("/api/auth/me").status_code == 401


def test_login_rate_limit(client):
    for _ in range(5):
        assert client.post("/api/auth/login", json=dict(email="admin@example.test", password="bad")).status_code == 401
    assert client.post("/api/auth/login", json=dict(email="admin@example.test", password="bad")).status_code == 429


def test_login_lookup(client):
    from backend.identity.queries import find_login

    with auth.connect() as conn:
        record = find_login(conn, "platform@example.com")
        assert record["kind"] == "organization" and record["id"] == 2
        assert find_login(conn, secrets.token_hex(8) + "@example.test") is None


def test_account_event(client):
    from backend.identity.queries import record_account_event

    with auth.connect() as conn:
        record_account_event(conn, "individual", 2, "login")
        assert auth.one(
            conn,
            "SELECT a.last_login_at FROM account a JOIN individual_user i ON i.account_id = a.account_id"
            " WHERE i.customer_id=2",
        )["last_login_at"]
