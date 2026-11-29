"""Model kataloğu (U3'te çalışma alanı için; U5 fiyat, anahtar ve istek kayıtlarıyla genişletir).

GET /api/models (U-H1): yayındaki modeller ve geçerli fiyatları. Oturum gerekir (giriş ara katmanı /api/* için).
"""
from datetime import datetime
from decimal import Decimal

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from .. import session
from ..db import connection
from . import hand

router = APIRouter(prefix="/api", tags=["catalog"])


class CatalogModel(BaseModel):
    id: int
    name: str
    providerId: int
    providerName: str
    inputPrice: Decimal
    outputPrice: Decimal
    cacheHitPrice: Decimal
    priceValidFrom: datetime
    nextInputPrice: Decimal | None = None
    nextOutputPrice: Decimal | None = None
    nextCacheHitPrice: Decimal | None = None
    nextValidFrom: datetime | None = None


@router.get("/models", response_model=list[CatalogModel])
def models(user=Depends(session.current_user), conn=Depends(connection)):
    return hand.list_models(conn)


def install(app) -> None:
    app.include_router(router)
