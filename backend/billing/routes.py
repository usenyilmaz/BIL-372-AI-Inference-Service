"""Bakiye (bireysel, ön ödemeli) ve faturalama (kurumsal, sonradan ödemeli) uç noktaları.

Bireysel:   GET  /api/balance · POST /api/balance/topups · GET /api/balance/history
Kurumsal:   GET  /api/subscription · POST /api/subscription (yönetici)
            GET  /api/discounts · POST /api/subscription/discounts · DELETE /api/subscription/discounts/{id} (yönetici)
            GET  /api/invoices · GET /api/invoices/{id} · POST /api/invoices/{id}/payments (yönetici)
            GET  /api/org/billing/projects · GET /api/org/billing/top-spenders (yönetici)
Platform:   POST /api/admin/discounts · PATCH /api/admin/discounts/{id} · POST /api/admin/invoices/generate

Yazmalar yordamlarla yapılır (sp_topup, sp_payment_record, sp_subscription_*); finans tablolarına doğrudan yazılmaz.
Müşteri her zaman oturumdan gelir. Tutarlar JSON'da metin olarak döner ("5.00000000"); kayan nokta yuvarlaması olmaz.
"""

from datetime import datetime, timezone
from decimal import Decimal
from typing import Annotated, Literal

import pymysql
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from .. import session
from ..db import call, connection, errno
from . import queries

router = APIRouter(prefix="/api", tags=["billing"])

Period = Annotated[str, StringConstraints(pattern=r"^\d{4}-(0[1-9]|1[0-2])$")]
Reference = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{8,128}$")]
Method = Literal["saved", "transfer"]


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid")


class TopUp(Body):
    amount: Decimal = Field(ge=Decimal("0.01"), le=Decimal("1000"), decimal_places=2)
    method: Method = "saved"
    # Gerçek ödeme alınmaz; true başarısız bir ödeme kaydı yazar (simülasyon). Yöntemden bağımsızdır.
    simulateFailure: bool = False
    reference: Reference  # istemci üretir (ör. UUID); aynı referansla tekrar gönderim yeni kayıt açmaz


class Payment(Body):
    amount: Decimal = Field(gt=0, le=Decimal("1000000"), decimal_places=8)
    method: Method = "saved"
    simulateFailure: bool = False
    reference: Reference


class PlanChange(Body):
    plan: Literal["Developer", "Team", "Enterprise"]


class DiscountAttach(Body):
    discountId: int = Field(gt=0)


class DiscountCreate(Body):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    rate: Decimal = Field(gt=0, le=100, decimal_places=2)
    validFrom: datetime
    validTo: datetime | None = None


class DiscountUpdate(Body):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)] | None = None
    validTo: datetime | None = None

    @model_validator(mode="after")
    def something_changes(self):
        if self.name is None and self.validTo is None:
            raise ValueError("name or validTo is required")
        return self


class GenerateInvoices(Body):
    period: Period


def utc(value: datetime) -> datetime:
    """API'den gelen zaman: saat dilimi yoksa UTC sayılır. DB'ye saat dilimsiz UTC yazılır."""
    return value.astimezone(timezone.utc).replace(tzinfo=None) if value.tzinfo else value


def iso(value: datetime | None) -> str | None:
    return None if value is None else value.replace(tzinfo=timezone.utc).isoformat().replace("+00:00", "Z")


def out(row: dict) -> dict:
    """Decimal -> metin, datetime -> ISO 8601 (UTC, Z)."""
    result = {}
    for key, value in row.items():
        if isinstance(value, Decimal):
            result[key] = format(value, "f")  # str() sıfırı "0E-8" yazar
        elif isinstance(value, datetime):
            result[key] = iso(value)
        else:
            result[key] = value
    return result


def rows(conn, sql: str, args: tuple) -> list[dict]:
    with conn.cursor() as cur:
        cur.execute(sql, args)
        return list(cur.fetchall())


def one(conn, sql: str, args: tuple) -> dict | None:
    with conn.cursor() as cur:
        cur.execute(sql, args)
        return cur.fetchone()


def available(conn, customer_id: int) -> Decimal:
    return one(conn, "SELECT fn_customer_available_credit(%s) AS available", (customer_id,))["available"]


# ---- Bireysel: ön ödemeli bakiye ---------------------------------------------------------------------------------


