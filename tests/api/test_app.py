"""Y2: FastAPI shell — static files, health, error format, pool settings."""
import httpx
import pymysql
import pytest
from fastapi import APIRouter

from backend import config, db, errors


def test_interface_is_served_by_fastapi(client):
    page = client.get("/")
    assert page.status_code == 200 and "<script src=\"src/core.js\"" in page.text
    assert client.get("/styles.css").status_code == 200
    assert client.get("/src/core.js").headers["content-type"].startswith("text/javascript")
    assert client.get("/assets/favicon.svg").status_code == 200
    assert client.get("/serve.mjs").status_code == 404


def test_health_without_configuration(client):
    assert client.get("/api/health").json() == {"ok": False, "database": "not_configured", "llm": "not_configured"}


def test_health_reports_unreachable_database_and_llm(client, monkeypatch):
    monkeypatch.setenv("MYSQL_PORT", "1")          # nothing listens on port 1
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

    @router.get("/api/test/mysql/{code}")
    def mysql(code: int):
        raise pymysql.err.OperationalError(code, "SIGNAL")

    @router.get("/api/test/hand")
    def hand():
        raise NotImplementedError("Yavuz with hand [Y-H2]")

    @router.get("/api/test/number")
    def number(value: int):
        return value

    client.app.include_router(router)
    return client


@pytest.mark.parametrize("code,status,error", [
    (45310, 409, "overpayment"), (45113, 402, "insufficient_credit"), (45101, 503, "capacity_full"),
    (45315, 409, "not_prepaid"), (1062, 409, "duplicate"), (3819, 400, "invalid_value"), (1452, 404, "reference_not_found"),
    (45310 - 65536, 409, "overpayment"),            # signed decoding of a SIGNAL code
    (9999, 500, "database_error"),
])
def test_mysql_errors_map_to_http(failing, code, status, error):
    response = failing.get(f"/api/test/mysql/{code}")
    assert response.status_code == status
    assert response.json()["error"] == error and response.json()["code"] == code % 65536
    assert response.json()["message"]


def test_hand_written_placeholder_returns_501(failing):
    response = failing.get("/api/test/hand")
    assert response.status_code == 501
    assert response.json() == {"error": "hand_written_pending", "code": "Y-H2", "message": "Bu özellik henüz yazılmadı (Y-H2)."}


def test_validation_and_unknown_routes_use_the_same_body(failing):
    assert failing.get("/api/test/number?value=x").json() == {
        "error": "validation_error", "code": 422, "message": "Formdaki bilgileri kontrol edin."}
    missing = failing.get("/api/nothing-here")
    assert missing.status_code == 404 and missing.json()["error"] == "not_found"


def test_every_business_rule_code_is_mapped():
    """Each SIGNAL code in the rules files has an HTTP mapping (new codes need a line in backend/errors.py)."""
    import re
    from pathlib import Path
    root = Path(__file__).resolve().parents[2] / "db"
    codes = {int(c) for f in root.glob("*.sql") for c in re.findall(r"MYSQL_ERRNO\s*=\s*(45\d{3})", f.read_text(encoding="utf8"))}
    assert codes and codes <= set(errors.MYSQL_ERRORS), sorted(codes - set(errors.MYSQL_ERRORS))


def test_dotenv_does_not_override_environment(tmp_path, monkeypatch):
    path = tmp_path / ".env"
    path.write_text("# yorum\nUKUS_T1=dosya\nexport UKUS_T2=\"tırnaklı değer\"\nUKUS_T3=hash$argon2id$v=19\n", encoding="utf8")
    monkeypatch.setenv("UKUS_T1", "ortam")
    monkeypatch.delenv("UKUS_T2", raising=False)
    monkeypatch.delenv("UKUS_T3", raising=False)
    config.load_dotenv(path)
    import os
    assert (os.environ["UKUS_T1"], os.environ["UKUS_T2"], os.environ["UKUS_T3"]) == ("ortam", "tırnaklı değer", "hash$argon2id$v=19")


def test_pool_session_settings():
    assert "time_zone='+00:00'" in db.INIT_COMMAND and "STRICT_TRANS_TABLES" in db.INIT_COMMAND
    with pytest.raises(ValueError):
        db.call(None, "sp_x; DROP TABLE invoice")
