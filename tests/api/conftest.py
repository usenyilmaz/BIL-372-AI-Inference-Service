"""Backend tests. Without MySQL they cover the app shell; set UKUS_TEST_MYSQL=1 (and MYSQL_BIN/HOST/PORT/USER/PWD)
to also run the database tests on a disposable schema that is created and dropped here."""
import os
import secrets
import subprocess
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend import app as app_module

ROOT = Path(__file__).resolve().parents[2]
MYSQL_VARS = ("MYSQL_HOST", "MYSQL_PORT", "MYSQL_DATABASE", "MYSQL_USER", "MYSQL_PWD", "LLM_BASE_URL")


@pytest.fixture
def clean_env(monkeypatch):
    """No .env, no database or LLM settings unless a test sets them."""
    monkeypatch.setattr(app_module, "load_dotenv", lambda: None)
    saved = {name: os.environ.get(name) for name in MYSQL_VARS}
    for name in MYSQL_VARS:
        monkeypatch.delenv(name, raising=False)
    return saved


@pytest.fixture
def client(clean_env):
    with TestClient(app_module.create_app(), headers={"X-UKUS-Request": "1"}) as client:
        yield client


def schema_files():
    """Install order used by tools/db_setup.py: numbered schema files, then seeds."""
    from tools.db_setup import plan
    return plan(ROOT / "db")


@pytest.fixture(scope="session")
def database():
    if os.getenv("UKUS_TEST_MYSQL") != "1":
        pytest.skip("MySQL testleri için UKUS_TEST_MYSQL=1")
    name = "ukus_api_test_" + secrets.token_hex(4)
    cmd = [os.getenv("MYSQL_BIN", "mysql"), "--no-defaults", "--protocol=tcp", "--default-character-set=utf8mb4",
           "--host=" + os.getenv("MYSQL_HOST", "127.0.0.1"), "--port=" + os.getenv("MYSQL_PORT", "3306"),
           "--user=" + os.getenv("MYSQL_USER", "root")]

    def sql(text, schema=True):
        subprocess.run(cmd + ([name] if schema else []), input=text.encode(), check=True)

    sql(f"CREATE DATABASE {name} CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci", schema=False)
    try:
        for path in schema_files():
            sql(path.read_text(encoding="utf8"))
        yield name
    finally:
        sql(f"DROP DATABASE {name}", schema=False)


@pytest.fixture
def db_client(database, clean_env, monkeypatch):
    for name in ("MYSQL_HOST", "MYSQL_PORT", "MYSQL_PWD"):
        if clean_env[name] is not None:
            monkeypatch.setenv(name, clean_env[name])
    monkeypatch.setenv("MYSQL_USER", clean_env["MYSQL_USER"] or "root")
    monkeypatch.setenv("MYSQL_PWD", clean_env["MYSQL_PWD"] or "")
    monkeypatch.setenv("MYSQL_DATABASE", database)
    with TestClient(app_module.create_app(), headers={"X-UKUS-Request": "1"}) as client:
        yield client
