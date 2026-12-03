"""Anıl's FastAPI router. Y2 can supply its pool via app.state.identity_connection()."""

import hashlib
import hmac
import os
import secrets
import time
from collections import deque
from contextlib import contextmanager
from threading import Lock
from typing import Literal

import pymysql
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import JSONResponse
from itsdangerous import BadSignature, URLSafeTimedSerializer
from pydantic import BaseModel, ConfigDict, Field
from starlette.concurrency import run_in_threadpool

from . import queries

router = APIRouter(prefix="/api")
hashes = PasswordHasher()
dummy_hash = hashes.hash(secrets.token_urlsafe(32))
COOKIE = "ukus_session"
EXPIRES = 8 * 3600


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Login(Body):
    email: str = Field(min_length=3, max_length=254, pattern=r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
    password: str = Field(min_length=1, max_length=256)


class Signup(Login):
    kind: Literal["individual", "organization"]
    fullName: str = Field(min_length=1, max_length=160)
    organizationName: str | None = Field(default=None, max_length=160)
    password: str = Field(min_length=10, max_length=256)


class Account(BaseModel):
    kind: Literal["individual", "organization", "provider", "admin"]
    id: str
    customerId: str | None = None
    name: str
    email: str
    role: str | None = None
    mustChangePassword: bool = False


@contextmanager
def connect():
    conn = pymysql.connect(
        host=os.environ.get("MYSQL_HOST", "127.0.0.1"),
        port=int(os.environ.get("MYSQL_PORT", 3306)),
        database=os.environ.get("MYSQL_DATABASE", "ukus"),
        user=os.environ.get("MYSQL_USER", "ukus_app"),
        password=os.environ["MYSQL_PWD"],
        autocommit=True,
        charset="utf8mb4",
        cursorclass=pymysql.cursors.DictCursor,
        init_command="SET SESSION time_zone='+00:00', sql_mode='ONLY_FULL_GROUP_BY,STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION'",
    )
    try:
        yield conn
    finally:
        conn.close()


def db(request: Request):
    with getattr(request.app.state, "identity_connection", connect)() as conn:
        yield conn


def one(conn, sql, args=None):
    with conn.cursor() as cur:
        cur.execute(sql, args)
        return cur.fetchone()


def run(conn, sql, args=None):
    with conn.cursor() as cur:
        cur.execute(sql, args)
        return cur.lastrowid


def verify(digest, password):
    try:
        return hashes.verify(digest or dummy_hash, password) and bool(digest)
    except (VerificationError, InvalidHashError):
        return False


def admin_email():
    return os.getenv("ADMIN_EMAIL", "").strip().casefold()


def row_by_id(conn, kind, ident):
    if kind == "admin":
        if ident != 0 or not admin_email() or not os.getenv("ADMIN_PASSWORD_HASH"):
            return None
        return dict(
            id=0,
            name="Platform yöneticisi",
            email=admin_email(),
            password_hash=os.environ["ADMIN_PASSWORD_HASH"],
            disabled_at=None,
        )
    # Giriş bilgileri hesabın kendisindedir (account); ad, kurum ve rol alt tablodan gelir.
    login = "a.email, a.password_hash, a.disabled_at, a.must_change_password mustChangePassword"
    queries = {
        "individual": f"""SELECT i.customer_id id, i.customer_id customerId, i.full_name name, {login}
            FROM individual_user i JOIN account a ON a.account_id = i.account_id WHERE i.customer_id=%s""",
        "organization": f"""SELECT u.user_id id, u.organization_id customerId, u.full_name name, u.role, {login}
            FROM org_user u JOIN account a ON a.account_id = u.account_id WHERE u.user_id=%s""",
        "provider": f"""SELECT p.provider_id id, p.name, {login}
            FROM provider p JOIN account a ON a.account_id = p.account_id WHERE p.provider_id=%s""",
    }
    return one(conn, queries[kind], (ident,)) if kind in queries else None


def public(kind, row):
    return Account(
        kind=kind,
        id=str(row["id"]),
        name=row["name"],
        email=row["email"],
        role=row.get("role"),
        customerId=str(row["customerId"]) if row.get("customerId") else None,
        mustChangePassword=bool(row.get("mustChangePassword")),
    )


def secret():
    key = os.environ.get("SESSION_SECRET", "")
    if len(key) < 32:
        raise RuntimeError("SESSION_SECRET requires at least 32 characters")
    return key


def stamp(row):
    return hmac.new(secret().encode(), (row["password_hash"] or "").encode(), hashlib.sha256).hexdigest()


# Sitenin başka bir kökenden (GitHub Pages) açıldığı durumda oturum çerez yerine bu başlıkla taşınır: tarayıcılar
# üçüncü taraf çerezleri engeller. Değer çerezle aynı imzalı jetondur; aynı süre ve aynı geçersiz kılma kuralları geçer.
# GEÇİCİ: kalıcı sunucu kurulana kadar (Pages → tünel/geliştirici sunucusu). Ayrıntı: backend/cors.py.
SESSION_HEADER = "X-UKUS-Session"


def session_token(request) -> str:
    return request.cookies.get(COOKIE) or request.headers.get(SESSION_HEADER, "")


def issue_cookie(response, kind, row):
    token = URLSafeTimedSerializer(secret(), salt=COOKIE).dumps([kind, row["id"], stamp(row)])
    response.headers[SESSION_HEADER] = token
    response.set_cookie(
        COOKIE,
        token,
        max_age=EXPIRES,
        httponly=True,
        samesite="lax",
        secure=os.getenv("SESSION_COOKIE_SECURE", "0") == "1",
        path="/",
    )


def session_account(request, conn):
    try:
        kind, ident, marker = URLSafeTimedSerializer(secret(), salt=COOKIE).loads(
            session_token(request), max_age=EXPIRES
        )
    except (BadSignature, ValueError, TypeError):
        raise HTTPException(401, "Giriş yapın.") from None
    row = row_by_id(conn, kind, ident)
    if not row or not row["password_hash"] or row["disabled_at"] or not hmac.compare_digest(stamp(row), marker):
        raise HTTPException(401, "Oturum sona erdi.")
    account = public(kind, row)
    if account.mustChangePassword and request.url.path not in (
        "/api/auth/me",
        "/api/account/password",
        "/api/auth/logout",
    ):
        raise HTTPException(403, "Geçici parolanızı değiştirin.")
    return account


def current_user(request: Request) -> Account:
    return request.state.identity_user


def org_admin(user=Depends(current_user)):
    if user.kind != "organization" or user.role != "admin":
        raise HTTPException(403, "Organizasyon yöneticisi yetkisi gerekli.")
    return user


def platform_admin(user=Depends(current_user)):
    if user.kind != "admin":
        raise HTTPException(403, "Platform yöneticisi yetkisi gerekli.")
    return user


class LoginAttempts:
    """Five attempts per peer per minute, before any expensive password check."""

    def __init__(self):
        self.lock = Lock()
        self.attempts = {}

    def take(self, peer):
        now = time.monotonic()
        with self.lock:
            if len(self.attempts) >= 4096:
                self.attempts = {k: v for k, v in self.attempts.items() if v[-1] > now - 60}
                if peer not in self.attempts and len(self.attempts) >= 4096:
                    raise HTTPException(429, "Bir dakika sonra tekrar deneyin.")
            times = self.attempts.setdefault(peer, deque())
            while times and times[0] <= now - 60:
                times.popleft()
            if len(times) >= 5:
                raise HTTPException(429, "Bir dakika sonra tekrar deneyin.")
            times.append(now)


@router.post("/auth/signup", status_code=201)
def signup(body: Signup, conn=Depends(db)):
    if body.email.casefold() == admin_email():
        raise HTTPException(409, "E-posta kullanımda.")
    key = "uk_" + secrets.token_urlsafe(32)
    args = [body.email, body.fullName.strip()]
    if body.kind == "organization":
        if not (body.organizationName or "").strip():
            raise HTTPException(422, "Organizasyon adı gerekli.")
        args.append(body.organizationName.strip())
    args.extend([hashes.hash(body.password), hashlib.sha256(key.encode()).hexdigest(), key[-4:]])
    call = (
        "CALL sp_signup_organization(%s,%s,%s,%s,%s,%s)"
        if body.kind == "organization"
        else "CALL sp_signup_individual(%s,%s,%s,%s,%s)"
    )
    ids = one(conn, call, args)
    return {"customerId": str(ids["customerId"]), "projectId": str(ids["projectId"]), "apiKey": key}


@router.post("/auth/login", response_model=Account)
def login(body: Login, request: Request, response: Response, conn=Depends(db)):
    request.app.state.identity_attempts.take(request.client.host if request.client else "local")
    if admin_email() and body.email.casefold() == admin_email():
        kind, ident = "admin", 0
        row = row_by_id(conn, kind, ident)
    else:
        result = queries.find_login(conn, body.email)
        kind, ident = (result["kind"], result["id"]) if result else (None, None)
        row = row_by_id(conn, kind, ident)
    if not verify(row["password_hash"] if row else None, body.password) or row["disabled_at"]:
        raise HTTPException(401, "E-posta veya parola hatalı.")
    if kind != "admin":
        queries.record_account_event(conn, kind, ident, "login")
    issue_cookie(response, kind, row)
    return public(kind, row)


@router.post("/auth/logout", status_code=204)
def logout(response: Response):
    response.delete_cookie(COOKIE, path="/")


@router.get("/auth/me", response_model=Account)
def me(user=Depends(current_user)):
    return user


def install(app):
    """Mount on Y2's FastAPI app. Set app.state.identity_connection to the shared pool adapter."""
    secret()
    app.state.identity_attempts = LoginAttempts()
    app.include_router(router)
    from .org import router as org_router

    app.include_router(org_router)
    from .profile import router as profile_router

    app.include_router(profile_router)

    @app.middleware("http")
    async def browser_boundary(request, call_next):
        path = request.url.path
        if path.startswith("/api/"):
            if request.method not in ("GET", "HEAD", "OPTIONS") and request.headers.get("x-ukus-request") != "1":
                return JSONResponse({"error": "forbidden", "code": 403, "message": "İstek doğrulanamadı."}, 403)
            public = (
                "/api/health",
                "/api/auth/login",
                "/api/auth/signup",
                "/api/auth/logout",
                "/api/auth/provider-application",
            )
            if path not in public:
                if not session_token(request):
                    return JSONResponse({"error": "unauthorized", "code": 401, "message": "Giriş yapın."}, 401)

                def authenticate():
                    with getattr(app.state, "identity_connection", connect)() as conn:
                        return session_account(request, conn)

                try:
                    request.state.identity_user = await run_in_threadpool(authenticate)
                except HTTPException as exc:
                    return await http_error(request, exc)
                except pymysql.MySQLError as exc:
                    return await mysql_error(request, exc)
        result = await call_next(request)
        if path.startswith("/api/"):
            result.headers["Cache-Control"] = "no-store"
        return result

    @app.exception_handler(HTTPException)
    async def http_error(request, exc):
        return JSONResponse({"error": "request_error", "code": exc.status_code, "message": exc.detail}, exc.status_code)

    @app.exception_handler(pymysql.MySQLError)
    async def mysql_error(request, exc):
        # MySQL error packets use uint16; PyMySQL can decode SIGNAL codes as signed.
        code = exc.args[0] % 65536 if exc.args and isinstance(exc.args[0], int) else 500
        status = {
            1062: 409,
            1452: 404,
            3819: 400,
            45201: 400,
            45204: 409,
            45205: 503,
            45206: 404,
            45207: 409,
            45208: 409,
            1213: 409,
        }.get(code, 500)
        message = {
            409: "Kayıt çakışması.",
            404: "Kayıt bulunamadı.",
            400: "Geçersiz değer.",
            503: "Tekrar deneyin.",
        }.get(status, "Veritabanı işlemi tamamlanamadı.")
        return JSONResponse({"error": "database_error", "code": code, "message": message}, status)
