"""Sağlayıcı paneli (U6, B6). Yalnızca sağlayıcı hesabıyla; sağlayıcı oturumdan gelir, istekten değil.

GET   /api/provider                             profil: ad, e-posta, kapasite (max_instances), çalışan istek sayısı
PATCH /api/provider                             kapasite (sp_provider_set_limit; aktif sayının altına inemez → 409)
GET   /api/provider/models                      kendi modelleri (yayında olmayanlar da) ve çalışan istekleri
POST  /api/provider/models                      yeni model + ilk fiyat dönemi (sp_ai_model_add)
GET   /api/provider/models/{id}/prices          modelin bütün fiyat dönemleri
POST  /api/provider/models/{id}/prices          yeni fiyat dönemi; geçmiş tarih reddedilir
PATCH /api/provider/models/{id}                 yayından kaldır / yayına al
GET   /api/provider/stats?period=YYYY-MM        model bazında toplu kullanım ve gelir; müşteri bilgisi yok
PUT   /api/provider/endpoint                    kendi model sunucusu (OpenAI uyumlu adres + isteğe bağlı anahtar); null: kaldır
POST  /api/provider/endpoint/test               sunucu yoklaması: cevap veriyor mu (istekler buna göre oraya ya da yedeğe gider)

Başka sağlayıcının modeli 404 döner (karar: var olduğu belli olmaz; sprint belgesindeki U6 kabul ölçütü buna göre).
Ad ve parola değişikliği Anıl'ın hesap uçlarındadır (backend/identity/profile.py).
"""

import re
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from .. import secretbox, session
from ..db import call, connection
from ..inference import llm
from . import queries
from .routes import Amount, PricePeriod, rows
from .scope import one

router = APIRouter(prefix="/api/provider", tags=["provider"])

Price = Annotated[Decimal, Field(ge=0, max_digits=18, decimal_places=8)]
Period = Annotated[str, StringConstraints(pattern=r"^\d{4}-(0[1-9]|1[0-2])$")]
ISTANBUL = timezone(timedelta(hours=3))  # Türkiye 2016'dan beri sabit UTC+03:00 (51_rules_billing.sql ile aynı)


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Capacity(Body):
    maxInstances: int = Field(gt=0, le=100000)


class NewModel(Body):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    inputPrice: Price
    outputPrice: Price
    cacheHitPrice: Price
    contextLength: int = Field(default=8192, ge=512, le=10_000_000)  # bağlam penceresi (token, #52)


class NewPrice(Body):
    inputPrice: Price
    outputPrice: Price
    cacheHitPrice: Price
    validFrom: datetime  # saat dilimi verilmezse UTC kabul edilir


class Activity(Body):
    isActive: bool


class Profile(BaseModel):
    id: int
    name: str
    email: str
    maxInstances: int
    running: int
    endpointUrl: str | None = None
    hasEndpointKey: bool = False


class Endpoint(Body):
    """endpointUrl: OpenAI uyumlu taban adres (…/v1); null kaldırır. apiKey: null eskisini korur, "" siler.

    Anahtar veritabanına AES-256-GCM ile şifreli yazılır (backend/secretbox.py, db/24_provider_endpoint.sql).
    Hiçbir cevapta geri döndürülmez; Profile yalnızca hasEndpointKey verir."""

    endpointUrl: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2048)] | None
    apiKey: Annotated[str, StringConstraints(strip_whitespace=True, max_length=512)] | None = None


class ProviderModel(BaseModel):
    id: int
    name: str
    isActive: bool
    contextLength: int
    running: int


class ModelStats(BaseModel):
    modelId: int
    modelName: str
    isActive: bool
    requests: int
    success: int
    errors: int
    cancelled: int
    running: int
    successRate: Amount | None
    inputTokens: int
    outputTokens: int
    cacheHitTokens: int
    revenue: Amount


def provider(user=Depends(session.current_user)):
    if user.kind != "provider":
        raise HTTPException(403, "Bu işlem sağlayıcı hesabı gerektirir.")
    return user


