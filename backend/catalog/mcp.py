"""MCP bağlantıları (U8).

GET    /api/mcp[?projectId=]        görülebilen projelerin bağlantıları (aynısı: /api/mcp/connections)
POST   /api/mcp                     yeni bağlantı (sp_mcp_connection_add: URL biçimi veritabanında da denetlenir)
PATCH  /api/mcp/{id}                ad, URL ya da açık/kapalı durumu
DELETE /api/mcp/{id}                bağlantıyı siler (sp_mcp_connection_delete)

Yetki: müşteri oturumdan; kurumsal geliştirici/görüntüleyici yalnızca takımlarının projeleri; görüntüleyici yalnızca
okur. Başka müşterinin bağlantısı 404. URL'de kullanıcı adı/parola ya da token gibi kimlik bilgisi olamaz.
"""

import re
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from .. import session
from ..db import call, connection
from . import queries, scope
from .routes import rows

router = APIRouter(prefix="/api/mcp", tags=["mcp"])

# sp_mcp_connection_add ile aynı kural: http(s), host kısmında kullanıcı bilgisi yok, sorguda kimlik bilgisi yok.
URL = re.compile(r"^https?://[^/@?#\s]+(/\S*)?$")
SECRET = re.compile(r"[?&](token|api[_-]?key|password|secret)=", re.IGNORECASE)
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
Url = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2048)]


def check_url(url: str) -> str:
    if not URL.match(url) or SECRET.search(url):
        raise HTTPException(400, "Sunucu adresi http(s) olmalı; adreste kullanıcı adı, parola ya da token bulunamaz.")
    return url


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid")


class NewConnection(Body):
    projectId: int = Field(gt=0)
    name: Name
    serverUrl: Url


class Change(Body):
    name: Name | None = None
    serverUrl: Url | None = None
    isEnabled: bool | None = None

    @model_validator(mode="after")
    def at_least_one(self):
        if self.name is None and self.serverUrl is None and self.isEnabled is None:
            raise ValueError("değiştirilecek bir alan gerekli")
        return self


class Connection(BaseModel):
    id: int
    projectId: int
    projectName: str
    name: str
    serverUrl: str
    isEnabled: bool


SELECT = (
    "SELECT c.mcp_id AS id, c.project_id AS projectId, p.name AS projectName, c.name, c.server_url AS serverUrl,"
    " c.is_enabled AS isEnabled FROM mcp_connection c JOIN project p ON p.project_id = c.project_id"
    " WHERE p.customer_id = %s"
)
TEAMS = (
    " AND EXISTS (SELECT 1 FROM team_project tp JOIN org_user_team ut ON ut.team_id = tp.team_id"
    " WHERE tp.project_id = p.project_id AND ut.user_id = %s)"
)


def visible(conn, user, extra: str = "", args: tuple = ()) -> list[dict]:
    sql, params = SELECT, (session.customer_id(user),)
    if scope.team_limited(user):
        sql, params = sql + TEAMS, params + (int(user.id),)
    return rows(conn, sql + extra + " ORDER BY p.name, c.name", params + args)


def one_visible(conn, user, mcp_id: int) -> dict:
    found = visible(conn, user, " AND c.mcp_id = %s", (mcp_id,))
    if not found:
        raise HTTPException(404, "MCP bağlantısı bulunamadı.")
    return found[0]


def writer(user=Depends(session.current_user)):
    if user.kind == "organization" and user.role == "viewer":
        raise HTTPException(403, "Görüntüleyici rolü MCP bağlantılarını değiştiremez.")
    return user


# Aynı liste /api/mcp/connections adresinden de verilir: bazı antivirüs web kalkanları (ör. Avast) yolu "/mcp" ile biten
# HTTP cevaplarını MCP trafiği sanıp yeniden paketler ve gövdeyi bozar; arayüz bu yüzden listeyi bu adresten okur.
@router.get("/connections", response_model=list[Connection])
@router.get("", response_model=list[Connection])
def list_connections(
    projectId: int | None = Query(default=None, gt=0), user=Depends(session.current_user), conn=Depends(connection)
):
    if projectId is None:
        return visible(conn, user)
    scope.project(conn, user, projectId)
    return visible(conn, user, " AND c.project_id = %s", (projectId,))


@router.post("/connections", status_code=201, response_model=Connection)
@router.post("", status_code=201, response_model=Connection)
def add_connection(body: NewConnection, user=Depends(writer), conn=Depends(connection)):
    project_id = scope.project(conn, user, body.projectId)
    (mcp_id,) = call(conn, "sp_mcp_connection_add", (project_id, body.name, check_url(body.serverUrl)), out=1)
    return one_visible(conn, user, int(mcp_id))


@router.patch("/{mcp_id}", response_model=Connection)
def change_connection(mcp_id: int, body: Change, user=Depends(writer), conn=Depends(connection)):
    one_visible(conn, user, mcp_id)  # takım dışı / başka müşteri → 404
    url = check_url(body.serverUrl) if body.serverUrl is not None else None
    if not queries.update_mcp_connection(conn, session.customer_id(user), mcp_id, body.name, url, body.isEnabled):
        raise HTTPException(404, "MCP bağlantısı bulunamadı.")
    return one_visible(conn, user, mcp_id)


@router.delete("/{mcp_id}", status_code=204)
def delete_connection(mcp_id: int, user=Depends(writer), conn=Depends(connection)):
    one_visible(conn, user, mcp_id)
    call(conn, "sp_mcp_connection_delete", (mcp_id,))
    return Response(status_code=204)


def install(app) -> None:
    app.include_router(router)
