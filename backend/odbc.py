"""MySQL Connector/ODBC adapter for UKUŞ's dictionary cursors and transaction API."""

import re
from decimal import Decimal

import pymysql
import pyodbc


def _call(operation, *args, **kwargs):
    try:
        return operation(*args, **kwargs)
    except pyodbc.Error as exc:
        state = str(exc.args[0]) if exc.args else ""
        message = str(exc.args[1]) if len(exc.args) > 1 else str(exc)
        # ODBC appends the native error number before the ODBC function name.
        native = re.search(r"\((-?\d+)\)(?=\s+\(SQL\w+\)|;\s*\[[A-Z0-9]{5}\]|\s*$)", message)
        code = int(native[1]) if native else 0
        if not code and (state.startswith("08") or state in {"IM002", "IM003", "HYT00", "HYT01"}):
            code = 2003
        raise pymysql.err.OperationalError(code, message) from exc


def _statement(sql):
    # Keep the format-parameter convention used by existing MySQL queries.
    return re.sub(r"%%|%s", lambda part: "%" if part[0] == "%%" else "?", sql)


def _parameters(args):
    # pyodbc binds Python ints as signed BIGINT. MySQL IDs can use all 64 bits.
    return tuple(Decimal(value) if isinstance(value, int) and value >= 2**63 else value for value in args)


def _quoted(value):
    return "{" + str(value).replace("}", "}}") + "}"


class Cursor:
    def __init__(self, raw, connection):
        self.raw = raw
        self.connection = connection

    def __enter__(self):
        return self

    def __exit__(self, *_exc):
        _call(self.raw.close)

    @property
    def rowcount(self):
        return self.raw.rowcount

    @property
    def lastrowid(self):
        with self.connection.cursor() as cursor:
            cursor.execute("SELECT LAST_INSERT_ID() AS id")
            return cursor.fetchone()["id"]

    def execute(self, sql, args=None):
        if args is None:
            _call(self.raw.execute, sql)
        else:
            _call(self.raw.execute, _statement(sql), _parameters(args))
        return self.rowcount

    def executemany(self, sql, rows):
        _call(self.raw.executemany, _statement(sql), [_parameters(row) for row in rows])
        return self.rowcount

    def _dict(self, row):
        return {column[0]: value for column, value in zip(self.raw.description, row, strict=True)}

    def fetchone(self):
        row = _call(self.raw.fetchone)
        return None if row is None else self._dict(row)

    def fetchall(self):
        return [self._dict(row) for row in _call(self.raw.fetchall)]

    def nextset(self):
        return _call(self.raw.nextset)


class Connection:
    def __init__(self, raw):
        self.raw = raw
        self.open = True
        self._transaction = False

    def cursor(self):
        return Cursor(_call(self.raw.cursor), self)

    def _execute(self, statement):
        with self.cursor() as cursor:
            cursor.execute(statement)

    def ping(self, reconnect=False):
        with self.cursor() as cursor:
            cursor.execute("SELECT 1")
            cursor.fetchone()

    def get_autocommit(self):
        return self.raw.autocommit and not self._transaction

    def begin(self):
        self._execute("START TRANSACTION")
        self._transaction = True

    def commit(self):
        self._execute("COMMIT")
        self._transaction = False

    def rollback(self):
        self._execute("ROLLBACK")
        self._transaction = False

    def close(self):
        self.open = False
        _call(self.raw.close)


def connect(params, driver, init_command, timeout):
    fields = {
        "DRIVER": driver,
        "SERVER": params["host"],
        "PORT": params["port"],
        "DATABASE": params["database"],
        "UID": params["user"],
        "PWD": params["password"],
    }
    attributes = ";".join(f"{key}={value if key == 'PORT' else _quoted(value)}" for key, value in fields.items())
    conn = Connection(_call(pyodbc.connect, attributes, autocommit=True, timeout=timeout))
    try:
        conn._execute(init_command)
    except BaseException:
        conn.close()
        raise
    return conn