def provider_id(user) -> int:
    return int(user.id)


def own_model(conn, user, model_id: int) -> None:
    if not one(
        conn, "SELECT 1 AS ok FROM ai_model WHERE model_id = %s AND provider_id = %s", (model_id, provider_id(user))
    ):
        raise HTTPException(404, "Model bulunamadı.")


RUNNING = (
    "(SELECT COUNT(*) FROM inference_request r JOIN model_price mp ON mp.price_id = r.price_id"
    " WHERE r.status = 'running' AND mp.model_id = m.model_id)"
)


@router.get("", response_model=Profile)
def profile(user=Depends(provider), conn=Depends(connection)):
    return one(
        conn,
        "SELECT p.provider_id AS id, p.name, a.email, p.max_instances AS maxInstances,"
        " (SELECT COUNT(*) FROM inference_request r JOIN model_price mp ON mp.price_id = r.price_id"
        "  JOIN ai_model m ON m.model_id = mp.model_id WHERE r.status = 'running' AND m.provider_id = p.provider_id) AS running,"
        " e.endpoint_url AS endpointUrl, COALESCE(e.endpoint_key_encrypted IS NOT NULL, FALSE) AS hasEndpointKey"
        " FROM provider p JOIN account a ON a.account_id = p.account_id"
        " LEFT JOIN provider_endpoint e ON e.provider_id = p.provider_id"
        " WHERE p.provider_id = %s",
        (provider_id(user),),
    )


@router.patch("", response_model=Profile)
def set_capacity(body: Capacity, user=Depends(provider), conn=Depends(connection)):
    call(conn, "sp_provider_set_limit", (provider_id(user), body.maxInstances))
    return profile(user, conn)


@router.get("/models", response_model=list[ProviderModel])
def models(user=Depends(provider), conn=Depends(connection)):
    return rows(
        conn,
        f"SELECT m.model_id AS id, m.name, m.is_active AS isActive, m.context_length AS contextLength, {RUNNING} AS running"
        " FROM ai_model m WHERE m.provider_id = %s ORDER BY m.name",
        (provider_id(user),),
    )


@router.post("/models", status_code=201)
def add_model(body: NewModel, user=Depends(provider), conn=Depends(connection)):
    model_id, price_id = call(
        conn,
        "sp_ai_model_add_context",
        (body.contextLength, provider_id(user), body.name, body.inputPrice, body.outputPrice, body.cacheHitPrice),
        out=2,
    )
    return {"id": int(model_id), "priceId": int(price_id), "name": body.name, "contextLength": body.contextLength}


@router.get("/models/{model_id}/prices", response_model=list[PricePeriod])
def prices(model_id: int, user=Depends(provider), conn=Depends(connection)):
    own_model(conn, user, model_id)
    return rows(
        conn,
        "SELECT price_id AS id, input_price AS inputPrice, output_price AS outputPrice,"
        " cache_hit_price AS cacheHitPrice, valid_from AS validFrom"
        " FROM model_price WHERE model_id = %s ORDER BY valid_from",
        (model_id,),
    )


@router.post("/models/{model_id}/prices", status_code=201)
def add_price(model_id: int, body: NewPrice, user=Depends(provider), conn=Depends(connection)):
    valid_from = (
        body.validFrom
        if body.validFrom.tzinfo is None
        else body.validFrom.astimezone(timezone.utc).replace(tzinfo=None)
    )
    if valid_from <= datetime.now(timezone.utc).replace(tzinfo=None):
        raise HTTPException(400, "Fiyat dönemi gelecekte başlamalı; geçmiş dönemler değiştirilemez.")
    price_id = queries.insert_price(
        conn, provider_id(user), model_id, body.inputPrice, body.outputPrice, body.cacheHitPrice, valid_from
    )
    if price_id is None:
        raise HTTPException(404, "Model bulunamadı.")
    return {"id": int(price_id), "modelId": model_id, "validFrom": valid_from}


