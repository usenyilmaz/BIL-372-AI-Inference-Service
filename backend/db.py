"""Shared MySQL connection pool (PyMySQL or Connector/ODBC).

Every connection uses UTC and the strict sql_mode required by db/00_database.sql, autocommit is on
(stored procedures open their own transactions and reject a call from inside an open one with 1568),
and rows come back as dicts.

Usage in a route:

    from fastapi import Depends
    from backend.db import connection

    @router.get("/api/example")
    def example(conn=Depends(connection)):
        with conn.cursor() as cur:
            cur.execute("SELECT 1 AS one WHERE %s = %s", (1, 1))
            return cur.fetchone()

Values are always passed as parameters (%s), never formatted into the SQL text.
"""

import os
import queue
import threading
from contextlib import contextmanager

import pymysql
from fastapi import Request

from .config import env

SQL_MODE = (
    "ONLY_FULL_GROUP_BY,STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,"
    "ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION"
)
INIT_COMMAND = f"SET SESSION time_zone='+00:00', sql_mode='{SQL_MODE}'"
LOST = {2003, 2006, 2013, 2055}  # cannot connect / server gone / lost connection


def errno(exc: Exception) -> int | None:
    """MySQL error number. Error packets carry an unsigned 16-bit code; SIGNAL codes above 32767 may decode negative."""
    code = exc.args[0] if exc.args and isinstance(exc.args[0], int) else None
    return None if code is None else code % 65536


def settings() -> dict:
    """Connection settings, read at connect time so tests can point the app at another schema."""
    return dict(
        host=env("MYSQL_HOST", "127.0.0.1"),
        port=int(env("MYSQL_PORT", "3306")),
        database=env("MYSQL_DATABASE", "ukus"),
        user=env("MYSQL_USER", "ukus_app"),
        password=os.environ.get("MYSQL_PWD", ""),
    )


def connection_options() -> dict:
    return {
        **settings(),
        "driver": env("MYSQL_DRIVER", "pymysql").lower(),
        "odbc_driver": env("MYSQL_ODBC_DRIVER", "MySQL ODBC 8.4 Unicode Driver"),
    }


def open_connection(params: dict, connect_timeout: int = 5):
    driver = params["driver"]
    credentials = {name: params[name] for name in ("host", "port", "database", "user", "password")}
    if driver == "odbc":
        from . import odbc

        return odbc.connect(credentials, params["odbc_driver"], INIT_COMMAND, connect_timeout)
    if driver != "pymysql":
        raise ValueError("MYSQL_DRIVER must be pymysql or odbc")
    return pymysql.connect(
        **credentials,
        autocommit=True,
        charset="utf8mb4",
        cursorclass=pymysql.cursors.DictCursor,
        init_command=INIT_COMMAND,
        connect_timeout=connect_timeout,
    )


def configured() -> bool:
    """True once any connection setting is given (environment or .env)."""
    return any(name in os.environ for name in ("MYSQL_PWD", "MYSQL_USER", "MYSQL_DATABASE"))


class Pool:
    """A small LIFO pool. Connections are checked with ping() before reuse and dropped on errors."""

    def __init__(self, size: int | None = None):
        self.size = size or int(env("MYSQL_POOL_SIZE", "8"))
        self._idle: queue.LifoQueue = queue.LifoQueue()
        self._lock = threading.Lock()
        self._key = None

    def _open(self, params: dict, connect_timeout: int):
        return open_connection(params, connect_timeout)

    def _take(self, params: dict):
        key = tuple(sorted(params.items()))
        with self._lock:
            if key != self._key:  # settings changed (tests): forget connections to the old target
                self.close()
                self._key = key
        while True:
            try:
                conn = self._idle.get_nowait()
            except queue.Empty:
                return None
            try:
                conn.ping(reconnect=False)
                return conn
            except pymysql.MySQLError:
                conn.close()

    def _give_back(self, conn) -> None:
        if not conn.open:
            return
        if conn.get_autocommit() is not True:
            conn.close()
            return
        if self._idle.qsize() >= self.size:
            conn.close()
        else:
            self._idle.put(conn)

    @contextmanager
    def connection(self, connect_timeout: int = 5):
        params = connection_options()
        conn = self._take(params) or self._open(params, connect_timeout)
        try:
            yield conn
        except pymysql.MySQLError as exc:
            if errno(exc) in LOST:
                conn.close()
            elif conn.open:
                try:
                    conn.rollback()
                except pymysql.MySQLError:
                    conn.close()
            raise
        except BaseException:
            if conn.open:
                try:
                    conn.rollback()  # no-op unless the caller started a transaction
                except pymysql.MySQLError:
                    conn.close()
            raise
        finally:
            if conn.open:
                self._give_back(conn)

    def close(self) -> None:
        while True:
            try:
                self._idle.get_nowait().close()
            except queue.Empty:
                return
            except pymysql.MySQLError:
                pass


def connection(request: Request):
    """FastAPI dependency: one pooled connection per request."""
    with request.app.state.pool.connection() as conn:
        yield conn


def call(conn, procedure: str, args: tuple = (), out: int = 0) -> tuple:
    """CALL a procedure with `out` trailing OUT parameters and return the OUT values in order.

    PyMySQL has no OUT-parameter API, so OUT values go through session variables (@_out1, ...).
    `procedure` must be a literal name from our own code, never user input.
    """
    if not procedure.replace("_", "").isalnum():
        raise ValueError("invalid procedure name")
    names = [f"@_out{i}" for i in range(1, out + 1)]
    placeholders = ", ".join(["%s"] * len(args) + names)
    with conn.cursor() as cur:
        cur.execute(f"CALL {procedure}({placeholders})", args)
        while cur.nextset():
            pass
        if not names:
            return ()
        cur.execute("SELECT " + ", ".join(f"{n} AS `{i}`" for i, n in enumerate(names)))
        row = cur.fetchone()
        return tuple(row[str(i)] for i in range(len(names)))
