"""Y5: bakiye ve faturalama API'si (MySQL ile; UKUS_TEST_MYSQL=1). Seed: müşteri 1 kurumsal (üye 1 yönetici,
üye 2 geliştirici), müşteri 2 bireysel. Testler aynı şemayı paylaşır; her biri farkları ve kendi referanslarını kullanır."""
import uuid
from decimal import Decimal

import pytest


def ref():
    return "t_" + uuid.uuid4().hex


def test_billing_requires_a_session(db_client):
    for method, path in [("get", "/api/balance"), ("post", "/api/balance/topups"), ("get", "/api/subscription"),
                         ("get", "/api/invoices"), ("post", "/api/admin/invoices/generate")]:
        response = getattr(db_client, method)(path, **({"json": {}} if method == "post" else {}))
        assert response.status_code == 401, path
        assert response.json()["code"] == 401


def test_individual_tops_up_and_balance_grows_once_per_reference(as_user):
    client = as_user("individual", 2)
    before = Decimal(client.get("/api/balance").json()["available"])
    reference = ref()
    first = client.post("/api/balance/topups", json={"amount": "5.00", "method": "saved", "reference": reference})
    assert first.status_code == 200, first.text
    assert first.json()["paymentStatus"] == "success" and first.json()["replayed"] is False
    assert Decimal(first.json()["available"]) - before == Decimal("5")
    again = client.post("/api/balance/topups", json={"amount": "5.00", "method": "saved", "reference": reference})
    assert again.json()["replayed"] is True and again.json()["invoiceId"] == first.json()["invoiceId"]
    assert Decimal(client.get("/api/balance").json()["available"]) - before == Decimal("5")
    conflict = client.post("/api/balance/topups", json={"amount": "6.00", "method": "saved", "reference": reference})
    assert conflict.status_code == 409 and conflict.json()["error"] == "payment_reference_conflict"


def test_failed_top_up_does_not_add_credit(as_user):
    client = as_user("individual", 2)
    before = Decimal(client.get("/api/balance").json()["available"])
    failed = client.post("/api/balance/topups", json={"amount": "3.00", "method": "fail", "reference": ref()})
    assert failed.status_code == 200 and failed.json()["paymentStatus"] == "failed"
    assert Decimal(failed.json()["available"]) == before


@pytest.mark.parametrize("body", [
    {"amount": "0.005", "method": "saved"}, {"amount": "1000.01", "method": "saved"}, {"amount": "0", "method": "saved"},
    {"amount": "5", "method": "card"}, {"amount": "5", "method": "saved", "reference": "kisa"},
    {"amount": "5", "method": "saved", "customerId": 1},
])
def test_top_up_validation(as_user, body):
    body = {"reference": ref(), **body}
    response = as_user("individual", 2).post("/api/balance/topups", json=body)
    assert response.status_code == 422 and response.json()["error"] == "validation_error"


def test_balance_is_for_individual_accounts_only(as_user):
    client = as_user("organization", 1)
    assert client.get("/api/balance").status_code == 403
    assert client.post("/api/balance/topups", json={"amount": "5", "reference": ref()}).status_code == 403


def test_individual_cannot_use_organization_billing(as_user):
    client = as_user("individual", 2)
    assert client.get("/api/subscription").status_code == 403
    assert client.get("/api/invoices").status_code == 403


def test_subscription_shows_current_plan_history_and_discount_states(as_user):
    data = as_user("organization", 2).get("/api/subscription").json()      # developers can read
    assert data["current"]["plan"] in ("Team", "Enterprise") and data["current"]["endedAt"] is None
    assert len(data["history"]) >= 2 and data["history"][-1]["plan"] == "Developer"
    states = {d["name"]: d["state"] for d in data["discounts"]}
    assert states.get("Lansman indirimi", "expired") == "expired"
    assert Decimal(data["appliedRate"]) == sum(Decimal(d["rate"]) for d in data["discounts"] if d["state"] == "active")


def test_only_organization_admin_changes_billing(as_user):
    developer = as_user("organization", 2)
    assert developer.post("/api/subscription", json={"plan": "Enterprise"}).status_code == 403
    assert developer.post("/api/subscription/discounts", json={"discountId": 3}).status_code == 403
    assert developer.post("/api/invoices/1/payments", json={"amount": "1", "reference": ref()}).status_code == 403


def test_admin_attaches_and_detaches_discounts_within_the_cap(as_user):
    admin = as_user("organization", 1)
    base = Decimal(admin.get("/api/subscription").json()["appliedRate"])
    assert admin.post("/api/subscription/discounts", json={"discountId": 3}).status_code == 204
    assert Decimal(admin.get("/api/subscription").json()["appliedRate"]) == base + 15
    over = admin.post("/api/subscription/discounts", json={"discountId": 4})
    assert over.status_code == 409 and over.json()["error"] == "discount_limit"
    assert admin.post("/api/subscription/discounts", json={"discountId": 3}).json()["error"] == "duplicate"
    assert admin.delete("/api/subscription/discounts/3").status_code == 204
    assert Decimal(admin.get("/api/subscription").json()["appliedRate"]) == base
    assert admin.delete("/api/subscription/discounts/3").json()["error"] == "discount_not_found"


