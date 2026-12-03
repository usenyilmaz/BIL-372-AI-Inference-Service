"""U7: OpenAI uyumlu POST /v1/chat/completions (Bearer uk_...). llama-server yerine httpx.MockTransport.
Veritabanlı testler UKUS_TEST_MYSQL=1 ister; her test kayıtta gelen anahtarıyla yeni bir bireysel hesap açar."""

import json
import uuid
from decimal import Decimal

import httpx
import pytest
from test_inference import answer_chunks, fake_llm, sign_in, top_up  # aynı klasör (pytest sys.path)


def signup(db_client, sql, credit: str | None = "2.00") -> str:
    """New individual account; returns its first API key (shown once at signup). Optionally tops up the balance."""
    email = f"u7-{uuid.uuid4().hex[:10]}@example.test"
    db_client.cookies.clear()
    created = db_client.post(
        "/api/auth/signup",
        json={"kind": "individual", "fullName": "U7", "email": email, "password": "u7-test-password"},
    )
    assert created.status_code == 201, created.text
    if credit:
        sign_in(
            db_client,
            sql,
            "individual",
            sql(
                "SELECT i.customer_id FROM individual_user i JOIN account a ON a.account_id = i.account_id WHERE a.email = %s",
                (email,),
            )[0]["customer_id"],
        )
        top_up(db_client, credit)
    db_client.cookies.clear()  # /v1 oturum çerezi kullanmaz
    return created.json()["apiKey"]


def complete(client, key, headers=None, **body):
    payload = {"model": "Claude Sonnet", "messages": [{"role": "user", "content": "Merhaba"}], **body}
    return client.post(
        "/v1/chat/completions", json=payload, headers={"Authorization": f"Bearer {key}", **(headers or {})}
    )


def chunks(response) -> list:
    out = []
    for block in response.text.strip().split("\n\n"):
        data = block.removeprefix("data: ")
        out.append(data if data == "[DONE]" else json.loads(data))
    return out


def test_an_api_key_is_required(db_client):
    db_client.cookies.clear()
    missing = db_client.post(
        "/v1/chat/completions", json={"model": "Claude Sonnet", "messages": [{"role": "user", "content": "x"}]}
    )
    assert missing.status_code == 401 and missing.json()["error"]["code"] == "missing_api_key"
    wrong = complete(db_client, "uk_" + "x" * 40)
    assert wrong.status_code == 401 and wrong.json()["error"] == {
        "message": "API anahtarı geçersiz ya da iptal edilmiş.",
        "type": "authentication_error",
        "code": "invalid_api_key",
    }


def test_completion_is_recorded_charged_and_reports_usage(db_client, sql, monkeypatch):
    seen = []
    fake_llm(monkeypatch, answer_chunks(["<think></think>Mer", "haba"], prompt=9, completion=4, cache_n=3), seen=seen)
    key = signup(db_client, sql)
    response = complete(
        db_client,
        key,
        messages=[
            {"role": "system", "content": "Kısa yanıt ver."},
            {"role": "user", "content": [{"type": "text", "text": "Mer"}, {"type": "text", "text": "haba"}]},
        ],
        max_completion_tokens=50,
        temperature=0.1,
    )
    assert response.status_code == 200, response.text
    data = response.json()
    assert (
        data["object"] == "chat.completion" and data["model"] == "Claude Sonnet" and data["id"].startswith("chatcmpl-")
    )
    assert data["choices"] == [
        {"index": 0, "message": {"role": "assistant", "content": "Merhaba"}, "finish_reason": "stop"}
    ]
    assert data["usage"] == {
        "prompt_tokens": 9,
        "completion_tokens": 4,
        "total_tokens": 13,
        "prompt_tokens_details": {"cached_tokens": 3},
    }
    assert data["ukus"]["served_model"] == "qwen3-0.6b"
    assert seen[0]["messages"] == [
        {"role": "system", "content": "Kısa yanıt ver."},
        {"role": "user", "content": "Merhaba"},
    ]
    assert (seen[0]["max_tokens"], seen[0]["temperature"]) == (50, 0.1)

    row = sql(
        """SELECT r.status, r.local_model, r.input_tokens, r.cost, k.key_hash, m.name
                 FROM inference_request r JOIN api_key k ON k.key_id = r.key_id
                 JOIN model_price p ON p.price_id = r.price_id JOIN ai_model m ON m.model_id = p.model_id
                 WHERE r.request_id = %s""",
        (int(data["ukus"]["request_id"]),),
    )[0]
    assert (row["status"], row["local_model"], row["input_tokens"], row["name"]) == (
        "success",
        "qwen3-0.6b",
        9,
        "Claude Sonnet",
    )
    assert row["cost"] == Decimal(data["ukus"]["cost"]) > 0
    import hashlib

    assert row["key_hash"] == hashlib.sha256(key.encode()).hexdigest()  # istek, kullanılan anahtara yazıldı


def test_streaming_follows_the_openai_chunk_format(db_client, sql, monkeypatch):
    fake_llm(monkeypatch, answer_chunks(["Se", "lam"], prompt=5, completion=2, cache_n=0))
    key = signup(db_client, sql)
    response = complete(db_client, key, stream=True, stream_options={"include_usage": True})
    assert response.status_code == 200 and response.headers["content-type"].startswith("text/event-stream")
    got = chunks(response)
    assert got[-1] == "[DONE]"
    deltas = [c["choices"][0]["delta"] for c in got[:-1] if c.get("choices")]
    assert deltas[0] == {"role": "assistant"} and "".join(d.get("content", "") for d in deltas) == "Selam"
    stop = next(c for c in got[:-1] if c.get("choices") and c["choices"][0]["finish_reason"] == "stop")
    assert stop["object"] == "chat.completion.chunk" and stop["model"] == "Claude Sonnet" and "cost" in stop["ukus"]
    assert got[-2]["choices"] == [] and got[-2]["usage"]["total_tokens"] == 7


