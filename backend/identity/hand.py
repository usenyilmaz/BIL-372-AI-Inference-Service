"""SQL exercises assigned to Anıl. Connections use parameterized SQL and dictionary rows."""

def find_login(conn, email: str):
    """Return kind, id, password_hash and disabled_at for the login email, or None."""
    raise NotImplementedError("Anıl with hand [A-H1]")


def record_account_event(conn, kind: str, account_id: int, event: str):
    """Set the current account's UTC login or disable timestamp. Return nothing."""
    raise NotImplementedError("Anıl with hand [A-H7]")


def members(conn, organization_id: int, team: int | None):
    """List active organization members with id, fullName, email, role and teams; optional team filter."""
    raise NotImplementedError("Anıl with hand [A-H2]")


def projects(conn, user):
    """Return visible projects as id, name, requests and cost for the current billing month."""
    raise NotImplementedError("Anıl with hand [A-H3]")


def add_membership(conn, organization_id: int, team_id: int, user_id: int):
    """Link an existing member to a team in the authenticated organization."""
    raise NotImplementedError("Anıl with hand [A-H4]")


def create_project(conn, user, name: str, team_ids: list[int]):
    """Atomically create the customer's project and team links. Return {id, name}."""
    raise NotImplementedError("Anıl with hand [A-H5]")


def change_role(conn, organization_id: int, member_id: int, role: str):
    """Change an active member's role atomically, preserving the last active admin."""
    raise NotImplementedError("Anıl with hand [A-H6]")