def test_plan_change_is_idempotent(as_user):
    admin = as_user("organization", 1)
    first = admin.post("/api/subscription", json={"plan": "Enterprise"}).json()
    second = admin.post("/api/subscription", json={"plan": "Enterprise"}).json()
    assert second == {"subscriptionId": first["subscriptionId"], "changed": False}
    assert admin.get("/api/subscription").json()["current"]["plan"] == "Enterprise"
    assert admin.post("/api/subscription", json={"plan": "Pro"}).status_code == 422


def test_discount_catalog(as_user):
    catalog = as_user("organization", 2).get("/api/discounts").json()
    assert {"Öğrenci indirimi", "Lansman indirimi"} <= {d["name"] for d in catalog}
    assert all(d["state"] in ("active", "upcoming", "expired") for d in catalog)
    assert as_user("individual", 2).get("/api/discounts").status_code == 403


def test_platform_admin_generates_invoices_and_organization_pays(as_user, sql):
    # Eylül'de kurumsal müşteriye bir başarılı istek (seed'de yok).
    sql("""INSERT INTO inference_request (idempotency_key, key_id, price_id, status, input_tokens, output_tokens, cost,
             max_instances_at_request, created_at, started_at, last_heartbeat_at, finished_at)
           VALUES ('api-test-sep', 1, 2, 'success', 1000, 0, 0.00300000, 4, '2026-09-10 10:00:00', '2026-09-10 10:00:00',
                   '2026-09-10 10:00:00', '2026-09-10 10:00:01')""")
    admin = as_user("admin", 0)
    assert as_user("organization", 1).post("/api/admin/invoices/generate", json={"period": "2026-09"}).status_code == 403
    admin = as_user("admin", 0)
    results = admin.post("/api/admin/invoices/generate", json={"period": "2026-09"}).json()
    created = next(r for r in results if r["customerId"] == "1")
    assert created["outcome"] == "created"
    again = admin.post("/api/admin/invoices/generate", json={"period": "2026-09"}).json()
    assert next(r for r in again if r["customerId"] == "1") == {**created, "outcome": "existing"}
    open_period = admin.post("/api/admin/invoices/generate", json={"period": "2099-01"})
    assert open_period.status_code == 409 and open_period.json()["error"] == "period_not_closed"

    invoice = created["invoiceId"]
    total = Decimal(sql("SELECT total FROM invoice WHERE invoice_id = %s", (invoice,))[0]["total"])
    org = as_user("organization", 1)
    reference = ref()
    partial = org.post(f"/api/invoices/{invoice}/payments", json={"amount": "0.001", "reference": reference}).json()
    assert partial["paymentStatus"] == "success" and partial["invoiceStatus"] == "partial"
    assert org.post(f"/api/invoices/{invoice}/payments", json={"amount": "0.001", "reference": reference}).json()["replayed"] is True
    over = org.post(f"/api/invoices/{invoice}/payments", json={"amount": str(total), "reference": ref()})
    assert over.status_code == 409 and over.json()["error"] == "overpayment"
    rest = org.post(f"/api/invoices/{invoice}/payments", json={"amount": str(total - Decimal("0.001")), "reference": ref()}).json()
    assert rest["invoiceStatus"] == "paid"


def test_cannot_pay_another_customers_invoice_or_a_top_up(as_user, sql):
    reference = ref()
    as_user("individual", 2).post("/api/balance/topups", json={"amount": "1.00", "reference": reference})
    top_up = sql("SELECT invoice_id FROM payment WHERE reference = %s", (reference,))[0]["invoice_id"]
    response = as_user("organization", 1).post(f"/api/invoices/{top_up}/payments", json={"amount": "1", "reference": ref()})
    assert response.status_code == 404
    assert as_user("organization", 1).post("/api/invoices/999999/payments", json={"amount": "1", "reference": ref()}).status_code == 404


def test_hand_written_endpoints_answer_501_until_written(as_user):
    """Bu test boş fonksiyonları denetler; biri yazılınca o satır 200 döner ve burada atlanır."""
    from backend.billing import hand
    checks = [(hand.invoices, ("organization", 1), "/api/invoices", "Y-H2"),
              (hand.balance_history, ("individual", 2), "/api/balance/history", "Y-H4"),
              (hand.project_spend, ("organization", 1), "/api/org/billing/projects?period=2026-10", "Y-H5")]
    for function, account, path, code in checks:
        try:
            function(None, 0) if function is not hand.project_spend else function(None, 0, "2026-10")
        except NotImplementedError:
            response = as_user(*account).get(path)
            assert response.status_code == 501 and response.json()["code"] == code
        except Exception:
            pass   # written: it touched the (None) connection
