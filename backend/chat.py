"""Private, opt-in history of successful turns. An account owns its own encryption scope."""
import asyncio
import logging
from dataclasses import dataclass
from uuid import uuid4

import pymysql
from fastapi import APIRouter, Depends, HTTPException
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

from . import db, secretbox, session
from .catalog import scope

router = APIRouter(prefix="/api/chat", tags=["chat"])
LIVE = "m.created_at > UTC_TIMESTAMP(6) - INTERVAL a.chat_retention_days DAY"


class Policy(BaseModel):
    enabled: bool
    retentionDays: int = Field(ge=1, le=365)


def owner(conn, user):
    session.customer_id(user)
    sql = ("SELECT account_id FROM individual_user WHERE customer_id=%s" if user.kind == "individual"
           else "SELECT account_id FROM org_user WHERE user_id=%s")
    return scope.one(conn, sql, (user.id,))["account_id"]


@router.get("/settings", response_model=Policy)
def settings(user=Depends(session.current_user), conn=Depends(db.connection)):
    return scope.one(conn, "SELECT chat_enabled AS enabled, chat_retention_days AS retentionDays "
                     "FROM account WHERE account_id=%s", (owner(conn, user),))


@router.put("/settings", response_model=Policy)
def update_settings(body: Policy, user=Depends(session.current_user), conn=Depends(db.connection)):
    aid = owner(conn, user)
    conn.begin()
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT account_id FROM account WHERE account_id=%s FOR UPDATE", (aid,))
            cur.execute("DELETE m FROM chat_message m JOIN account a USING(account_id) WHERE m.account_id=%s "
                        "AND m.created_at <= UTC_TIMESTAMP(6) - INTERVAL LEAST(%s,a.chat_retention_days) DAY",
                        (aid, body.retentionDays))
            cur.execute("UPDATE account SET chat_enabled=%s, chat_retention_days=%s, chat_revision=chat_revision+1 "
                        "WHERE account_id=%s", (body.enabled, body.retentionDays, aid))
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    return body


@dataclass(frozen=True)
class Recording:
    owner: int
    project: int
    session: str
    revision: int


def intent(pool, request_id, session_id=None):
    # Derive ownership from the reserved request, including for bearer API keys.
    with pool.connection() as conn:
        row = scope.one(conn, """
            SELECT a.account_id, a.chat_revision, k.project_id FROM inference_request r
            JOIN api_key k USING(key_id) JOIN project p ON p.project_id=k.project_id
            LEFT JOIN individual_user i ON i.customer_id=p.customer_id
            LEFT JOIN api_key_owner o ON o.key_id=k.key_id
            LEFT JOIN org_user u ON u.user_id=o.owner_user_id AND u.organization_id=p.customer_id
            JOIN account a ON a.account_id=COALESCE(i.account_id,u.account_id)
            WHERE r.request_id=%s AND a.chat_enabled AND a.disabled_at IS NULL
        """, (request_id,))
    if row:
        return Recording(row["account_id"], row["project_id"], session_id or uuid4().hex, row["chat_revision"])


def crypt_args(rec, rid, role):
    return f"chat-account:{rec.owner}", f"{rec.project}:{rec.session}:{rid}:{role}"


def save(pool, rec, rid, prompt, reply):
    with pool.connection() as conn:
        conn.begin()
        try:
            with conn.cursor() as cur:
                cur.execute("SELECT account_id FROM account WHERE account_id=%s AND chat_enabled "
                            "AND disabled_at IS NULL AND chat_revision=%s FOR UPDATE", (rec.owner, rec.revision))
                consent = cur.fetchone()
                if consent:
                    cur.execute("SELECT project_id FROM chat_session WHERE account_id=%s AND session_id=%s",
                                (rec.owner, rec.session))
                    existing = cur.fetchone()
                    if existing and existing["project_id"] != rec.project:
                        raise ValueError("Oturum farklı bir projeye ait.")
                    if not existing:
                        cur.execute("INSERT INTO chat_session(account_id,session_id,project_id) VALUES(%s,%s,%s)",
                                    (rec.owner, rec.session, rec.project))
                    for role, text in (("user", prompt), ("assistant", reply)):
                        ciphertext = secretbox.encrypt(text, *crypt_args(rec, rid, role))
                        cur.execute("INSERT INTO chat_message(request_id,role,account_id,session_id,content_encrypted) "
                                    "VALUES(%s,%s,%s,%s,%s)", (rid, role, rec.owner, rec.session, ciphertext))
            conn.commit()
            return bool(consent)
        except Exception:
            conn.rollback()
            raise


