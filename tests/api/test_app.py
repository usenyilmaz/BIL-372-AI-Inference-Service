"""Y2: FastAPI shell — static files, health, error format, pool settings."""

import httpx
import pymysql
import pytest
from fastapi import APIRouter

from backend import errors


def test_interface_is_served_by_fastapi(client):
    page = client.get("/")
    assert page.status_code == 200 and '<script src="src/core.js"' in page.text
    assert client.get("/styles.css").status_code == 200
    assert client.get("/src/core.js").headers["content-type"].startswith("text/javascript")
    assert client.get("/assets/favicon.png").status_code == 200
    assert client.get("/assets/logo-ukus.png").status_code == 200
    assert client.get("/serve.mjs").status_code == 404


def test_health_without_configuration(client):
    assert client.get("/api/health").json() == {"ok": False, "database": "not_configured", "llm": "not_configured"}


def test_health_reports_unreachable_database_and_llm(client, monkeypatch):
    monkeypatch.setenv("MYSQL_PORT", "1")  # nothing listens on port 1
    monkeypatch.setenv("MYSQL_PWD", "x")
    monkeypatch.setenv("LLM_BASE_URL", "http://127.0.0.1:1/v1")
    assert client.get("/api/health").json() == {"ok": False, "database": "error", "llm": "error"}


def test_health_llm_ok_when_models_endpoint_answers(client, monkeypatch):
    calls = []
    monkeypatch.setenv("LLM_BASE_URL", "http://llm.test/v1/")
    monkeypatch.setattr(httpx, "get", lambda url, timeout: calls.append(url) or httpx.Response(200, json={"data": []}))
    assert client.get("/api/health").json()["llm"] == "ok"
    assert calls == ["http://llm.test/v1/models"]


@pytest.fixture
def failing(client):
    router = APIRouter()

    @router.get("/test/mysql/{code}")
    def mysql(code: int):
        raise pymysql.err.OperationalError(code, "SIGNAL")

    @router.get("/test/number")
    def number(value: int):
        return value

    client.app.include_router(router)
    return client


def test_validation_and_unknown_routes_use_the_same_body(failing):
    assert failing.get("/test/number?value=x").json() == {
        "error": "validation_error",
        "code": 422,
        "message": "Formdaki bilgileri kontrol edin.",
    }
    missing = failing.get("/nothing-here")
    assert missing.status_code == 404 and missing.json()["error"] == "not_found"


def test_every_business_rule_code_is_mapped():
    """Each SIGNAL code in the rules files has an HTTP mapping (new codes need a line in backend/errors.py)."""
    import re
    from pathlib import Path

    root = Path(__file__).resolve().parents[2] / "db"
    codes = {
        int(c)
        for f in root.glob("*.sql")
        for c in re.findall(r"MYSQL_ERRNO\s*=\s*(45\d{3})", f.read_text(encoding="utf8"))
    }
    assert codes and codes <= set(errors.MYSQL_ERRORS), sorted(codes - set(errors.MYSQL_ERRORS))
