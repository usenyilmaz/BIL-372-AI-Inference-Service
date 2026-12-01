"""U8: MCP bağlantıları uçları (MySQL ile). Seed: bağlantı 1 proje 1'de (müşteri 1), bağlantı 2 proje 2'de.
PATCH davranışı tests/api/test_catalog_queries.py içindedir."""

import uuid

import pytest
from test_catalog import add_viewer, as_member  # aynı klasör (pytest sys.path)


def name():
    return "U8 " + uuid.uuid4().hex[:8]


def test_mcp_requires_a_session(db_client):
    db_client.cookies.clear()
    assert db_client.get("/api/mcp").status_code == 401


def test_list_is_scoped_to_the_customer(as_user):
    org = {c["id"]: c for c in as_user("organization", 1).get("/api/mcp").json()}
    assert {1, 2} <= set(org) and org[1]["serverUrl"] == "https://docs.example.com/mcp" and org[1]["projectName"]
    assert not {1, 2} & {c["id"] for c in as_user("individual", 2).get("/api/mcp").json()}
    assert as_user("individual", 2).get("/api/mcp?projectId=1").status_code == 404
    # Aynı liste /mcp ile bitmeyen adresten de gelir (antivirüs web kalkanları "/mcp" ile biten cevapları bozabilir).
    assert as_user("organization", 1).get("/api/mcp/connections").json() == list(org.values())


def test_add_and_delete_a_connection(as_user, sql):
    client = as_user("individual", 2)
    created = client.post(
        "/api/mcp", json={"projectId": 3, "name": name(), "serverUrl": "https://tools.example.com/mcp"}
    )
    assert created.status_code == 201, created.text
    c = created.json()
    assert (c["projectId"], c["isEnabled"]) == (3, True)
    assert c["id"] in {x["id"] for x in client.get("/api/mcp?projectId=3").json()}
    assert (
        client.post(
            "/api/mcp", json={"projectId": 3, "name": c["name"], "serverUrl": "https://x.example.com"}
        ).status_code
        == 409
    )
    assert client.delete(f"/api/mcp/{c['id']}").status_code == 204
    assert sql("SELECT COUNT(*) AS n FROM mcp_connection WHERE mcp_id = %s", (c["id"],))[0]["n"] == 0
    assert client.delete(f"/api/mcp/{c['id']}").status_code == 404


@pytest.mark.parametrize(
    "url",
    [
        "ftp://example.com/mcp",
        "https://user:pw@example.com/mcp",
        "https://example.com/mcp?token=abc",
        "https://example.com/mcp?x=1&API_KEY=z",
        "javascript:alert(1)",
        "https://exa mple.com",
    ],
)
def test_urls_with_credentials_or_other_schemes_are_refused(as_user, url):
    response = as_user("individual", 2).post("/api/mcp", json={"projectId": 3, "name": name(), "serverUrl": url})
    assert response.status_code == 400, url


def test_other_customers_connection_is_not_found(as_user):
    client = as_user("individual", 2)
    assert client.delete("/api/mcp/1").status_code == 404
    assert client.patch("/api/mcp/1", json={"isEnabled": False}).status_code == 404
    assert (
        client.post("/api/mcp", json={"projectId": 1, "name": name(), "serverUrl": "https://x.example.com"}).status_code
        == 404
    )


def test_viewer_reads_but_cannot_change(db_client, sql):
    viewer = as_member(db_client, sql, add_viewer(sql))  # Platform takımı: proje 1 ve 2
    assert 1 in {c["id"] for c in viewer.get("/api/mcp").json()}
    assert (
        viewer.post("/api/mcp", json={"projectId": 1, "name": name(), "serverUrl": "https://x.example.com"}).status_code
        == 403
    )
    assert viewer.patch("/api/mcp/1", json={"isEnabled": False}).status_code == 403
    assert viewer.delete("/api/mcp/1").status_code == 403


def test_team_limited_member_cannot_see_other_projects(db_client, sql):
    sql("INSERT INTO project (customer_id, name) VALUES (1, %s)", ("u8-secret-" + uuid.uuid4().hex[:6],))
    secret = sql("SELECT MAX(project_id) AS id FROM project WHERE customer_id = 1")[0]["id"]
    sql("CALL sp_mcp_connection_add(%s, 'U8 Hidden', 'https://hidden.example.com/mcp', @m)", (secret,))
    hidden = sql("SELECT mcp_id FROM mcp_connection WHERE project_id = %s", (secret,))[0]["mcp_id"]
    developer = as_member(db_client, sql, 2)
    assert hidden not in {c["id"] for c in developer.get("/api/mcp").json()}
    assert developer.delete(f"/api/mcp/{hidden}").status_code == 404
    assert developer.patch(f"/api/mcp/{hidden}", json={"isEnabled": False}).status_code == 404


def test_patch_body_is_validated(as_user):
    client = as_user("organization", 1)
    assert client.patch("/api/mcp/1", json={}).status_code == 422
    assert client.patch("/api/mcp/1", json={"serverUrl": "https://u:p@x.example.com"}).status_code == 400
    assert client.patch("/api/mcp/1", json={"name": "x", "projectId": 2}).status_code == 422
