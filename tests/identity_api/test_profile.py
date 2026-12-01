from backend.identity import auth


def test_personal_profile_and_password(client, as_user):
    as_user("individual", 2)
    assert client.patch("/api/account", json={"name": "Ada"}).json()["name"] == "Ada"
    assert client.patch("/api/account", json={"name": ""}).status_code == 422
    cookie = client.cookies.get(auth.COOKIE)
    data = {"currentPassword": "test-account-password", "newPassword": "changed-secret"}
    assert client.post("/api/account/password", json={**data, "currentPassword": "wrong"}).status_code == 403
    assert client.post("/api/account/password", json=data).status_code == 200
    client.cookies.clear()
    client.cookies.set(auth.COOKIE, cookie)
    assert client.get("/api/auth/me").status_code == 401


def test_provider_provision_and_reset(client, as_user):
    as_user("organization", 1)
    data = dict(email="provider@example.test", password="test-provider-pass", name="QA Provider", maxInstances=2)
    assert client.post("/api/admin/providers", json=data).status_code == 403
    as_user("admin", 0)
    provider = client.post("/api/admin/providers", json=data)
    assert provider.status_code == 201
    assert client.post("/api/admin/providers", json=data).status_code == 409
    assert (
        client.post("/api/admin/accounts/provider/999/password", json={"newPassword": "new-password"}).status_code
        == 404
    )
    assert (
        client.post(
            f"/api/admin/accounts/provider/{provider.json()['id']}/password", json={"newPassword": "new-password"}
        ).status_code
        == 204
    )


def test_temporary_password_unlocks_member(client, as_user):
    as_user("organization", 1)
    temp = "temp-member-pass"
    member = client.post(
        "/api/org/members", json=dict(email="temp2@example.test", fullName="QA", password=temp, role="developer")
    ).json()["id"]
    as_user("organization", member, temp)
    assert client.get("/api/org").status_code == 403
    changed = client.post("/api/account/password", json={"currentPassword": temp, "newPassword": "permanent-password"})
    assert changed.json()["mustChangePassword"] is False
    assert client.get("/api/org").status_code == 200


def test_close_last_admin(client, as_user):
    as_user("organization", 1)
    assert (
        client.request("DELETE", "/api/account", json={"currentPassword": "test-account-password"}).status_code == 409
    )
