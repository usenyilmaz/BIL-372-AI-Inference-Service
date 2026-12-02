"""Çapraz köken: GitHub Pages sitesi yalnızca CORS_ORIGINS'teki kökenlerden /v1 ve /api'ye ulaşır. Çerez paylaşılmaz;
oturum X-UKUS-Session başlığıyla taşınır. Son test dışındakiler veritabanı gerektirmez."""

import pytest

SITE = "https://usenyilmaz.github.io"


@pytest.fixture
def site(client, monkeypatch):
    monkeypatch.setenv("CORS_ORIGINS", f"{SITE}, https://example.test/")
    return client


def preflight(client, path, origin=SITE, private=True):
    headers = {
        "Origin": origin,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "authorization, content-type",
    }
    if private:
        headers["Access-Control-Request-Private-Network"] = "true"
    return client.options(path, headers=headers)


@pytest.mark.parametrize(
    "path", ["/v1/chat/completions", "/api/auth/signup", "/api/health", "/api/auth/login", "/api/keys"]
)
def test_allowed_origin_preflight_including_local_network_access(site, path):
    r = preflight(site, path)
    assert r.status_code == 204
    assert r.headers["access-control-allow-origin"] == SITE
    assert r.headers["access-control-allow-private-network"] == "true"
    assert "Authorization" in r.headers["access-control-allow-headers"]
    assert "X-UKUS-Session" in r.headers["access-control-allow-headers"]
    assert "access-control-allow-credentials" not in r.headers  # çerez paylaşılmaz


def test_other_origins_are_not_shared(site):
    for path in ["/v1/chat/completions", "/api/inference", "/api/auth/login", "/api/keys"]:
        assert "access-control-allow-origin" not in preflight(site, path, origin="https://evil.example").headers, path
    assert "access-control-allow-origin" not in preflight(site, "/docs").headers  # yalnızca /v1 ve /api


def test_simple_responses_carry_the_origin(site):
    r = site.get("/api/health", headers={"Origin": SITE})
    assert r.status_code == 200 and r.headers["access-control-allow-origin"] == SITE and r.headers["vary"] == "Origin"
    unauthorized = site.post("/v1/chat/completions", headers={"Origin": SITE}, json={})
    assert unauthorized.status_code == 401 and unauthorized.headers["access-control-allow-origin"] == SITE


def test_cross_origin_is_off_without_configuration(client, monkeypatch):
    monkeypatch.delenv("CORS_ORIGINS", raising=False)
    assert "access-control-allow-origin" not in preflight(client, "/v1/chat/completions").headers


def test_another_origin_signs_in_with_the_session_header(db_client, as_user, monkeypatch):
    """Pages sitesi çerez kullanamaz: giriş cevabındaki X-UKUS-Session'ı başlık olarak geri gönderir."""
    monkeypatch.setenv("CORS_ORIGINS", SITE)
    as_user("individual", 2)  # seed hesabına bilinen parolayı verir
    db_client.cookies.clear()
    login = db_client.post(
        "/api/auth/login",
        json={"email": "user@example.com", "password": "test-password-123"},
        headers={"Origin": SITE, "X-UKUS-Request": "1"},
    )
    assert login.status_code == 200, login.text
    token = login.headers["x-ukus-session"]
    assert "X-UKUS-Session" in login.headers["access-control-expose-headers"]
    db_client.cookies.clear()  # tarayıcı üçüncü taraf çerezi saklamaz
    assert db_client.get("/api/auth/me", headers={"Origin": SITE}).status_code == 401
    me = db_client.get("/api/auth/me", headers={"Origin": SITE, "X-UKUS-Session": token})
    assert me.status_code == 200 and me.json()["email"] == "user@example.com"
    assert db_client.get("/api/auth/me", headers={"X-UKUS-Session": token + "x"}).status_code == 401


def test_interface_files_are_revalidated(client):
    """Güncellemeden sonra tarayıcı eski ve yeni modülleri karıştırmasın (#49)."""
    for path in ["/", "/styles.css", "/src/core.js"]:
        assert client.get(path).headers["cache-control"] == "no-cache", path