@router.patch("/models/{model_id}", response_model=ProviderModel)
def set_active(model_id: int, body: Activity, user=Depends(provider), conn=Depends(connection)):
    if not queries.set_model_active(conn, provider_id(user), model_id, body.isActive):
        raise HTTPException(404, "Model bulunamadı.")
    return one(
        conn,
        f"SELECT m.model_id AS id, m.name, m.is_active AS isActive, m.context_length AS contextLength, {RUNNING} AS running"
        " FROM ai_model m WHERE m.model_id = %s AND m.provider_id = %s",
        (model_id, provider_id(user)),
    )


@router.get("/stats", response_model=list[ModelStats])
def stats(period: Period | None = Query(default=None), user=Depends(provider), conn=Depends(connection)):
    return queries.provider_stats(conn, provider_id(user), period or datetime.now(ISTANBUL).strftime("%Y-%m"))


URL = re.compile(r"^https?://[^/@?#\s]+(/\S*)?$")


@router.put("/endpoint", response_model=Profile)
def set_endpoint(body: Endpoint, user=Depends(provider), conn=Depends(connection)):
    """Sağlayıcının kendi sunucusu (provider_endpoint, en çok bir satır). Adres verilmezse (null) satır silinir: sunucu
    ve anahtar kaldırılır, istekler yerel yedeğe gider."""
    pid = provider_id(user)
    if body.endpointUrl is None:
        sql, args = "DELETE FROM provider_endpoint WHERE provider_id = %s", (pid,)
    else:
        if not URL.match(body.endpointUrl) or "?" in body.endpointUrl:
            raise HTTPException(400, "Sunucu adresi http(s) olmalı; kullanıcı adı, parola ya da sorgu içeremez.")
        url = body.endpointUrl.rstrip("/")
        # apiKey None: mevcut anahtar korunur (yeni satırda anahtar yoktur); "" anahtarı siler. Anahtar şifreli yazılır
        # (AES-256-GCM, sağlayıcıya bağlı; backend/secretbox.py, #45); düz metin veritabanına hiç girmez.
        key = None if not body.apiKey else secretbox.seal_endpoint_key(pid, body.apiKey)
        keep = body.apiKey is None
        sql = (
            "INSERT INTO provider_endpoint (provider_id, endpoint_url, endpoint_key_encrypted) VALUES (%s, %s, %s)"
            " ON DUPLICATE KEY UPDATE endpoint_url = VALUES(endpoint_url), updated_at = UTC_TIMESTAMP(6),"
            " endpoint_key_encrypted = IF(%s, endpoint_key_encrypted, VALUES(endpoint_key_encrypted))"
        )
        args = (pid, url, key, keep)
    with conn.cursor() as cur:
        cur.execute(sql, args)
    llm.forget(body.endpointUrl.rstrip("/") if body.endpointUrl else None)
    return profile(user, conn)


def endpoint_row(user=Depends(provider), conn=Depends(connection)) -> dict:
    return one(
        conn,
        "SELECT p.provider_id AS id, p.name AS provider, e.endpoint_url AS url, e.endpoint_key_encrypted AS sealed"
        " FROM provider p LEFT JOIN provider_endpoint e ON e.provider_id = p.provider_id WHERE p.provider_id = %s",
        (provider_id(user),),
    )


@router.post("/endpoint/test")
async def test_endpoint(row=Depends(endpoint_row)):
    """Sunucu şu an cevap veriyor mu? Önbelleği atlar; istekler yönlendirilirken aynı yoklama kullanılır."""
    if not row["url"]:
        return {"configured": False, "reachable": False}
    key = secretbox.open_endpoint_key(row["id"], row["sealed"])
    target = llm.provider_target(row["url"], key, "probe", row["provider"])
    llm.forget(target.base_url)
    return {"configured": True, "reachable": await llm.probe(target)}


def install(app) -> None:
    app.include_router(router)
