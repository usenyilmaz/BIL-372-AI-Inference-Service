"""Sağlayıcı başvurusu: kayıt ekranından başvur, platform yöneticisi onaylasın, sağlayıcı kendi parolasıyla girsin."""

import uuid

PASSWORD = "lab-password-123"


def apply(client, email, **extra):
    client.cookies.clear()
    body = {"name": f"Lab {uuid.uuid4().hex[:6]}", "email": email, "password": PASSWORD, "maxInstances": 3, **extra}
    return client.post("/api/auth/provider-application", json=body)


def login(client, email):
    client.cookies.clear()
    return client.post("/api/auth/login", json={"email": email, "password": PASSWORD})


def test_approved_application_becomes_a_provider_that_signs_in_with_its_own_password(db_client, as_user):
    email = f"lab-{uuid.uuid4().hex[:8]}@lab.example"
    created = apply(db_client, email, endpointUrl="https://models.lab.example/v1/")
    assert created.status_code == 201 and created.json()["status"] == "pending"
    assert apply(db_client, email).status_code == 409  # aynı e-postayla ikinci bekleyen başvuru yok
    assert login(db_client, email).status_code == 401  # onaydan önce giriş yok

    admin = as_user("admin", 0)
    listed = {a["email"]: a for a in admin.get("/api/admin/provider-applications").json()}
    assert listed[email]["status"] == "pending" and listed[email]["endpointUrl"] == "https://models.lab.example/v1"
    approved = admin.post(f"/api/admin/provider-applications/{listed[email]['id']}/approve")
    assert approved.status_code == 200, approved.text
    assert admin.post(f"/api/admin/provider-applications/{listed[email]['id']}/approve").status_code == 409

    account = login(db_client, email)
    assert account.status_code == 200 and account.json()["kind"] == "provider"
    profile = db_client.get("/api/provider").json()
    assert (profile["maxInstances"], profile["endpointUrl"]) == (3, "https://models.lab.example/v1")


def test_rejected_application_cannot_sign_in_and_a_used_email_cannot_apply(db_client, as_user):
    email = f"lab-{uuid.uuid4().hex[:8]}@lab.example"
    assert apply(db_client, email).status_code == 201
    admin = as_user("admin", 0)
    app_id = next(a["id"] for a in admin.get("/api/admin/provider-applications").json() if a["email"] == email)
    assert admin.post(f"/api/admin/provider-applications/{app_id}/reject").status_code == 204
    assert login(db_client, email).status_code == 401
    assert apply(db_client, email).status_code == 201  # reddedilen başvurunun e-postası serbest kalır
    assert apply(db_client, "user@example.com").status_code == 409  # müşteri e-postası
    assert apply(db_client, f"x-{uuid.uuid4().hex[:6]}@lab.example", endpointUrl="ftp://x").status_code == 400
    db_client.cookies.clear()
    assert db_client.get("/api/admin/provider-applications").status_code == 401
