from decimal import Decimal
from unittest.mock import Mock

import pymysql
import pytest

from backend import odbc


def test_parameter_binding_preserves_percent_escapes():
    raw = Mock()
    raw.rowcount = 1
    raw.description = [("month",)]
    raw.fetchone.return_value = ("2026-12",)
    with odbc.Cursor(raw, Mock()) as cursor:
        assert cursor.execute("SELECT DATE_FORMAT(%s, '%%Y-%%m') AS month", ("2026-12-03",)) == 1
        assert cursor.fetchone() == {"month": "2026-12"}
    raw.execute.assert_called_once_with("SELECT DATE_FORMAT(?, '%Y-%m') AS month", ("2026-12-03",))


def test_error_keeps_mysql_signal_number(monkeypatch):
    class DriverError(Exception):
        pass

    monkeypatch.setattr(odbc.pyodbc, "Error", DriverError)
    raw = Mock()
    raw.execute.side_effect = DriverError(
        "45000", "[45000][MySQL]CAPACITY_FULL (45101) (SQLExecute); [01000][MySQL]extra diagnostic (9999)"
    )
    with pytest.raises(pymysql.MySQLError) as caught:
        odbc.Cursor(raw, Mock()).execute("CALL sp_inference_reserve()")
    assert caught.value.args[0] == 45101


def test_unsigned_bigint_is_bound_without_rounding():
    raw = Mock()
    value = 2**64 - 1
    odbc.Cursor(raw, Mock()).execute("SELECT %s", (value,))
    raw.execute.assert_called_once_with("SELECT ?", (Decimal(value),))


def test_connection_string_uses_unquoted_numeric_port(monkeypatch):
    driver = Mock()
    monkeypatch.setattr(odbc.pyodbc, "connect", driver)
    params = dict(host="127.0.0.1", port=3307, database="ukus", user="root", password="abc;def")
    with_driver = odbc.connect(params, "MySQL Unicode", "SET time_zone='+00:00'", 5)
    driver.assert_called_once_with(
        "DRIVER={MySQL Unicode};SERVER={127.0.0.1};PORT=3307;DATABASE={ukus};UID={root};PWD={abc;def}",
        autocommit=True,
        timeout=5,
    )
    assert with_driver.open


def test_odbc_is_default_and_pymysql_can_be_selected(monkeypatch):
    from backend.db import connection_options

    monkeypatch.delenv("MYSQL_DRIVER", raising=False)
    assert connection_options()["driver"] == "odbc"

    monkeypatch.setenv("MYSQL_DRIVER", "pymysql")
    assert connection_options()["driver"] == "pymysql"
