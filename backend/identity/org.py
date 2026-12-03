"""Projeler ve organizasyon yönetimi uç noktaları.

GET    /api/projects                     görülebilen projeler ve bu ayki kullanımları
POST   /api/projects                     yeni proje (kurumsal: seçilen takımlara bağlı)
GET    /api/org · PATCH /api/org         organizasyon adı (değiştirme: yönetici)
GET    /api/org/teams                    takımlar; POST / PATCH / DELETE /api/org/teams[/{id}] (yönetici)
GET    /api/org/members[?team=]          aktif üyeler ve takımları
POST   /api/org/members                  geçici parolayla yeni üye (yönetici)
POST   /api/org/teams/{id}/members       üyeyi takıma ekler (yönetici)
PATCH  /api/org/members/{id}             rol değiştirir; son yönetici korunur (yönetici)
DELETE /api/org/members/{id}             üyeyi kapatır (yönetici)

Kurum kimliği her zaman oturumdan gelir; başka kurumun takımı ya da üyesi 404 döner.
"""

from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from . import queries
from .auth import Body, Login, admin_email, current_user, db, hashes, one, org_admin, run

router = APIRouter(prefix="/api")


class Name(Body):
    name: str = Field(min_length=1, max_length=120)


class NewProject(Name):
    teamIds: list[int] = Field(default_factory=list, max_length=100)


class Role(Body):
    role: Literal["admin", "developer", "viewer"]


class Member(Login, Role):
    fullName: str = Field(min_length=1, max_length=160)
    password: str = Field(min_length=10, max_length=256)


class Membership(Body):
    userId: int = Field(gt=0)


class IdentityRef(BaseModel):
    model_config = ConfigDict(coerce_numbers_to_str=True)
    id: str


class NamedRef(IdentityRef):
    name: str


class ProjectSummary(NamedRef):
    teamIds: list[str] = []
    requests: int
    cost: Decimal


class MemberSummary(IdentityRef):
    fullName: str
    email: str
    role: Literal["admin", "developer", "viewer"]
    teams: list[NamedRef]


def customer(user=Depends(current_user)):
    if user.customerId is None:
        raise HTTPException(403, "Müşteri hesabı gerekli.")
    return user


def organization(user=Depends(customer)):
    if user.kind != "organization":
        raise HTTPException(403, "Kurumsal hesap gerekli.")
    return user


def require(row):
    if not row:
        raise HTTPException(404, "Kayıt bulunamadı.")
    return row


def own_team(conn, user, tid):
    return require(
        one(conn, "SELECT team_id FROM team WHERE team_id=%s AND organization_id=%s", (tid, user.customerId))
    )


def own_member(conn, user, uid):
    return require(
        one(
            conn,
            "SELECT u.user_id FROM org_user u JOIN account a ON a.account_id = u.account_id"
            " WHERE u.user_id=%s AND u.organization_id=%s AND a.disabled_at IS NULL",
            (uid, user.customerId),
        )
    )


@router.get("/projects", response_model=list[ProjectSummary])
def projects(user=Depends(customer), conn=Depends(db)):
    return queries.projects(conn, user)


@router.post("/projects", status_code=201, response_model=NamedRef)
def create_project(body: NewProject, user=Depends(customer), conn=Depends(db)):
    if user.role == "viewer":
        raise HTTPException(403, "Yazma yetkisi gerekli.")
    teams = list(dict.fromkeys(body.teamIds))
    if user.kind == "individual" and teams:
        raise HTTPException(422, "Bireysel projeye takım atanamaz.")
    if user.role == "developer" and not teams:
        raise HTTPException(422, "Üyesi olduğunuz bir takım seçin.")
    for tid in teams:
        own_team(conn, user, tid)
        if user.role == "developer":
            require(
                one(
                    conn,
                    "SELECT user_id FROM org_user_team WHERE organization_id=%s AND user_id=%s AND team_id=%s",
                    (user.customerId, user.id, tid),
                )
            )
    return queries.create_project(conn, user, body.name, teams)


@router.get("/org")
def org(user=Depends(organization), conn=Depends(db)):
    return require(one(conn, "SELECT org_name AS name FROM organization WHERE customer_id=%s", (user.customerId,)))


@router.patch("/org")
def rename_org(body: Name, user=Depends(org_admin), conn=Depends(db)):
    run(conn, "UPDATE organization SET org_name=%s WHERE customer_id=%s", (body.name, user.customerId))
    return {"name": body.name}


@router.get("/org/teams", response_model=list[NamedRef])
def teams(user=Depends(organization), conn=Depends(db)):
    with conn.cursor() as cur:
        cur.execute(
            "SELECT CAST(team_id AS CHAR) AS id,name FROM team WHERE organization_id=%s ORDER BY name",
            (user.customerId,),
        )
        return list(cur.fetchall())


@router.post("/org/teams", status_code=201, response_model=IdentityRef)
def new_team(body: Name, user=Depends(org_admin), conn=Depends(db)):
    return one(conn, "CALL sp_org_team_save(%s,NULL,%s)", (user.customerId, body.name))


@router.patch("/org/teams/{tid}", response_model=IdentityRef)
def rename_team(tid: int, body: Name, user=Depends(org_admin), conn=Depends(db)):
    return require(one(conn, "CALL sp_org_team_save(%s,%s,%s)", (user.customerId, tid, body.name)))


@router.delete("/org/teams/{tid}", status_code=204)
def delete_team(tid: int, user=Depends(org_admin), conn=Depends(db)):
    run(conn, "CALL sp_org_team_delete(%s,%s)", (user.customerId, tid))


@router.get("/org/members", response_model=list[MemberSummary])
def members(team: int | None = None, user=Depends(organization), conn=Depends(db)):
    if team is not None:
        own_team(conn, user, team)
    return queries.members(conn, int(user.customerId), team)


@router.post("/org/members", status_code=201, response_model=IdentityRef)
def new_member(body: Member, user=Depends(org_admin), conn=Depends(db)):
    if body.email.casefold() == admin_email():
        raise HTTPException(409, "E-posta kullanımda.")
    return one(
        conn,
        "CALL sp_org_member_add(%s,%s,%s,%s,%s)",
        (user.customerId, body.email, body.fullName, body.role, hashes.hash(body.password)),
    )


@router.post("/org/teams/{tid}/members", status_code=204)
def add_membership(tid: int, body: Membership, user=Depends(org_admin), conn=Depends(db)):
    own_team(conn, user, tid)
    own_member(conn, user, body.userId)
    queries.add_membership(conn, int(user.customerId), tid, body.userId)


@router.patch("/org/members/{uid}", status_code=204)
def change_role(uid: int, body: Role, user=Depends(org_admin), conn=Depends(db)):
    own_member(conn, user, uid)
    queries.change_role(conn, int(user.customerId), uid, body.role)


@router.delete("/org/members/{uid}", status_code=204)
def remove_member(uid: int, user=Depends(org_admin), conn=Depends(db)):
    run(conn, "CALL sp_org_member_remove(%s,%s)", (user.customerId, uid))