@router.get("/balance")
def get_balance(user=Depends(session.individual), conn=Depends(connection)):
    return {"available": str(available(conn, session.customer_id(user))), "currency": "USD"}


@router.post("/balance/topups")
def top_up(body: TopUp, user=Depends(session.individual), conn=Depends(connection)):
    customer = session.customer_id(user)
    invoice_id, status, replayed = call(
        conn, "sp_topup", (customer, body.amount, body.method, body.simulateFailure, body.reference), out=3
    )
    return {
        "invoiceId": str(invoice_id),
        "paymentStatus": status,
        "replayed": bool(replayed),
        "available": str(available(conn, customer)),
    }


@router.get("/balance/history")
def balance_history(user=Depends(session.individual), conn=Depends(connection)):
    return [out(r) for r in queries.balance_history(conn, session.customer_id(user))]


# ---- Kurumsal: abonelik ve indirim ------------------------------------------------------------------------------


def discount_state(row: dict, now: datetime) -> str:
    if row["validFrom"] > now:
        return "upcoming"
    if row["validTo"] is not None and row["validTo"] <= now:
        return "expired"
    return "active"


@router.get("/subscription")
def get_subscription(user=Depends(session.organization_member), conn=Depends(connection)):
    customer = session.customer_id(user)
    history = rows(
        conn,
        """SELECT subscription_id AS id, plan, started_at AS startedAt, ended_at AS endedAt
                            FROM subscription WHERE customer_id = %s
                            ORDER BY started_at DESC, subscription_id DESC""",
        (customer,),
    )
    current = next((s for s in history if s["endedAt"] is None), None)
    discounts = []
    if current:
        now = datetime.now(timezone.utc).replace(tzinfo=None)
        discounts = rows(
            conn,
            """SELECT d.discount_id AS id, d.name, d.rate, d.valid_from AS validFrom, d.valid_to AS validTo
                                  FROM subscription_discount sd JOIN discount d ON d.discount_id = sd.discount_id
                                  WHERE sd.subscription_id = %s ORDER BY d.valid_from, d.discount_id""",
            (current["id"],),
        )
        for d in discounts:
            d["state"] = discount_state(d, now)
    applied = min(sum((d["rate"] for d in discounts if d["state"] == "active"), Decimal(0)), Decimal(100))
    return {
        "current": out(current) if current else None,
        "history": [out(s) for s in history],
        "discounts": [out(d) for d in discounts],
        "appliedRate": str(applied),
    }


@router.post("/subscription")
def change_plan(body: PlanChange, user=Depends(session.organization_admin), conn=Depends(connection)):
    subscription_id, changed = call(conn, "sp_subscription_change", (session.customer_id(user), body.plan), out=2)
    return {"subscriptionId": str(subscription_id), "changed": bool(changed)}


@router.get("/discounts")
def discount_catalog(user=Depends(session.current_user), conn=Depends(connection)):
    if user.kind not in ("organization", "admin"):
        raise HTTPException(403, "İndirimler kurumsal hesaplar içindir.")
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    catalog = rows(
        conn,
        """SELECT discount_id AS id, name, rate, valid_from AS validFrom, valid_to AS validTo
                            FROM discount ORDER BY valid_from DESC, discount_id DESC""",
        (),
    )
    for d in catalog:
        d["state"] = discount_state(d, now)
    return [out(d) for d in catalog]


def current_subscription(conn, customer: int) -> int:
    row = one(conn, "SELECT subscription_id FROM subscription WHERE customer_id = %s AND ended_at IS NULL", (customer,))
    if row is None:
        raise HTTPException(409, "Etkin abonelik yok.")
    return row["subscription_id"]


@router.post("/subscription/discounts", status_code=204)
def attach_discount(body: DiscountAttach, user=Depends(session.organization_admin), conn=Depends(connection)):
    call(conn, "sp_subscription_discount_add", (current_subscription(conn, session.customer_id(user)), body.discountId))
    return Response(status_code=204)


@router.delete("/subscription/discounts/{discount_id}", status_code=204)
def detach_discount(discount_id: int, user=Depends(session.organization_admin), conn=Depends(connection)):
    call(conn, "sp_subscription_discount_remove", (current_subscription(conn, session.customer_id(user)), discount_id))
    return Response(status_code=204)


