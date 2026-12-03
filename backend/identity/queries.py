"""Kimlik ve organizasyon sorguları: giriş araması, hesap olayları, üyeler, projeler, takım bağları ve roller.

Bağlantılar PyMySQL'dir (autocommit açık, satırlar dict); değerler her zaman %s parametresiyle bağlanır.
Veritabanı hataları (1062, 1452, 45xxx) yutulmaz; ortak işleyici HTTP koduna çevirir.
"""

import pymysql

# Oturumdaki hesap türü → giriş hesabına bağlanan alt tablo ve anahtarı. Giriş bilgileri (e-posta, parola özeti,
# kapalı/son giriş) account tablosundadır; oturum ve API alt tablonun kimliğini (customer_id, user_id, provider_id) taşır.
SUBTYPES = {
    "individual": ("individual_user", "customer_id"),
    "organization": ("org_user", "user_id"),
    "provider": ("provider", "provider_id"),
}


def find_login(conn, email: str):
    """Giriş e-postasına ait hesabı bulur: {kind, id} ya da None.

    E-posta bütün hesaplarda tektir (account.email UNIQUE); hesap türü alt tablodan gelir.
    Kapalı hesap da döner; parola ve durum kontrolünü giriş ucu yapar.
    """
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT CASE a.account_type WHEN 'org_user' THEN 'organization' ELSE a.account_type END AS kind,
                   COALESCE(i.customer_id, u.user_id, p.provider_id) AS id
            FROM account a
            LEFT JOIN individual_user i ON i.account_id = a.account_id
            LEFT JOIN org_user u        ON u.account_id = a.account_id
            LEFT JOIN provider p        ON p.account_id = a.account_id
            WHERE a.email = %s
            """,
            (email,),
        )
        row = cur.fetchone()
        return row if row and row["id"] is not None else None


def record_account_event(conn, kind: str, account_id: int, event: str):
    """Hesabın son giriş (event='login') ya da kapatılma (event='disable') zamanını UTC olarak yazar.

    account_id alt tablonun kimliğidir (oturumdaki id). Kapatma transaction'ını çağıran uç yönetir.
    """
    # Tablo ve sütun adı parametre olamaz: sabit seçeneklerden biri seçilir, kullanıcı değeri SQL metnine girmez.
    columns = {"login": "last_login_at", "disable": "disabled_at"}
    if kind not in SUBTYPES or event not in columns:
        raise ValueError(f"unknown account event: {kind}/{event}")
    table, key = SUBTYPES[kind]
    with conn.cursor() as cur:
        cur.execute(
            f"UPDATE account a JOIN {table} s ON s.account_id = a.account_id"
            f" SET a.{columns[event]} = UTC_TIMESTAMP(6) WHERE s.{key} = %s",
            (account_id,),
        )


def members(conn, organization_id: int, team: int | None):
    """Kurumun aktif üyeleri: [{id, fullName, email, role, teams: [{id, name}]}]; team verilirse o takımın üyeleri."""
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT u.user_id, u.full_name, a.email, u.role, t.team_id, t.name AS team_name
            FROM org_user u
            JOIN account a             ON a.account_id = u.account_id
            LEFT JOIN org_user_team ut ON ut.user_id = u.user_id AND ut.organization_id = u.organization_id
            LEFT JOIN team t           ON t.team_id = ut.team_id AND t.organization_id = ut.organization_id
            WHERE u.organization_id = %s
              AND a.disabled_at IS NULL
              AND (%s IS NULL OR EXISTS (SELECT 1 FROM org_user_team f
                                         WHERE f.user_id = u.user_id AND f.organization_id = u.organization_id
                                           AND f.team_id = %s))
            ORDER BY u.full_name, u.user_id, t.name, t.team_id
            """,
            (organization_id, team, team),
        )
        # Satırlar üye-takım çiftleridir; üye başına tek kayıtta toplanır (takımsız üyede teams = []).
        result: dict[int, dict] = {}
        for row in cur.fetchall():
            member = result.setdefault(
                row["user_id"],
                {
                    "id": row["user_id"],
                    "fullName": row["full_name"],
                    "email": row["email"],
                    "role": row["role"],
                    "teams": [],
                },
            )
            if row["team_id"] is not None:
                member["teams"].append({"id": row["team_id"], "name": row["team_name"]})
        return list(result.values())


