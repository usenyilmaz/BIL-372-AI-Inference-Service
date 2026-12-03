"""Sağlayıcının kendi model sunucusu: istekler önce oraya gider, cevap vermezse yerel llama.cpp yedeğe.
Model sunucuları httpx.MockTransport ile taklit edilir; istek hangi adrese gittiyse ona göre cevap verilir."""

import asyncio
import uuid

import httpx
import pytest
from test_inference import answer_chunks, ask, events, new_individual, sign_in, top_up  # aynı klasör

from backend.inference import llm

PROVIDER_URL = "https://models.provider.example/v1"


def servers(monkeypatch, provider_up=True, seen=None):
    """Yerel sunucu her zaman cevap verir; sağlayıcı sunucusu provider_up'a göre. seen: istek giden adresler."""

    def handler(request: httpx.Request):
        if seen is not None:
            seen.append((request.method, str(request.url), request.headers.get("authorization")))
        if request.url.host == "models.provider.example":
            if not provider_up:
                raise httpx.ConnectError("refused")
            if request.url.path.endswith("/models"):
                return httpx.Response(200, json={"data": []})
            return httpx.Response(
                200, content=answer_chunks(["sağlayıcıdan"]), headers={"content-type": "text/event-stream"}
            )
        return httpx.Response(200, content=answer_chunks(["yedekten"]), headers={"content-type": "text/event-stream"})

    monkeypatch.setattr(llm, "transport", httpx.MockTransport(handler))
    llm.forget()


def test_choose_prefers_a_reachable_provider_server_and_falls_back_to_local(monkeypatch):
    endpoint = {"url": PROVIDER_URL, "key": "sk-test", "model": "Lab Chat", "provider": "Lab"}
    servers(monkeypatch, provider_up=True)
    up = asyncio.run(llm.choose(endpoint))
    assert (up.by, up.served, up.fallback, up.api_key) == ("provider", "Lab · Lab Chat", False, "sk-test")
    servers(monkeypatch, provider_up=False)
    down = asyncio.run(llm.choose(endpoint))
    assert (down.by, down.served, down.fallback) == ("local", llm.served_model(), True)
    assert asyncio.run(llm.choose(None)).fallback is False  # sunucusu olmayan sağlayıcı: yedek değil, doğrudan yerel


@pytest.fixture
def lab(sql):
    """Kendi sunucusu olan yeni bir sağlayıcı ve onun bir modeli: {"provider", "model", "name"}."""
    name = f"Lab {uuid.uuid4().hex[:6]}"
    email = f"{uuid.uuid4().hex[:8]}@lab.example"
    sql("INSERT INTO account (account_type, email) VALUES ('provider', %s)", (email,))
    sql(
        "INSERT INTO provider (account_id, name, max_instances) SELECT account_id, %s, 4 FROM account WHERE email = %s",
        (name, email),
    )
    provider = sql("SELECT provider_id FROM provider WHERE name = %s", (name,))[0]["provider_id"]
    sql(
        "INSERT INTO provider_endpoint (provider_id, endpoint_url, endpoint_key) VALUES (%s, %s, 'sk-lab')",
        (provider, PROVIDER_URL),
    )
    sql("CALL sp_ai_model_add(%s, %s, 1, 2, 0.1, @m, @p)", (provider, f"{name} Chat"))
    model = sql("SELECT model_id FROM ai_model WHERE provider_id = %s", (provider,))[0]["model_id"]
    return {"provider": provider, "model": model, "name": name}


def served(sql, request_id):
    """Kayıttaki yanıtlayan: (served_by, local_model)."""
    row = sql("SELECT served_by, local_model FROM inference_request WHERE request_id = %s", (int(request_id),))[0]
    return row["served_by"], row["local_model"]


def test_request_goes_to_the_provider_server_and_is_recorded(db_client, sql, monkeypatch, lab):
    seen = []
    servers(monkeypatch, provider_up=True, seen=seen)
    new_individual(db_client, sql)
    top_up(db_client, "2.00")
    got = events(ask(db_client, model_id=lab["model"]))
    start, text = got[0][1], "".join(d["text"] for n, d in got if n == "delta")
    assert (start["servedBy"], start["provider"], start["fallback"], text) == (
        "provider",
        lab["name"],
        False,
        "sağlayıcıdan",
    )
    assert any(
        url.endswith("/chat/completions") and auth == "Bearer sk-lab" for _, url, auth in seen if "provider" in url
    )
    assert served(sql, got[-1][1]["requestId"]) == ("provider", None)  # model ve sağlayıcı fiyat zincirinden belli


def test_unreachable_provider_server_falls_back_to_the_local_model(db_client, sql, monkeypatch, lab):
    servers(monkeypatch, provider_up=False)
    new_individual(db_client, sql)
    top_up(db_client, "2.00")
    got = events(ask(db_client, model_id=lab["model"]))
    start, text = got[0][1], "".join(d["text"] for n, d in got if n == "delta")
    assert (start["servedBy"], start["fallback"], text, got[-1][0]) == ("local", True, "yedekten", "done")
    assert served(sql, got[-1][1]["requestId"]) == ("fallback", llm.served_model())


def test_provider_sets_tests_and_removes_its_server(db_client, sql, monkeypatch, lab):
    servers(monkeypatch, provider_up=True)
    sql(
        "UPDATE account a JOIN provider p ON p.account_id = a.account_id SET a.password_hash = 'x' WHERE p.provider_id = %s",
        (lab["provider"],),
    )
    sql("DELETE FROM provider_endpoint WHERE provider_id = %s", (lab["provider"],))
    sign_in(db_client, sql, "provider", lab["provider"])
    assert db_client.post("/api/provider/endpoint/test").json() == {"configured": False, "reachable": False}
    bad = db_client.put("/api/provider/endpoint", json={"endpointUrl": "https://u:p@x.example/v1"})
    assert bad.status_code == 400
    saved = db_client.put("/api/provider/endpoint", json={"endpointUrl": PROVIDER_URL + "/", "apiKey": "sk-new"}).json()
    assert (saved["endpointUrl"], saved["hasEndpointKey"]) == (PROVIDER_URL, True) and "sk-new" not in str(saved)
    assert db_client.post("/api/provider/endpoint/test").json() == {"configured": True, "reachable": True}
    cleared = db_client.put("/api/provider/endpoint", json={"endpointUrl": None}).json()
    assert (cleared["endpointUrl"], cleared["hasEndpointKey"]) == (None, False)
