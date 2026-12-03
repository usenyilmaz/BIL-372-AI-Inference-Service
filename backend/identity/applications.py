"""Sağlayıcı başvuruları — sahibi: Anıl Serdar Ünal.

POST /api/auth/provider-application                 oturumsuz başvuru (giriş denemeleriyle aynı hız sınırı)
GET  /api/admin/provider-applications               bekleyen ve onaylanmış başvurular (platform yöneticisi)
POST /api/admin/provider-applications/{id}/approve  sağlayıcı hesabını açar
POST /api/admin/provider-applications/{id}/reject   başvuruyu siler; e-posta yeniden kullanılabilir

Başvuru, kapalı bir sağlayıcı hesabı ve provider_application tablosundaki 1:1 satırıdır (db/25_provider_application.sql);
durum karar zamanından türetilir. Başvuruda seçilen parola Argon2id özeti olarak hesapta saklanır; onaylanınca sağlayıcı
kendi parolasıyla girer, yönetici parolayı hiç görmez. Başvuru kimliği, açılacak sağlayıcının kimliğidir.
"""

import re
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field

from ..db import call
from .auth import Login, admin_email, db, hashes, platform_admin

router = APIRouter(prefix="/api")
URL = re.compile(r"^https?://[^/@?#\s]+(/\S*)?$")


class Application(Login):
    name: str = Field(min_length=1, max_length=120)
    password: str = Field(min_length=10, max_length=256)
    maxInstances: int = Field(default=2, gt=0, le=65535)
    endpointUrl: str | None = Field(default=None, max_length=2048)
    note: str | None = Field(default=None, max_length=500)


class ApplicationRow(BaseModel):
    id: int
    name: str
    email: str
    maxInstances: int
    endpointUrl: str | None
    note: str | None
    status: str
    createdAt: datetime


@router.post("/auth/provider-application", status_code=201)
def apply(body: Application, request: Request, conn=Depends(db)):
    request.app.state.identity_attempts.take(request.client.host if request.client else "local")
    email = body.email.strip()
    if email.casefold() == admin_email():
        raise HTTPException(409, "E-posta kullanımda.")
    url = (body.endpointUrl or "").strip().rstrip("/") or None
    if url and (not URL.match(url) or "?" in url):
        raise HTTPException(400, "Sunucu adresi http(s) olmalı; kullanıcı adı, parola ya da sorgu içeremez.")
    note = (body.note or "").strip() or None
    (provider_id,) = call(
        conn,
        "sp_provider_application_submit",
        (email, body.name.strip(), body.maxInstances, hashes.hash(body.password), url, note),
        out=1,
    )  # e-posta kullanımdaysa 45204 → 409
    return {"id": str(provider_id), "status": "pending"}


@router.get("/admin/provider-applications", response_model=list[ApplicationRow])
def list_applications(user=Depends(platform_admin), conn=Depends(db)):
    with conn.cursor() as cur:
        cur.execute(
            # Durum saklanmaz: karar zamanı boşsa başvuru bekliyor, doluysa onaylanmış (ret satırı siler).
            "SELECT p.provider_id AS id, p.name, a.email, p.max_instances AS maxInstances,"
            " e.endpoint_url AS endpointUrl, ap.note,"
            " IF(ap.decided_at IS NULL, 'pending', 'approved') AS status, ap.applied_at AS createdAt"
            " FROM provider_application ap"
            " JOIN provider p ON p.provider_id = ap.provider_id"
            " JOIN account a ON a.account_id = p.account_id"
            " LEFT JOIN provider_endpoint e ON e.provider_id = p.provider_id"
            " ORDER BY ap.decided_at IS NOT NULL, ap.applied_at DESC"
        )
        return list(cur.fetchall())


@router.post("/admin/provider-applications/{provider_id}/approve")
def approve(provider_id: int, user=Depends(platform_admin), conn=Depends(db)):
    call(conn, "sp_provider_application_decide", (provider_id, True))  # bekleyen değilse 45208 → 409
    return {"providerId": str(provider_id)}


@router.post("/admin/provider-applications/{provider_id}/reject", status_code=204)
def reject(provider_id: int, user=Depends(platform_admin), conn=Depends(db)):
    call(conn, "sp_provider_application_decide", (provider_id, False))
    return Response(status_code=204)


def install(app) -> None:
    app.include_router(router)
