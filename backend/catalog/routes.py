"""Model kataloğu, fiyat dönemleri, API anahtarları ve istek kayıtları (U5).

GET    /api/models                           yayındaki modeller, geçerli/sonraki fiyat ve yanıtlayan sunucu (servedBy)
GET    /api/models/{id}/prices               modelin bütün fiyat dönemleri (eskiden yeniye)
GET    /api/keys[?projectId=]                hesabın görebildiği anahtarlar (düz anahtar hiç dönmez)
POST   /api/keys                             yeni anahtar; düz anahtar yalnızca bu cevapta bir kez döner
DELETE /api/keys/{id}                        anahtarı iptal eder (sp_api_key_revoke; geri alınamaz)
GET    /api/requests                         istek kayıtları: proje, model, durum, tarih, dönem, arama; sayfa (20, en çok 1000)
GET    /api/requests/summary                 dönem × anahtar × model kullanım özeti (genel bakış, kartlar, anahtarlar)
GET    /api/requests/daily?month=            dönemde gün başına istek sayısı (genel bakış grafiği)

Yetki: müşteri her zaman oturumdan. Kurumsal geliştirici/görüntüleyici yalnızca takımlarının projelerini görür;
görüntüleyici anahtar oluşturamaz ve iptal edemez; geliştirici yalnızca kendi anahtarını iptal eder; yönetici ve
bireysel hesap kendi müşterisinin bütün anahtarlarını. Başka müşterinin kaydı 404 döner (var olduğu belli olmaz).
"""

import asyncio
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, ConfigDict, Field, PlainSerializer, StringConstraints

from .. import secretbox, session
from ..db import call, connection
from ..inference import llm
from . import keys, queries, scope

router = APIRouter(prefix="/api", tags=["catalog"])
PAGE_SIZE = 20
PERIOD = r"^[0-9]{4}-(0[1-9]|1[0-2])$"  # YYYY-MM

# Decimal JSON'a str() ile yazılır ve sıfır "0E-8" olur; tutarlar sabit ondalıkla ("0.00000000") döner.
Amount = Annotated[Decimal, PlainSerializer(lambda value: format(value, "f"), return_type=str)]


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid")


class CatalogModel(BaseModel):
    id: int
    name: str
    providerId: int
    providerName: str
    contextLength: int  # bağlam penceresi (token, #52)
    inputPrice: Amount
    outputPrice: Amount
    cacheHitPrice: Amount
    priceValidFrom: datetime
    nextInputPrice: Amount | None = None
    nextOutputPrice: Amount | None = None
    nextCacheHitPrice: Amount | None = None
    nextValidFrom: datetime | None = None
    # provider: istekler sağlayıcının kendi sunucusuna gider (cevap vermezse yerel yedeğe); local: yerel llama.cpp.
    servedBy: Literal["provider", "local"] = "local"


class PricePeriod(BaseModel):
    id: int
    inputPrice: Amount
    outputPrice: Amount
    cacheHitPrice: Amount
    validFrom: datetime


class KeySummary(BaseModel):
    id: int
    label: str
    hint: str
    projectId: int
    projectName: str
    ownerUserId: int | None
    ownerName: str | None
    createdAt: datetime
    revokedAt: datetime | None


class NewKey(Body):
    projectId: int = Field(gt=0)
    label: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]


class CreatedKey(BaseModel):
    id: int
    key: str  # düz anahtar: yalnızca bu cevapta
    hint: str
    projectId: int
    label: str


class RequestLog(BaseModel):
    id: int
    projectId: int
    projectName: str
    keyId: int
    keyLabel: str
    modelId: int
    modelName: str
    providerName: str
    servedBy: Literal["provider", "local", "fallback"]  # yanıtı kim verdi
    servedModel: str | None  # "Sağlayıcı · model" ya da yerel modelin adı
    status: str
    errorCode: str | None
    inputTokens: int
    outputTokens: int
    cacheHitTokens: int
    cost: Amount
    createdAt: datetime
    finishedAt: datetime | None
    durationMs: int | None


class RequestPage(BaseModel):
    items: list[RequestLog]
    total: int
    page: int
    pageSize: int


