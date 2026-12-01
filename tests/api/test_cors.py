"""Çapraz köken: GitHub Pages sitesi yalnızca /v1, /api/health ve /api/auth/signup'a, yalnızca CORS_ORIGINS'ten
ulaşabilir; çerez paylaşılmaz. Veritabanı gerekmez."""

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


@pytest.mark.parametrize("path", ["/v1/chat/completions", "/api/auth/signup", "/api/health"])
def test_allowed_origin_preflight_including_local_network_access(site, path):
    r = preflight(site, path)
    assert r.status_code == 204
    assert r.headers["access-control-allow-origin"] == SITE
    assert r.headers["access-control-allow-private-network"] == "true"
    assert "Authorization" in r.headers["access-control-allow-headers"]
    assert "access-control-allow-credentials" not in r.headers  # çerez paylaşılmaz


def test_other_origins_and_session_routes_are_not_shared(site):
    assert (
        "access-control-allow-origin"
        not in preflight(site, "/v1/chat/completions", origin="https://evil.example").headers
    )
    for path in ["/api/inference", "/api/balance/topups", "/api/auth/login", "/api/keys"]:
        assert "access-control-allow-origin" not in preflight(site, path).headers, path


def test_simple_responses_carry_the_origin(site):
    r = site.get("/api/health", headers={"Origin": SITE})
    assert r.status_code == 200 and r.headers["access-control-allow-origin"] == SITE and r.headers["vary"] == "Origin"
    unauthorized = site.post("/v1/chat/completions", headers={"Origin": SITE}, json={})
    assert unauthorized.status_code == 401 and unauthorized.headers["access-control-allow-origin"] == SITE


def test_cross_origin_is_off_without_configuration(client, monkeypatch):
    monkeypatch.delenv("CORS_ORIGINS", raising=False)
    assert "access-control-allow-origin" not in preflight(client, "/v1/chat/completions").headers
