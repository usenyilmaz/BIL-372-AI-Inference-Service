import secrets
from pathlib import Path

import pymysql
import pytest

from backend.identity import auth

ROOT = Path(__file__).resolve().parents[2]


def test_runtime_account_permissions(client, database, monkeypatch):
    """Install the production grant list under random names on this disposable schema."""
    suffix = secrets.token_hex(6)
    app_user = "ukus_test_" + suffix
    role = "ukus_role_" + suffix
    script = (ROOT / "db/security/ukus_app.sql").read_text(encoding="utf8")
    script = script.replace("'ukus_app'", f"'{app_user}'").replace("'ukus_runtime'", f"'{role}'")
    statements = "\n".join(line for line in script.splitlines() if not line.lstrip().startswith("--")).split(";")
    with auth.connect() as admin:
        try:
            for statement in filter(str.strip, statements):
                with admin.cursor() as cur:
                    cur.execute(statement)
                    if statement.strip().startswith("CREATE USER"):
                        password = cur.fetchone()["generated password"]
            monkeypatch.setenv("MYSQL_USER", app_user)
            monkeypatch.setenv("MYSQL_PWD", password)
            with auth.connect() as conn:
                for table in ("invoice", "payment", "inference_request", "customer"):
                    with pytest.raises(pymysql.MySQLError) as error:
                        auth.run(conn, f"INSERT INTO {table} () VALUES ()")
                    assert error.value.args[0] == 1142
                assert auth.one(conn, "SELECT COUNT(*) n FROM team")["n"] == 2
            # Normal API entry point now connects with the restricted application credentials.
            response = client.post(
                "/api/auth/signup",
                json=dict(kind="individual", email="runtime@example.test", password="runtime-password", fullName="Ada"),
            )
            assert response.status_code == 201, response.text
        finally:
            auth.run(admin, f"DROP USER IF EXISTS '{app_user}'@'localhost'")
            auth.run(admin, f"DROP ROLE IF EXISTS '{role}'@'%'")