def test_prepaid_account_without_credit_is_refused(db_client, sql, monkeypatch):
    fake_llm(monkeypatch, answer_chunks(["x"]))
    key = signup(db_client, sql, credit=None)
    response = complete(db_client, key)
    assert response.status_code == 402 and response.json()["error"]["code"] == "insufficient_credit"


def test_models_are_named_as_in_the_catalog_or_by_id(db_client, sql, monkeypatch):
    fake_llm(monkeypatch, answer_chunks(["x"]))
    key = signup(db_client, sql)
    assert complete(db_client, key, model="Bilinmeyen Model").json()["error"]["code"] == "model_not_found"
    assert complete(db_client, key, model="3").json()["model"] == "GPT-4o"
    twin = "U7 Twin " + uuid.uuid4().hex[:6]
    for provider in (1, 2):
        sql("CALL sp_ai_model_add(%s, %s, 1, 1, 0.1, @m, @p)", (provider, twin))
    ambiguous = complete(db_client, key, model=twin)
    assert ambiguous.status_code == 400 and ambiguous.json()["error"]["code"] == "model_ambiguous"


def test_every_catalog_model_is_served_locally(db_client, sql, monkeypatch):
    """#39: the workspace sends the name of a catalog model; every active model must resolve and be answered locally."""
    fake_llm(monkeypatch, answer_chunks(["x"]))
    key = signup(db_client, sql, credit="5.00")
    # Diğer testlerin eklediği ileri fiyatlı ya da aynı adlı modeller hariç: bugün fiyatı olan, adı tekil yayındaki modeller.
    names = [
        m["name"]
        for m in sql(
            """SELECT m.name FROM ai_model m WHERE m.is_active
               AND EXISTS (SELECT 1 FROM model_price p WHERE p.model_id = m.model_id AND p.valid_from <= UTC_TIMESTAMP())
               GROUP BY m.name HAVING COUNT(*) = 1 ORDER BY MIN(m.model_id)"""
        )
    ]
    assert len(names) >= 6, names
    for name in names:
        response = complete(db_client, key, model=name)
        assert response.status_code == 200, (name, response.text)
        assert (response.json()["model"], response.json()["ukus"]["served_model"]) == (name, "qwen3-0.6b")


def test_revoked_key_and_repeated_idempotency_key(db_client, sql, monkeypatch):
    fake_llm(monkeypatch, answer_chunks(["x"]))
    key = signup(db_client, sql)
    idem = "u7-" + uuid.uuid4().hex
    assert complete(db_client, key, headers={"Idempotency-Key": idem}).status_code == 200
    again = complete(db_client, key, headers={"Idempotency-Key": idem})
    assert again.status_code == 409 and again.json()["error"]["code"] == "duplicate_request"
    assert complete(db_client, key, headers={"Idempotency-Key": "bad key!"}).status_code == 400
    import hashlib

    sql(
        "UPDATE api_key SET revoked_at = UTC_TIMESTAMP(6) WHERE key_hash = %s",
        (hashlib.sha256(key.encode()).hexdigest(),),
    )
    assert complete(db_client, key).status_code == 401


def test_model_server_down_is_a_502_and_an_uncharged_error(db_client, sql, monkeypatch):
    fake_llm(monkeypatch, error=httpx.ConnectError("refused"))
    key = signup(db_client, sql)
    response = complete(db_client, key)
    assert response.status_code == 502 and response.json()["error"]["code"] == "llm_unavailable"
    row = sql(
        """SELECT r.status, r.cost FROM inference_request r JOIN api_key k ON k.key_id = r.key_id
                 WHERE k.key_hash = SHA2(%s, 256) ORDER BY r.request_id DESC LIMIT 1""",
        (key,),
    )[0]
    assert (row["status"], row["cost"]) == ("error", Decimal("0"))


def test_busy_server_answers_429_and_keeps_slots_balanced(db_client, sql, monkeypatch):
    fake_llm(monkeypatch, answer_chunks(["x"]))
    key = signup(db_client, sql)
    slots = db_client.app.state.llm_slots
    taken = 0
    while slots.try_acquire():
        taken += 1
    try:
        busy = complete(db_client, key)
        assert busy.status_code == 429 and busy.json()["error"]["type"] == "rate_limit_error"
    finally:
        for _ in range(taken):
            slots.release()
    assert complete(db_client, key).status_code == 200
    assert complete(db_client, key, model="Yok").status_code == 404
    assert slots.available == slots.size


@pytest.mark.parametrize(
    "payload",
    [
        {},
        {"model": "Claude Sonnet"},
        {"model": "Claude Sonnet", "messages": []},
        {"model": "Claude Sonnet", "messages": [{"role": "assistant", "content": "son"}]},
        {"model": "Claude Sonnet", "messages": [{"role": "tool", "content": "x"}]},
    ],
)
def test_invalid_bodies_are_400(db_client, sql, payload):
    key = signup(db_client, sql, credit=None)
    response = db_client.post("/v1/chat/completions", json=payload, headers={"Authorization": f"Bearer {key}"})
    assert response.status_code == 400 and response.json()["error"]["type"] == "invalid_request_error"
