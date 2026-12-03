from backend.identity import auth


def test_org_and_team_scope(client, as_user):
    as_user("individual", 2)
    assert client.get("/api/org").status_code == 403
    as_user("organization", 1)
    assert client.get("/api/org").json()["name"] == "UKUŞ Workspace"
    assert client.patch("/api/org", json={"name": "Test Org"}).status_code == 200
    result = client.post("/api/org/teams", json={"name": "QA"})
    tid = result.json()["id"]
    assert client.patch(f"/api/org/teams/{tid}", json={"name": "QA2"}).status_code == 200
    assert client.get("/api/org/teams").status_code == 200
    assert client.delete(f"/api/org/teams/{tid}").status_code == 204
    assert client.patch(f"/api/org/teams/{tid}", json={"name": "Gone"}).status_code == 404
    assert client.post("/api/org/teams/999/members", json={"userId": 1}).status_code == 404
    assert client.get("/api/org/members?team=999").status_code == 404


def test_member_lifecycle(client, as_user):
    as_user("organization", 1)
    values = dict(email="temp@example.test", fullName="Temporary", password="temporary-pass", role="viewer")
    uid = client.post("/api/org/members", json=values).json()["id"]
    assert client.post("/api/org/members", json=values).status_code == 409
    as_user("organization", uid)
    assert client.get("/api/auth/me").json()["mustChangePassword"]
    assert client.get("/api/projects").status_code == 403
    cookie = client.cookies.get(auth.COOKIE)
    as_user("organization", 1)
    assert client.delete(f"/api/org/members/{uid}").status_code == 204
    assert client.delete("/api/org/members/1").status_code == 409
    client.cookies.clear()
    client.cookies.set(auth.COOKIE, cookie)
    assert client.get("/api/auth/me").status_code == 401


def test_viewer_and_foreign_ids(client, as_user):
    with auth.connect() as conn:
        auth.run(conn, "UPDATE org_user SET role='viewer' WHERE user_id=3")
    as_user("organization", 3)
    assert client.post("/api/projects", json={"name": "hidden"}).status_code == 403
    assert client.patch("/api/org/members/2", json={"role": "admin"}).status_code == 403
    as_user("organization", 1)
    assert client.patch("/api/org/members/999", json={"role": "viewer"}).status_code == 404


def test_members(client, as_user):
    as_user("organization", 1)
    members = client.get("/api/org/members?team=1").json()
    assert {m["email"] for m in members} == {"deniz@workspace.example", "platform@example.com"}


def test_projects(client, as_user):
    as_user("individual", 2)
    projects = client.get("/api/projects").json()
    assert [p["name"] for p in projects] == ["personal-sandbox"]


def test_link(client, as_user):
    as_user("organization", 1)
    assert client.post("/api/org/teams/2/members", json={"userId": 2}).status_code == 204
    assert client.post("/api/org/teams/2/members", json={"userId": 2}).status_code == 409


def test_create_project(client, as_user):
    as_user("organization", 1)
    result = client.post("/api/projects", json={"name": "query-example", "teamIds": [1, 2]})
    assert result.status_code == 201
    with auth.connect() as conn:
        assert (
            auth.one(conn, "SELECT COUNT(*) n FROM team_project WHERE project_id=%s", (result.json()["id"],))["n"] == 2
        )


def test_last_admin(client, as_user):
    as_user("organization", 1)
    assert client.patch("/api/org/members/1", json={"role": "viewer"}).status_code == 409
    assert client.patch("/api/org/members/2", json={"role": "viewer"}).status_code == 204