class UsageRow(BaseModel):
    period: str  # 'YYYY-MM', Europe/Istanbul
    keyId: int
    projectId: int
    modelId: int
    modelName: str
    providerName: str
    requests: int
    success: int
    errors: int
    cancelled: int
    inputTokens: int
    outputTokens: int
    cacheHitTokens: int
    cost: Amount  # yalnızca başarılı istekler
    lastAt: datetime


class DailyCount(BaseModel):
    day: str  # 'YYYY-MM-DD', Europe/Istanbul
    requests: int


def rows(conn, sql: str, args: tuple) -> list[dict]:
    with conn.cursor() as cur:
        cur.execute(sql, args)
        return cur.fetchall()


# ---- Modeller ve fiyatlar -------------------------------------------------------------------------------------------


@router.get("/catalog", response_model=list[CatalogModel])
@router.get("/models", response_model=list[CatalogModel])
async def models(user=Depends(session.current_user), conn=Depends(connection)):
    catalog = queries.list_models(conn)
    endpoints = rows(conn, "SELECT provider_id, endpoint_url, endpoint_key_encrypted FROM provider_endpoint", ())
    servers = {}
    for row in endpoints:
        pid = row["provider_id"]
        servers[pid] = llm.provider_target(
            row["endpoint_url"], secretbox.open_endpoint_key(pid, row["endpoint_key_encrypted"]), "", ""
        )
    await asyncio.gather(*(llm.probe(target) for target in servers.values()))
    for model in catalog:
        target = servers.get(model["providerId"])
        model["servedBy"] = "provider" if target else "local"
        if target:
            model["contextLength"] = llm.advertised_context(target.base_url, model["name"]) or model["contextLength"]
    return catalog


@router.get("/models/{model_id}/prices", response_model=list[PricePeriod])
def model_prices(model_id: int, user=Depends(session.current_user), conn=Depends(connection)):
    periods = rows(
        conn,
        """SELECT mp.price_id AS id, mp.input_price AS inputPrice, mp.output_price AS outputPrice,
                                   mp.cache_hit_price AS cacheHitPrice, mp.valid_from AS validFrom
                            FROM model_price mp JOIN ai_model m ON m.model_id = mp.model_id
                            WHERE mp.model_id = %s AND m.is_active
                            ORDER BY mp.valid_from""",
        (model_id,),
    )
    if not periods:
        raise HTTPException(404, "Model bulunamadı.")
    return periods


# ---- API anahtarları -------------------------------------------------------------------------------------------------


def key_row(conn, user, key_id: int) -> dict:
    """The key, if the account may see it; 404 otherwise."""
    customer = session.customer_id(user)
    sql = (
        "SELECT k.key_id, o.owner_user_id, k.revoked_at FROM api_key k JOIN project p ON p.project_id = k.project_id"
        " LEFT JOIN api_key_owner o ON o.key_id = k.key_id"
        " WHERE k.key_id = %s AND p.customer_id = %s"
    )
    args: tuple = (key_id, customer)
    if scope.team_limited(user):
        sql += (
            " AND EXISTS (SELECT 1 FROM team_project tp JOIN org_user_team ut ON ut.team_id = tp.team_id"
            " WHERE tp.project_id = p.project_id AND ut.user_id = %s)"
        )
        args += (int(user.id),)
    row = scope.one(conn, sql, args)
    if not row:
        raise HTTPException(404, "API anahtarı bulunamadı.")
    return row


@router.get("/keys", response_model=list[KeySummary])
def list_keys(
    projectId: int | None = Query(default=None, gt=0), user=Depends(session.current_user), conn=Depends(connection)
):
    customer = session.customer_id(user)
    sql = (
        "SELECT k.key_id AS id, k.label, k.key_hint AS hint, k.project_id AS projectId, p.name AS projectName,"
        " o.owner_user_id AS ownerUserId, u.full_name AS ownerName, k.created_at AS createdAt, k.revoked_at AS revokedAt"
        " FROM api_key k JOIN project p ON p.project_id = k.project_id"
        " LEFT JOIN api_key_owner o ON o.key_id = k.key_id"
        " LEFT JOIN org_user u ON u.user_id = o.owner_user_id"
        " WHERE p.customer_id = %s"
    )
    args: tuple = (customer,)
    if scope.team_limited(user):
        sql += (
            " AND EXISTS (SELECT 1 FROM team_project tp JOIN org_user_team ut ON ut.team_id = tp.team_id"
            " WHERE tp.project_id = p.project_id AND ut.user_id = %s)"
        )
        args += (int(user.id),)
    if projectId is not None:
        sql += " AND p.project_id = %s"
        args += (projectId,)
    return rows(conn, sql + " ORDER BY k.revoked_at IS NOT NULL, k.created_at DESC, k.key_id DESC", args)