def projects(conn, user):
    """Görülebilen projeler, takımları ve bu UTC ayındaki kullanımları: [{id, name, teamIds, requests, cost}].

    Bireysel hesap ve kurum yöneticisi müşterinin bütün projelerini, diğer üyeler yalnızca takımlarınınkini görür.
    """
    # Kullanım alt sorguda proje başına bir kez toplanır; aynı projeye bağlı birden çok takım sayıyı katlamaz.
    sees_all = user.kind == "individual" or user.role == "admin"
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT p.project_id AS id, p.name,
                   (SELECT GROUP_CONCAT(tp.team_id ORDER BY tp.team_id) FROM team_project tp
                     WHERE tp.project_id = p.project_id) AS teamIds,
                   COALESCE(u.requests, 0) AS requests, COALESCE(u.cost, 0) AS cost
            FROM project p
            LEFT JOIN (
                SELECT k.project_id, COUNT(*) AS requests, SUM(r.cost) AS cost
                FROM api_key k
                JOIN inference_request r ON r.key_id = k.key_id
                WHERE r.created_at >= UTC_DATE() - INTERVAL (DAY(UTC_DATE()) - 1) DAY
                  AND r.created_at <  UTC_DATE() - INTERVAL (DAY(UTC_DATE()) - 1) DAY + INTERVAL 1 MONTH
                GROUP BY k.project_id
            ) u ON u.project_id = p.project_id
            WHERE p.customer_id = %s
              AND (%s OR EXISTS (SELECT 1 FROM team_project tp
                                 JOIN org_user_team ut ON ut.team_id = tp.team_id
                                 WHERE tp.project_id = p.project_id AND ut.user_id = %s))
            ORDER BY p.name, p.project_id
            """,
            (user.customerId, sees_all, user.id),
        )
        rows = cur.fetchall()
    for row in rows:  # "1,3" -> ["1", "3"]; takımsız proje (bireysel ya da atanmamış) -> []
        teams = row["teamIds"]
        teams = teams.decode() if isinstance(teams, bytes) else teams
        row["teamIds"] = teams.split(",") if teams else []
    return rows


def add_membership(conn, organization_id: int, team_id: int, user_id: int):
    """Kurumdaki üyeyi aynı kurumun takımına ekler. Tekrar 1062, geçersiz dış anahtar 1452 verir."""
    with conn.cursor() as cur:
        cur.execute(
            "INSERT INTO org_user_team (user_id, team_id, organization_id) VALUES (%s, %s, %s)",
            (user_id, team_id, organization_id),
        )


def create_project(conn, user, name: str, team_ids: list[int]):
    """Projeyi ve takım bağlarını tek transaction'da oluşturur; bir bağ başarısızsa proje de geri alınır."""
    conn.begin()
    try:
        with conn.cursor() as cur:
            cur.execute("INSERT INTO project (customer_id, name) VALUES (%s, %s)", (user.customerId, name))
            project_id = cur.lastrowid
            if team_ids:
                cur.executemany(
                    "INSERT INTO team_project (team_id, project_id, organization_id) VALUES (%s, %s, %s)",
                    [(team_id, project_id, user.customerId) for team_id in team_ids],
                )
        conn.commit()
    except BaseException:
        conn.rollback()
        raise
    return {"id": project_id, "name": name}


def change_role(conn, organization_id: int, member_id: int, role: str):
    """Aktif üyenin rolünü değiştirir; kurumun son aktif yöneticisi düşürülemez (45207 → 409)."""
    # Aktif yöneticilerin satırları FOR UPDATE ile kilitlenir: eşzamanlı ikinci değişiklik ilki bitene kadar bekler
    # ve güncel sayımı görür; iki istek birlikte kurumu yöneticisiz bırakamaz.
    conn.begin()
    try:
        with conn.cursor() as cur:
            cur.execute(
                """SELECT COUNT(*) AS n FROM org_user u JOIN account a ON a.account_id = u.account_id
                           WHERE u.organization_id = %s AND u.role = 'admin' AND a.disabled_at IS NULL FOR UPDATE""",
                (organization_id,),
            )
            admins = cur.fetchone()["n"]
            cur.execute(
                """SELECT u.role FROM org_user u JOIN account a ON a.account_id = u.account_id
                           WHERE u.user_id = %s AND u.organization_id = %s AND a.disabled_at IS NULL FOR UPDATE""",
                (member_id, organization_id),
            )
            target = cur.fetchone()
            if target is None:
                raise pymysql.err.OperationalError(45206, "MEMBER_NOT_FOUND")
            if target["role"] == "admin" and role != "admin" and admins <= 1:
                raise pymysql.err.OperationalError(45207, "LAST_ADMIN")
            cur.execute(
                "UPDATE org_user SET role = %s WHERE user_id = %s AND organization_id = %s",
                (role, member_id, organization_id),
            )
        conn.commit()
    except BaseException:
        conn.rollback()
        raise
