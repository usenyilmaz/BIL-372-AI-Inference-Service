"""Running inference safely on small hardware (U4: C5 + A8).

Slots: llama-server serves at most `--parallel` requests at once (LLM_SLOTS, Pi'de 1–2). The app keeps the same
number of slots; when all are busy a new request is refused at once (503 llm_busy) instead of waiting in a queue.
This is on top of the provider's max_instances, which sp_inference_reserve enforces in the database.

Heartbeat: while a response streams, sp_inference_heartbeat runs every HEARTBEAT_SECONDS (30). If the database already
closed the request (stale, reaped) the stream stops.

Reaper: the app calls sp_inference_reap_stale(REAP_TIMEOUT_SECONDS) every REAP_INTERVAL_SECONDS (60), so requests of
a crashed process or a lost connection are closed even when MySQL's event_scheduler is off (ev_inference_reap_stale
does the same inside the database when it is on). REAP_INTERVAL_SECONDS=0 turns the app-side reaper off.
"""
import asyncio
import logging
import threading

import pymysql
from starlette.concurrency import run_in_threadpool

from .. import db
from ..config import env
from ..db import call

log = logging.getLogger("ukus")


def setting(name: str, default: str) -> float:
    return float(env(name, default))


class Slots:
    """A non-blocking counter: try_acquire() either takes a slot or says no."""

    def __init__(self, size: int):
        self.size = max(1, int(size))
        self.used = 0
        self._lock = threading.Lock()

    def try_acquire(self) -> bool:
        with self._lock:
            if self.used >= self.size:
                return False
            self.used += 1
            return True

    def release(self) -> None:
        with self._lock:
            self.used = max(0, self.used - 1)

    @property
    def available(self) -> int:
        return self.size - self.used


def slots_from_env() -> Slots:
    return Slots(int(setting("LLM_SLOTS", "2")))


def heartbeat(pool, request_id: int) -> bool:
    with pool.connection() as conn:
        (alive,) = call(conn, "sp_inference_heartbeat", (request_id,), out=1)
    return bool(alive)


async def keep_alive(pool, request_id: int, expired: asyncio.Event, interval: float | None = None) -> None:
    """Runs next to a stream; sets `expired` when the database no longer has the request running."""
    interval = interval if interval is not None else setting("HEARTBEAT_SECONDS", "30")
    while True:
        await asyncio.sleep(interval)
        try:
            alive = await run_in_threadpool(heartbeat, pool, request_id)
        except pymysql.MySQLError:
            log.warning("heartbeat failed for request %s", request_id, exc_info=True)
            continue                       # bir sonraki turda tekrar dener; zaman aşımı payı 10 kat
        if not alive:
            expired.set()
            return


def reap(pool, timeout: int) -> int:
    with pool.connection() as conn:
        (reaped,) = call(conn, "sp_inference_reap_stale", (timeout,), out=1)
    return int(reaped or 0)


async def reaper(pool, interval: float | None = None, timeout: int | None = None) -> None:
    interval = interval if interval is not None else setting("REAP_INTERVAL_SECONDS", "60")
    timeout = timeout if timeout is not None else int(setting("REAP_TIMEOUT_SECONDS", "300"))
    if interval <= 0:
        return
    while True:
        await asyncio.sleep(interval)
        if not db.configured():
            continue
        try:
            reaped = await run_in_threadpool(reap, pool, timeout)
            if reaped:
                log.info("closed %s stale inference request(s)", reaped)
        except (pymysql.MySQLError, OSError):
            log.warning("stale request cleanup failed", exc_info=True)