# ---- Kurumsal: fatura ve ödeme -------------------------------------------------------------------------------------


@router.get("/invoices")
def list_invoices(user=Depends(session.organization_member), conn=Depends(connection)):
    return [out(r) for r in queries.invoices(conn, session.customer_id(user))]


@router.get("/invoices/{invoice_id}")
def invoice_detail(invoice_id: int, user=Depends(session.organization_member), conn=Depends(connection)):
    customer = session.customer_id(user)
    items = queries.invoice_detail(conn, customer, invoice_id)
    if items is None:
        raise HTTPException(404, "Fatura bulunamadı.")
    payments = rows(
        conn,
        """SELECT pay.payment_id AS id, pay.amount, pay.method, pay.reference, pay.status, pay.paid_at AS paidAt
                             FROM payment pay JOIN invoice i ON i.invoice_id = pay.invoice_id
                             WHERE i.invoice_id = %s AND i.customer_id = %s
                             ORDER BY pay.paid_at, pay.payment_id""",
        (invoice_id, customer),
    )
    return {"items": [out(r) for r in items], "payments": [out(p) for p in payments]}


@router.post("/invoices/{invoice_id}/payments")
def pay_invoice(invoice_id: int, body: Payment, user=Depends(session.organization_admin), conn=Depends(connection)):
    owner = one(conn, "SELECT customer_id, kind FROM invoice WHERE invoice_id = %s", (invoice_id,))
    if owner is None or owner["customer_id"] != session.customer_id(user) or owner["kind"] != "usage":
        raise HTTPException(404, "Fatura bulunamadı.")
    payment_id, status, invoice_status, replayed = call(
        conn, "sp_payment_record", (invoice_id, body.amount, body.method, body.simulateFailure, body.reference), out=4
    )
    return {
        "paymentId": str(payment_id),
        "paymentStatus": status,
        "invoiceStatus": invoice_status,
        "replayed": bool(replayed),
    }


@router.get("/org/billing/projects")
def project_spend(period: Period, user=Depends(session.organization_member), conn=Depends(connection)):
    return [out(r) for r in queries.project_spend(conn, session.customer_id(user), period)]


@router.get("/org/billing/top-spenders")
def top_spenders(
    period: Period,
    min_spent: Annotated[Decimal, Query(gt=0, alias="min")],
    user=Depends(session.organization_admin),
    conn=Depends(connection),
):
    return [out(r) for r in queries.top_spenders(conn, session.customer_id(user), period, min_spent)]


# ---- Platform yöneticisi --------------------------------------------------------------------------------------------


@router.post("/admin/discounts", status_code=201)
def create_discount(body: DiscountCreate, user=Depends(session.platform_admin), conn=Depends(connection)):
    discount_id = queries.create_discount(
        conn, body.name, body.rate, utc(body.validFrom), utc(body.validTo) if body.validTo else None
    )
    return {"id": str(discount_id)}


@router.patch("/admin/discounts/{discount_id}", status_code=204)
def update_discount(
    discount_id: int, body: DiscountUpdate, user=Depends(session.platform_admin), conn=Depends(connection)
):
    if not queries.update_discount(conn, discount_id, body.name, utc(body.validTo) if body.validTo else None):
        raise HTTPException(404, "İndirim bulunamadı.")
    return Response(status_code=204)


@router.post("/admin/invoices/generate")
def generate_invoices(body: GenerateInvoices, user=Depends(session.platform_admin), conn=Depends(connection)):
    """Kapanmış bir dönem için bütün kurumsal müşterilere kullanım faturası keser. Tekrar çağrı güvenlidir ('existing')."""
    results = []
    for row in rows(conn, "SELECT customer_id FROM organization ORDER BY customer_id", ()):
        try:
            invoice_id, outcome = call(conn, "sp_invoice_generate", (row["customer_id"], body.period), out=2)
            results.append(
                {"customerId": str(row["customer_id"]), "invoiceId": invoice_id and str(invoice_id), "outcome": outcome}
            )
        except pymysql.MySQLError as exc:
            if errno(exc) == 45307:  # dönem kapanmamış: hiçbir müşteri için kesilemez
                raise
            results.append(
                {"customerId": str(row["customer_id"]), "invoiceId": None, "outcome": "error", "code": errno(exc)}
            )
    return results


def install(app) -> None:
    app.include_router(router)
