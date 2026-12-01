"""GET /api/health: whether the app can reach MySQL and llama-server. Public (no session)."""

import httpx
import pymysql
from fastapi import APIRouter, Request

from . import db
from .config import env

router = APIRouter()


def database_status(request: Request) -> str:
    if not db.configured():
        return "not_configured"
    try:
        with request.app.state.pool.connection(connect_timeout=2) as conn, conn.cursor() as cur:
            cur.execute("SELECT 1 AS ok")
            return "ok" if cur.fetchone()["ok"] == 1 else "error"
    except (pymysql.MySQLError, OSError):
        return "error"


def llm_status() -> str:
    base = env("LLM_BASE_URL")
    if not base:
        return "not_configured"
    try:
        # llama-server is OpenAI compatible: GET {base}/models lists the loaded model.
        response = httpx.get(base.rstrip("/") + "/models", timeout=2.0)
        return "ok" if response.status_code == 200 else "error"
    except httpx.HTTPError:
        return "error"


@router.get("/api/health")
def health(request: Request):
    database, llm = database_status(request), llm_status()
    return {"ok": database == "ok" and llm == "ok", "database": database, "llm": llm}
