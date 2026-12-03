"""Sağlayıcının kendi model sunucusu: istekler önce oraya gider, cevap vermezse yerel llama.cpp yedeğe.
Model sunucuları httpx.MockTransport ile taklit edilir; istek hangi adrese gittiyse ona göre cevap verilir."""

import asyncio
import uuid

import httpx
import pytest
from test_inference import answer_chunks, ask, events, new_individual, sign_in, top_up  # aynı klasör

from backend import secretbox
from backend.inference import llm

PROVIDER_URL = "https://models.provider.example/v1"


# Yanıtın ortasında kopan akış: metin gelir ama bitiş ([DONE]) ve token sayıları hiç gelmez.
BROKEN = b'data: {"choices":[{"delta":{"content":"yar\xc4\xb1m"}}]}\n\n'


def servers(monkeypatch, provider_up=True, seen=None, provider_chat="ok"):
    """Yerel sunucu her zaman cevap verir; sağlayıcı sunucusu provider_up'a göre. seen: istek giden adresler.
    provider_chat: "ok" tam yanıt, "broken" yanıtın ortasında kopar, "500" ilk tokendan önce hata verir."""

    def handler(request: httpx.Request):
        if seen is not None:
            seen.append((request.method, str(request.url), request.headers.get("authorization")))
        if request.url.host == "models.provider.example":
            if not provider_up:
                raise httpx.ConnectError("refused")
            if request.url.path.endswith("/models"):
                return httpx.Response(200, json={"data": []})
            if provider_chat == "broken":
                return httpx.Response(200, content=BROKEN, headers={"content-type": "text/event-stream"})
            if provider_chat == "500":
                return httpx.Response(500, json={"error": "boom"})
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
def lab(sql, db_client):
    """Kendi sunucusu olan yeni bir sağlayıcı ve onun bir modeli: {"provider", "model", "name"}."""
    name = f"Lab {uuid.uuid4().hex[:6]}"
    email = f"{uuid.uuid4().hex[:8]}@lab.example"
    sql("INSERT INTO account (account_type, email) VALUES ('provider', %s)", (email,))
    sql(
        "INSERT INTO provider (account_id, name, max_instances) SELECT account_id, %s, 4 FROM account WHERE email = %s",
        (name, email),
    )
    provider = sql("SELECT provider_id FROM provider WHERE name = %s", (name,))[0]["provider_id"]
    sql(  # anahtar veritabanına uygulamanın yazdığı gibi şifreli girer (#45)
        "INSERT INTO provider_endpoint (provider_id, endpoint_url, endpoint_key_encrypted) VALUES (%s, %s, %s)",
        (provider, PROVIDER_URL, secretbox.seal_endpoint_key(provider, "sk-lab")),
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
        "REPLACE INTO account_credential (account_id, password_hash) SELECT account_id, 'x' FROM provider WHERE provider_id = %s",
        (lab["provider"],),
    )
    sql("DELETE FROM provider_endpoint WHERE provider_id = %s", (lab["provider"],))
    sign_in(db_client, sql, "provider", lab["provider"])
    assert db_client.post("/api/provider/endpoint/test").json() == {"configured": False, "reachable": False}
    bad = db_client.put("/api/provider/endpoint", json={"endpointUrl": "https://u:p@x.example/v1"})
    assert bad.status_code == 400
    saved = db_client.put("/api/provider/endpoint", json={"endpointUrl": PROVIDER_URL + "/", "apiKey": "sk-new"}).json()
    assert (saved["endpointUrl"], saved["hasEndpointKey"]) == (PROVIDER_URL, True) and "sk-new" not in str(saved)
    # Veritabanında düz metin yok: değer şifreli, bu sağlayıcıya bağlı ve yalnızca uygulamanın anahtarıyla çözülür (#45).
    stored = sql(
        "SELECT endpoint_key_encrypted AS v FROM provider_endpoint WHERE provider_id = %s", (lab["provider"],)
    )[0]["v"]
    assert stored.startswith("v1:") and "sk-new" not in stored
    assert secretbox.open_endpoint_key(lab["provider"], stored) == "sk-new"
    assert secretbox.open_endpoint_key(lab["provider"] + 1, stored) is None  # başka sağlayıcının satırında çözülmez
    kept = db_client.put("/api/provider/endpoint", json={"endpointUrl": PROVIDER_URL}).json()  # apiKey yok: korunur
    assert kept["hasEndpointKey"] is True
    assert db_client.post("/api/provider/endpoint/test").json() == {"configured": True, "reachable": True}
    cleared = db_client.put("/api/provider/endpoint", json={"endpointUrl": None}).json()
    assert (cleared["endpointUrl"], cleared["hasEndpointKey"]) == (None, False)


def records(sql, *request_ids):
    return [
        sql(
            "SELECT status, error_code, served_by, local_model, cost FROM inference_request WHERE request_id = %s",
            (int(rid),),
        )[0]
        for rid in request_ids
    ]


@pytest.mark.parametrize("failure", ["broken", "500"])
def test_provider_server_failing_mid_answer_falls_back_to_local_with_a_new_record(
    db_client, sql, monkeypatch, lab, failure
):
    # #46: sağlayıcı sunucusu yanıtın ortasında (ya da ilk tokendan önce) koparsa o kayıt ücretsiz kapanır,
    # yerel yedek yeni bir kayıtla yanıtı baştan üretir ve yalnızca o ücretlenir.
    servers(monkeypatch, provider_up=True, provider_chat=failure)
    new_individual(db_client, sql)
    top_up(db_client, "2.00")
    got = events(ask(db_client, model_id=lab["model"]))
    names = [n for n, _ in got]
    assert names[0] == "start" and "fallback" in names and names[-1] == "done"
    if failure == "broken":
        assert names.index("delta") < names.index("fallback")  # yarım metin geldi, sonra yedeğe geçildi
    fb = dict(got)["fallback"]
    after = "".join(d["text"] for n, d in got[names.index("fallback") :] if n == "delta")
    assert (fb["servedBy"], fb["fallback"], fb["restart"], after) == ("local", True, failure == "broken", "yedekten")
    first, second = records(sql, got[0][1]["requestId"], got[-1][1]["requestId"])
    assert (first["status"], first["error_code"], first["served_by"], first["cost"]) == (
        "error",
        "provider_failed",
        "provider",
        0,
    )
    assert (second["status"], second["served_by"], second["local_model"]) == ("success", "fallback", llm.served_model())
    assert second["cost"] > 0 and fb["previousRequestId"] == got[0][1]["requestId"]


def test_openai_api_falls_back_before_text_and_reports_the_answering_record(db_client, sql, monkeypatch, lab):
    from test_openai import complete, signup  # aynı klasör

    servers(monkeypatch, provider_up=True, provider_chat="500")
    token = signup(db_client, sql, credit="2.00")
    data = complete(db_client, token, model=str(lab["model"])).json()
    assert data["choices"][0]["message"]["content"] == "yedekten"
    assert (data["ukus"]["served_by"], data["ukus"]["fallback"]) == ("local", True)
    (row,) = records(sql, data["ukus"]["request_id"])
    assert (row["status"], row["served_by"]) == ("success", "fallback")
