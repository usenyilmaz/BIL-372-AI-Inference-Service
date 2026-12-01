"""Which projects and keys the signed-in account may use. The customer always comes from the session.

Individual: all of the customer's projects. Organization admin: all of the organization's projects.
Developer / viewer: the projects of the member's teams (org_user_team → team_project), as in Anıl's project list.
Anything else (provider, platform admin) is refused by session.customer_id with 403.
"""

from fastapi import HTTPException

from .. import session


def one(conn, sql: str, args: tuple):
    with conn.cursor() as cur:
        cur.execute(sql, args)
        return cur.fetchone()


def team_limited(user) -> bool:
    """True when the account sees only its teams' projects."""
    return user.kind == "organization" and user.role != "admin"


def project(conn, user, project_id: int | None) -> int:
    """A project the account may use. With project_id that project is checked (404 otherwise, so another
    customer's project is indistinguishable from a missing one); without it the first usable project is returned."""
    customer = session.customer_id(user)
    if team_limited(user):
        sql = (
            "SELECT p.project_id FROM project p"
            " JOIN team_project tp ON tp.project_id = p.project_id"
            " JOIN org_user_team ut ON ut.team_id = tp.team_id"
            " WHERE p.customer_id = %s AND ut.user_id = %s"
        )
        args: tuple = (customer, int(user.id))
    else:
        sql = "SELECT p.project_id FROM project p WHERE p.customer_id = %s"
        args = (customer,)
    if project_id is not None:
        sql += " AND p.project_id = %s"
        args += (project_id,)
    row = one(conn, sql + " ORDER BY p.project_id LIMIT 1", args)
    if not row:
        raise HTTPException(404, "Proje bulunamadı.")
    return row["project_id"]


def member_id(user) -> int | None:
    """org_user id of an organization member; None for an individual account."""
    return int(user.id) if user.kind == "organization" else None
