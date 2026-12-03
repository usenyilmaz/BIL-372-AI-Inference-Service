"""Hesap ve platform yöneticisi uç noktaları.

POST   /api/admin/providers                         sağlayıcı hesabı açar (platform yöneticisi)
POST   /api/admin/accounts/{kind}/{id}/password     hesaba geçici parola verir (platform yöneticisi)
POST   /api/account/password                        kendi parolasını değiştirir
PATCH  /api/account                                 kendi adını değiştirir
DELETE /api/account                                 kendi hesabını kapatır (parola onayıyla)
"""

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import Field

from . import queries
from .auth import (
    Body,
    Login,
    admin_email,
    current_user,
    db,
    hashes,
    issue_cookie,
    logout,
    one,
    platform_admin,
    public,
    row_by_id,
    run,
    verify,
)
from .org import IdentityRef, Name

router = APIRouter(prefix="/api")
TABLES = {
    "individual": ("individual_user", "customer_id", "full_name"),
    "organization": ("org_user", "user_id", "full_name"),
    "provider": ("provider", "provider_id", "name"),
}


class Password(Body):
    newPassword: str = Field(min_length=10, max_length=256)


class Change(Password):
    currentPassword: str = Field(min_length=1, max_length=256)


class Confirm(Body):
    currentPassword: str = Field(min_length=1, max_length=256)


class Provider(Login):
    name: str = Field(min_length=1, max_length=120)
    maxInstances: int = Field(gt=0, le=65535)
    password: str = Field(min_length=10, max_length=256)


def editable(user=Depends(current_user)):
    if user.kind not in TABLES:
        raise HTTPException(403, "Platform hesabı sunucu yapılandırmasından yönetilir.")
    return user


@router.post("/admin/providers", status_code=201, response_model=IdentityRef)
def provision(body: Provider, user=Depends(platform_admin), conn=Depends(db)):
    if body.email.casefold() == admin_email():
        raise HTTPException(409, "E-posta kullanımda.")
    return one(
        conn,
        "CALL sp_provider_account_create(%s,%s,%s,%s)",
        (body.email, body.name, body.maxInstances, hashes.hash(body.password)),
    )


@router.post("/admin/accounts/{kind}/{uid}/password", status_code=204)
def reset(
    kind: Literal["individual", "organization", "provider"],
    uid: int,
    body: Password,
    user=Depends(platform_admin),
    conn=Depends(db),
):
    table, key, _ = TABLES[kind]
    # Geçici parola: hesap ilk girişte parolasını değiştirmeye yönlendirilir (parola özeti account_credential tablosunda).
    with conn.cursor() as cur:
        cur.execute(
            f"UPDATE account a JOIN {table} s ON s.account_id = a.account_id"
            f" JOIN account_credential c ON c.account_id = a.account_id"
            f" SET c.password_hash=%s, a.must_change_password=TRUE"
            f" WHERE s.{key}=%s AND a.disabled_at IS NULL",
            (hashes.hash(body.newPassword), uid),
        )
        if not cur.rowcount:
            raise HTTPException(404, "Etkin giriş hesabı bulunamadı.")


@router.post("/account/password")
def change_password(body: Change, response: Response, user=Depends(editable), conn=Depends(db)):
    table, key, _ = TABLES[user.kind]
    row = row_by_id(conn, user.kind, int(user.id))
    if not verify(row["password_hash"], body.currentPassword):
        raise HTTPException(403, "Mevcut parola yanlış.")
    digest = hashes.hash(body.newPassword)
    with conn.cursor() as cur:
        cur.execute(
            f"UPDATE account a JOIN {table} s ON s.account_id = a.account_id"
            f" JOIN account_credential c ON c.account_id = a.account_id"
            f" SET c.password_hash=%s, a.must_change_password=FALSE"
            f" WHERE s.{key}=%s AND c.password_hash=%s AND a.disabled_at IS NULL",
            (digest, user.id, row["password_hash"]),
        )
        if not cur.rowcount:
            raise HTTPException(409, "Hesap değişti. Tekrar giriş yapın.")
    row.update(password_hash=digest, mustChangePassword=False)
    issue_cookie(response, user.kind, row)
    return public(user.kind, row)


@router.patch("/account")
def profile(body: Name, user=Depends(editable), conn=Depends(db)):
    table, key, label = TABLES[user.kind]
    run(
        conn,
        f"UPDATE {table} s JOIN account a ON a.account_id = s.account_id SET s.{label}=%s"
        f" WHERE s.{key}=%s AND a.disabled_at IS NULL",
        (body.name, user.id),
    )
    return public(user.kind, row_by_id(conn, user.kind, int(user.id)))


@router.delete("/account", status_code=204)
def close_account(body: Confirm, response: Response, user=Depends(editable), conn=Depends(db)):
    conn.begin()
    try:
        if user.kind == "organization":
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT u.user_id FROM org_user u JOIN account a ON a.account_id = u.account_id"
                    " WHERE u.organization_id=%s AND u.role='admin' AND a.disabled_at IS NULL FOR UPDATE",
                    (user.customerId,),
                )
                administrators = [str(r["user_id"]) for r in cur.fetchall()]
                if administrators == [user.id]:
                    raise HTTPException(409, "Son yöneticinin hesabı kapatılamaz.")
        table, key, _ = TABLES[user.kind]
        account = one(
            conn,
            f"SELECT c.password_hash FROM account a JOIN {table} s ON s.account_id = a.account_id"
            f" JOIN account_credential c ON c.account_id = a.account_id"
            f" WHERE s.{key}=%s AND a.disabled_at IS NULL FOR UPDATE",
            (user.id,),
        )
        if not account or not verify(account["password_hash"], body.currentPassword):
            raise HTTPException(403, "Mevcut parola yanlış.")
        queries.record_account_event(conn, user.kind, int(user.id), "disable")
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    logout(response)