@router.get("/sessions")
def sessions(projectId: int, user=Depends(session.current_user), conn=Depends(db.connection)):
    pid = scope.project(conn, user, projectId)
    aid = owner(conn, user)
    with conn.cursor() as cur:
        cur.execute("SELECT s.session_id AS id, MAX(m.created_at) AS updatedAt FROM chat_session s "
                    "JOIN chat_message m USING(account_id,session_id) JOIN account a USING(account_id) "
                    "WHERE s.account_id=%s AND s.project_id=%s AND " + LIVE +
                    " GROUP BY s.session_id ORDER BY updatedAt DESC, id", (aid,pid))
        return cur.fetchall()


def own_session(conn, user, sid):
    aid = owner(conn, user)
    row = scope.one(conn, "SELECT project_id FROM chat_session WHERE session_id=%s AND account_id=%s", (sid,aid))
    if not row:
        raise HTTPException(404, "Oturum bulunamadı.")
    return Recording(aid, scope.project(conn,user,row["project_id"]), sid, 0)


@router.get("/sessions/{sid}")
def messages(sid: str, user=Depends(session.current_user), conn=Depends(db.connection)):
    rec = own_session(conn,user,sid)
    with conn.cursor() as cur:
        cur.execute("SELECT m.role,m.content_encrypted,m.request_id,r.input_tokens,r.output_tokens,p.model_id "
                    "FROM chat_message m JOIN account a USING(account_id) JOIN inference_request r USING(request_id) "
                    "JOIN model_price p ON p.price_id=r.price_id WHERE m.account_id=%s AND m.session_id=%s AND "
                    + LIVE + " ORDER BY m.request_id,m.role", (rec.owner,sid))
        return [dict(role=r["role"], content=secretbox.decrypt(r["content_encrypted"],
                     *crypt_args(rec,r["request_id"],r["role"])), model=str(r["model_id"]),
                     requestId=str(r["request_id"]), input=r["input_tokens"], output=r["output_tokens"])
                for r in cur.fetchall()]


@router.delete("/sessions/{sid}", status_code=204)
def delete_session(sid: str, user=Depends(session.current_user), conn=Depends(db.connection)):
    rec = own_session(conn,user,sid)
    conn.begin()
    try:
        with conn.cursor() as cur:
            cur.execute("UPDATE account SET chat_revision=chat_revision+1 WHERE account_id=%s", (rec.owner,))
            cur.execute("DELETE FROM chat_session WHERE account_id=%s AND session_id=%s", (rec.owner,sid))
        conn.commit()
    except Exception:
        conn.rollback()
        raise


def purge(pool):
    with pool.connection() as conn, conn.cursor() as cur:
        cur.execute("DELETE m FROM chat_message m JOIN account a USING(account_id) WHERE NOT (" + LIVE + ")")
        cur.execute("DELETE s FROM chat_session s LEFT JOIN chat_message m USING(account_id,session_id) "
                    "WHERE m.request_id IS NULL")


async def cleanup(pool):
    while True:
        if db.configured():
            try:
                await run_in_threadpool(purge,pool)
            except pymysql.MySQLError:
                logging.getLogger("ukus").warning("Sohbet saklama süresi temizliği ertelendi.")
        await asyncio.sleep(3600)


def install(app):
    app.include_router(router)
    app.state.background.append(lambda: cleanup(app.state.pool))
