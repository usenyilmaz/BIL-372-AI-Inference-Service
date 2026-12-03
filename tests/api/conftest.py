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
    monkeypatch.setenv("SESSION_SECRET", secrets.token_urlsafe(48))  # identity (A-3) refuses to start without it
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
    cmd = [
        os.getenv("MYSQL_BIN", "mysql"),
        "--no-defaults",
        "--protocol=tcp",
        "--default-character-set=utf8mb4",
        "--host=" + os.getenv("MYSQL_HOST", "127.0.0.1"),
        "--port=" + os.getenv("MYSQL_PORT", "3306"),
        "--user=" + os.getenv("MYSQL_USER", "root"),
    ]

    def sql(text, schema=True, label="sql"):
        result = subprocess.run(cmd + ([name] if schema else []), input=text.encode(), capture_output=True)
        if result.returncode:
            raise RuntimeError(f"{label}: {result.stderr.decode('utf8', 'replace').strip()}")

    sql(f"CREATE DATABASE {name} CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;", schema=False, label="create")
    try:
        for path in schema_files():
            sql(path.read_text(encoding="utf8"), label=path.name)
        yield name
    finally:
        sql(f"DROP DATABASE {name}", schema=False)


@pytest.fixture
def sql(database, db_client):
    """Root connection to the test schema, for arranging data the API cannot create (e.g. past requests)."""
    import pymysql

    from backend.db import settings

    conn = pymysql.connect(**settings(), autocommit=True, cursorclass=pymysql.cursors.DictCursor, charset="utf8mb4")

    def run(text, args=None):
        with conn.cursor() as cur:
            cur.execute(text, args)
            return cur.fetchall()

    yield run
    conn.close()


@pytest.fixture
def as_user(db_client):
    """Sign in as a seed account. Uses Anıl's session cookie when backend.identity is installed,
    otherwise overrides backend.session.current_user (identity not merged yet)."""
    from types import SimpleNamespace

    from backend import session

    accounts = {
        ("organization", 1): dict(customerId="1", role="admin", name="Deniz Kaya", email="deniz@workspace.example"),
        ("organization", 2): dict(customerId="1", role="developer", name="Burak Yılmaz", email="platform@example.com"),
        ("individual", 2): dict(customerId="2", role=None, name="Deniz Kaya", email="user@example.com"),
        ("admin", 0): dict(customerId=None, role=None, name="Platform yöneticisi", email="admin@example.test"),
    }

    def signin(kind, ident):
        db_client.cookies.clear()
        db_client.app.dependency_overrides.pop(session.current_user, None)
        if "backend.identity.auth" in db_client.app.state.domains:
            from starlette.responses import Response

            from backend.identity import auth

            with auth.connect() as conn:
                if kind != "admin":
                    table, key = {
                        "individual": ("individual_user", "customer_id"),
                        "organization": ("org_user", "user_id"),
                    }[kind]
                    auth.run(
                        conn,
                        f"REPLACE INTO account_credential (account_id, password_hash)"
                        f" SELECT account_id, %s FROM {table} WHERE {key}=%s",
                        (auth.hashes.hash("test-password-123"), ident),
                    )
                row = auth.row_by_id(conn, kind, ident)
            response = Response()
            auth.issue_cookie(response, kind, row)
            db_client.cookies.set(auth.COOKIE, response.headers["set-cookie"].split(";", 1)[0].split("=", 1)[1])
        else:
            user = SimpleNamespace(kind=kind, id=str(ident), mustChangePassword=False, **accounts[(kind, ident)])
            db_client.app.dependency_overrides[session.current_user] = lambda: user
        return db_client

    return signin


@pytest.fixture
def db_client(database, clean_env, monkeypatch):
    for name in ("MYSQL_HOST", "MYSQL_PORT", "MYSQL_PWD"):
        if clean_env[name] is not None:
            monkeypatch.setenv(name, clean_env[name])
    monkeypatch.setenv("MYSQL_USER", clean_env["MYSQL_USER"] or "root")
    monkeypatch.setenv("MYSQL_PWD", clean_env["MYSQL_PWD"] or "")
    monkeypatch.setenv("MYSQL_DATABASE", database)
    monkeypatch.setenv("SESSION_SECRET", secrets.token_urlsafe(48))
    monkeypatch.setenv("ADMIN_EMAIL", "admin@example.test")
    try:
        from argon2 import PasswordHasher

        monkeypatch.setenv("ADMIN_PASSWORD_HASH", PasswordHasher().hash("test-only-password"))
    except ImportError:
        pass
    with TestClient(app_module.create_app(), headers={"X-UKUS-Request": "1"}) as client:
        yield client
