"""Set IDENTITY_TEST_MYSQL=1 and MYSQL_BIN/HOST/PORT/USER/PWD for a disposable schema."""

import os
import secrets
import subprocess
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from starlette.responses import Response

from backend.identity import auth
from backend.identity.app import create_app

ROOT = Path(__file__).resolve().parents[2]


@pytest.fixture(scope="module")
def database():
    if os.getenv("IDENTITY_TEST_MYSQL") != "1":
        pytest.skip("set IDENTITY_TEST_MYSQL=1 for MySQL integration tests")
    name = "ukus_identity_py_" + secrets.token_hex(6)
    cmd = [
        os.getenv("MYSQL_BIN", "mysql"),
        "--no-defaults",
        "--protocol=tcp",
        "--default-character-set=utf8mb4",
        "--host=" + os.getenv("MYSQL_HOST", "127.0.0.1"),
        "--port=" + os.getenv("MYSQL_PORT", "3306"),
        "--user=" + os.getenv("MYSQL_USER", "root"),
    ]

    def sql(text, schema=False):
        subprocess.run(cmd + ([name] if schema else []), input=text.encode(), check=True)

    sql("CREATE DATABASE " + name + " CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci")
    try:
        for file in [
            "00_database.sql",
            "10_identity.sql",
            "20_models_access.sql",
            "21_identity_accounts.sql",
            "22_org_management.sql",
            "30_billing.sql",
            "23_provider_account.sql",
            "24_provider_endpoint.sql",
            "25_provider_application.sql",
            "40_inference.sql",
            "50_business_rules.sql",
            "52_chat_storage.sql",
            "51_rules_billing.sql",
            "60_views_usage.sql",
            "seed/anil_seed.sql",
            "seed/ural_seed.sql",
            "seed/yavuz_seed.sql",
        ]:
            sql((ROOT / "db" / file).read_text(encoding="utf8"), True)
        yield name
    finally:
        sql("DROP DATABASE " + name)


@pytest.fixture
def client(database, monkeypatch):
    monkeypatch.setenv("MYSQL_DATABASE", database)
    monkeypatch.setenv("MYSQL_USER", os.getenv("MYSQL_USER", "root"))
    monkeypatch.setenv("SESSION_SECRET", secrets.token_urlsafe(48))
    monkeypatch.setenv("ADMIN_EMAIL", "admin@example.test")
    monkeypatch.setenv("ADMIN_PASSWORD_HASH", auth.hashes.hash("test-only-password"))
    with TestClient(create_app(), headers={"X-UKUS-Request": "1"}) as client:
        yield client


@pytest.fixture
def as_user(client):
    def signin(kind, ident, password="test-account-password"):
        with auth.connect() as conn:
            if kind != "admin":
                table, key = {
                    "individual": ("individual_user", "customer_id"),
                    "organization": ("org_user", "user_id"),
                    "provider": ("provider", "provider_id"),
                }[kind]
                auth.run(
                    conn,
                    f"REPLACE INTO account_credential (account_id, password_hash) SELECT account_id, %s FROM {table} WHERE {key}=%s",
                    (auth.hashes.hash(password), ident),
                )
            row = auth.row_by_id(conn, kind, int(ident))
        response = Response()
        auth.issue_cookie(response, kind, row)
        client.cookies.clear()
        client.cookies.set(auth.COOKIE, response.headers["set-cookie"].split(";", 1)[0].split("=", 1)[1])
        return client

    return signin
