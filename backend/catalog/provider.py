"""Sağlayıcı paneli (U6, B6). Yalnızca sağlayıcı hesabıyla; sağlayıcı oturumdan gelir, istekten değil.

GET   /api/provider                             profil: ad, e-posta, kapasite (max_instances), çalışan istek sayısı
PATCH /api/provider                             kapasite (sp_provider_set_limit; aktif sayının altına inemez → 409)
GET   /api/provider/models                      kendi modelleri (yayında olmayanlar da) ve çalışan istekleri
POST  /api/provider/models                      yeni model + ilk fiyat dönemi (sp_ai_model_add)
GET   /api/provider/models/{id}/prices          modelin bütün fiyat dönemleri
POST  /api/provider/models/{id}/prices          yeni fiyat dönemi; geçmiş tarih reddedilir
PATCH /api/provider/models/{id}                 yayından kaldır / yayına al
GET   /api/provider/stats?period=YYYY-MM        model bazında toplu kullanım ve gelir; müşteri bilgisi yok

Başka sağlayıcının modeli 404 döner (karar: var olduğu belli olmaz; sprint belgesindeki U6 kabul ölçütü buna göre).
Ad ve parola değişikliği Anıl'ın hesap uçlarındadır (backend/identity/profile.py).
"""

from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from .. import session
from ..db import call, connection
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


class ProviderModel(BaseModel):
    id: int
    name: str
    isActive: bool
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
        "SELECT p.provider_id AS id, p.name, p.email, p.max_instances AS maxInstances,"
        " (SELECT COUNT(*) FROM inference_request r JOIN model_price mp ON mp.price_id = r.price_id"
        "  JOIN ai_model m ON m.model_id = mp.model_id WHERE r.status = 'running' AND m.provider_id = p.provider_id) AS running"
        " FROM provider p WHERE p.provider_id = %s",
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
        f"SELECT m.model_id AS id, m.name, m.is_active AS isActive, {RUNNING} AS running"
        " FROM ai_model m WHERE m.provider_id = %s ORDER BY m.name",
        (provider_id(user),),
    )


@router.post("/models", status_code=201)
def add_model(body: NewModel, user=Depends(provider), conn=Depends(connection)):
    model_id, price_id = call(
        conn,
        "sp_ai_model_add",
        (provider_id(user), body.name, body.inputPrice, body.outputPrice, body.cacheHitPrice),
        out=2,
    )
    return {"id": int(model_id), "priceId": int(price_id), "name": body.name}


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
        f"SELECT m.model_id AS id, m.name, m.is_active AS isActive, {RUNNING} AS running"
        " FROM ai_model m WHERE m.model_id = %s AND m.provider_id = %s",
        (model_id, provider_id(user)),
    )


@router.get("/stats", response_model=list[ModelStats])
def stats(period: Period | None = Query(default=None), user=Depends(provider), conn=Depends(connection)):
    return queries.provider_stats(conn, provider_id(user), period or datetime.now(ISTANBUL).strftime("%Y-%m"))


def install(app) -> None:
    app.include_router(router)