@router.post("/keys", status_code=201, response_model=CreatedKey)
def create_key(body: NewKey, user=Depends(session.current_user), conn=Depends(connection)):
    if user.kind == "organization" and user.role == "viewer":
        raise HTTPException(403, "Görüntüleyici rolü API anahtarı oluşturamaz.")
    project_id = scope.project(conn, user, body.projectId)
    plain, key_hash, hint = keys.generate()
    key_id = queries.insert_api_key(conn, project_id, scope.member_id(user), body.label, key_hash, hint)
    return CreatedKey(id=key_id, key=plain, hint=hint, projectId=project_id, label=body.label)


@router.delete("/keys/{key_id}", status_code=204)
def revoke_key(key_id: int, user=Depends(session.current_user), conn=Depends(connection)):
    if user.kind == "organization" and user.role == "viewer":
        raise HTTPException(403, "Görüntüleyici rolü API anahtarı iptal edemez.")
    row = key_row(conn, user, key_id)
    if user.kind == "organization" and user.role == "developer" and row["owner_user_id"] != int(user.id):
        raise HTTPException(403, "Geliştirici yalnızca kendi anahtarını iptal edebilir.")
    if row["revoked_at"] is None:
        call(conn, "sp_api_key_revoke", (key_id,))
    return Response(status_code=204)


# ---- İstek kayıtları ------------------------------------------------------------------------------------------------


@router.get("/requests", response_model=RequestPage)
def requests(
    projectId: int | None = Query(default=None, gt=0),
    modelId: int | None = Query(default=None, gt=0),
    status: Literal["running", "success", "error", "cancelled"] | None = None,
    dateFrom: date | None = Query(default=None, alias="from"),
    dateTo: date | None = Query(default=None, alias="to"),
    month: str | None = Query(default=None, pattern=PERIOD),
    q: str | None = Query(default=None, max_length=100),
    page: int = Query(default=1, ge=1, le=100000),
    pageSize: int = Query(default=PAGE_SIZE, ge=1, le=1000),
    user=Depends(session.current_user),
    conn=Depends(connection),
):
    customer = session.customer_id(user)
    if projectId is not None:
        scope.project(conn, user, projectId)  # başka müşterinin ya da takım dışının projesi → 404
    if dateFrom and dateTo and dateTo < dateFrom:
        raise HTTPException(400, "Bitiş tarihi başlangıçtan önce olamaz.")
    # Tarihler UTC gün olarak alınır; bitiş günü dahildir: [from 00:00, to+1 00:00).
    from_at = datetime.combine(dateFrom, time.min) if dateFrom else None
    to_at = datetime.combine(dateTo + timedelta(days=1), time.min) if dateTo else None
    result = queries.list_requests(
        conn,
        customer,
        scope.member_id(user) if scope.team_limited(user) else None,
        projectId,
        modelId,
        status,
        from_at,
        to_at,
        pageSize,
        (page - 1) * pageSize,
        month,
        (q or "").strip() or None,
    )
    return RequestPage(items=result["items"], total=result["total"], page=page, pageSize=pageSize)


def member_scope(user):
    return scope.member_id(user) if scope.team_limited(user) else None


# Özetler sunucuda toplanır: arayüz bütün istek satırlarını indirmez (#66).
@router.get("/requests/summary", response_model=list[UsageRow])
def request_summary(user=Depends(session.current_user), conn=Depends(connection)):
    return queries.request_summary(conn, session.customer_id(user), member_scope(user))


@router.get("/requests/daily", response_model=list[DailyCount])
def request_daily(
    month: str = Query(pattern=PERIOD),
    projectId: int | None = Query(default=None, gt=0),
    user=Depends(session.current_user),
    conn=Depends(connection),
):
    customer = session.customer_id(user)
    if projectId is not None:
        scope.project(conn, user, projectId)
    return queries.request_daily(conn, customer, member_scope(user), month, projectId)


def install(app) -> None:
    app.include_router(router)
