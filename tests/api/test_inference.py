"""U3: llama-server istemcisi ve POST /api/inference akışı.

llama-server yerine httpx.MockTransport kullanılır (gerçek model gerekmez). Veritabanlı testler UKUS_TEST_MYSQL=1 ister;
her test kendi bireysel hesabını açar, çünkü şema diğer testlerle paylaşılır (bakiye testleri seed müşterisine yükler).
"""

import json
import uuid
from decimal import Decimal

import anyio
import httpx
import pytest

from backend.inference import llm, routes

# ---- Sahte llama-server ---------------------------------------------------------------------------------------------


def sse(*chunks) -> bytes:
    lines = [f"data: {json.dumps(c) if not isinstance(c, str) else c}\n\n" for c in chunks]
    return "".join(lines).encode()


def answer_chunks(text_parts, prompt=12, completion=5, cache_n=4):
    chunks = [{"choices": [{"delta": {"content": part}}]} for part in text_parts]
    chunks.append(
        {
            "choices": [],
            "usage": {"prompt_tokens": prompt, "completion_tokens": completion},
            "timings": {"cache_n": cache_n},
        }
    )
    return sse(*chunks, "[DONE]")


def fake_llm(monkeypatch, body: bytes | None = None, status=200, error: Exception | None = None, seen=None):
    def handler(request: httpx.Request):
        if seen is not None:
            seen.append(json.loads(request.content))
        if error:
            raise error
        return httpx.Response(status, content=body or b"", headers={"content-type": "text/event-stream"})

    monkeypatch.setattr(llm, "transport", httpx.MockTransport(handler))


def collect(**kwargs):
    async def run():
        return [e async for e in llm.stream_chat([{"role": "user", "content": "selam"}], 64, 0.2, **kwargs)]

    return anyio.run(run)


# ---- İstemci (veritabanı gerekmez) ------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    "parts,expected",
    [
        (["<think>\n\n</think>\n\nMerhaba"], "\n\nMerhaba"),
        (["<thi", "nk>gizli düşünce</th", "ink>Görünen"], "Görünen"),
        (["a < b ve <t", "ag> kalır"], "a < b ve <tag> kalır"),
        (["<think>bitmeyen düşünce"], ""),
    ],
)
def test_think_filter_removes_thinking_even_across_chunks(parts, expected):
    f = llm.ThinkFilter()
    assert "".join(f.feed(p) for p in parts) + f.flush() == expected


def test_stream_yields_text_then_usage_and_turns_thinking_off(monkeypatch):
    seen = []
    fake_llm(monkeypatch, answer_chunks(["<think></think>Mer", "haba"]), seen=seen)
    events = collect()
    assert "".join(e.text for e in events if isinstance(e, llm.Delta)) == "Merhaba"
    assert events[-1] == llm.Usage(12, 5, 4)
    sent = seen[0]
    assert sent["stream"] is True and sent["stream_options"] == {"include_usage": True}
    assert sent["chat_template_kwargs"] == {"enable_thinking": False}
    assert sent["model"] == "qwen3-0.6b" and sent["max_tokens"] == 64


def test_cache_hits_never_exceed_prompt_tokens(monkeypatch):
    fake_llm(monkeypatch, answer_chunks(["x"], prompt=3, cache_n=9))
    assert collect()[-1] == llm.Usage(3, 5, 3)


def test_unreachable_server_is_reported_as_unavailable(monkeypatch):
    fake_llm(monkeypatch, error=httpx.ConnectError("refused"))
    with pytest.raises(llm.LLMUnavailable):
        collect()


def test_timeout_and_bad_answers_are_errors(monkeypatch):
    fake_llm(monkeypatch, error=httpx.ReadTimeout("slow"))
    with pytest.raises(llm.LLMTimeout):
        collect()
    fake_llm(monkeypatch, b"", status=500)
    with pytest.raises(llm.LLMError):
        collect()
    fake_llm(monkeypatch, sse({"choices": [{"delta": {"content": "eksik"}}]}, "[DONE]"))
    with pytest.raises(llm.LLMError, match="usage"):
        collect()


def test_stopping_the_stream_finishes_the_request_as_cancelled(monkeypatch):
    finished = []
    monkeypatch.setattr(
        routes, "finish", lambda pool, rid, status, usage=None, code=None: finished.append((rid, status, code))
    )

    async def endless(messages, max_tokens, temperature, target=None):
        yield llm.Delta("ilk parça")
        await anyio.sleep_forever()
        yield llm.Delta("hiç gelmez")

    monkeypatch.setattr(llm, "stream_chat", endless)
    body = routes.InferenceBody(modelId=1, messages=[{"role": "user", "content": "selam"}])

    async def run():
        stream = routes.answer(None, 7, body)
        assert (await stream.__anext__()).startswith("event: start")
        assert "ilk parça" in await stream.__anext__()
        await stream.aclose()  # kullanıcı durdurdu / bağlantı koptu

    anyio.run(run)
    assert finished == [(7, "cancelled", "client_cancelled")]


def test_request_body_rules():
    with pytest.raises(ValueError):
        routes.InferenceBody(modelId=1, messages=[{"role": "assistant", "content": "son mesaj kullanıcıdan olmalı"}])
    with pytest.raises(ValueError):
        routes.InferenceBody(modelId=1, messages=[{"role": "user", "content": "x"}], maxTokens=5000)


# ---- API (MySQL) ------------------------------------------------------------------------------------------------------


def events(response) -> list[tuple[str, dict]]:
    out = []
    for block in response.text.strip().split("\n\n"):
        lines = dict(line.split(": ", 1) for line in block.splitlines())
        out.append((lines["event"], json.loads(lines["data"])))
    return out


def sign_in(client, sql, kind: str, ident: int) -> None:
    """Issue the session cookie for an account, as the as_user fixture does."""
    from starlette.responses import Response

    from backend.identity import auth

    with auth.connect() as conn:
        row = auth.row_by_id(conn, kind, ident)
    response = Response()
    auth.issue_cookie(response, kind, row)
    client.cookies.clear()
    client.cookies.set(auth.COOKIE, response.headers["set-cookie"].split(";", 1)[0].split("=", 1)[1])


def new_individual(client, sql) -> str:
    """Sign up a fresh individual account (default project and key) and sign in on this client."""
    email = f"u3-{uuid.uuid4().hex[:10]}@example.test"
    client.cookies.clear()
    created = client.post(
        "/api/auth/signup",
        json={"kind": "individual", "fullName": "U3 Test", "email": email, "password": "u3-test-password"},
    )
    assert created.status_code == 201, created.text
    sign_in(
        client,
        sql,
        "individual",
        sql(
            "SELECT i.customer_id FROM individual_user i JOIN account a ON a.account_id = i.account_id WHERE a.email = %s",
            (email,),
        )[0]["customer_id"],
    )
    return email


def top_up(client, amount="2.00"):
    r = client.post(
        "/api/balance/topups", json={"amount": amount, "method": "saved", "reference": "u3_" + uuid.uuid4().hex}
    )
    assert r.status_code == 200, r.text


def ask(client, model_id=1, text="Merhaba"):
    return client.post("/api/inference", json={"modelId": model_id, "messages": [{"role": "user", "content": text}]})


def test_inference_requires_a_session(db_client):
    db_client.cookies.clear()
    assert ask(db_client).status_code == 401


def test_individual_without_credit_is_refused_before_streaming(db_client, sql, monkeypatch):
    fake_llm(monkeypatch, answer_chunks(["kullanılmamalı"]))
    email = new_individual(db_client, sql)
    response = ask(db_client)
    assert response.status_code == 402 and response.json()["error"] == "insufficient_credit"
    rows = sql(
        """SELECT COUNT(*) AS n FROM inference_request r JOIN api_key k ON k.key_id = r.key_id
                  JOIN project p ON p.project_id = k.project_id JOIN individual_user iu ON iu.customer_id = p.customer_id
                  JOIN account a ON a.account_id = iu.account_id WHERE a.email = %s""",
        (email,),
    )
    assert rows[0]["n"] == 0


def test_streamed_answer_is_recorded_with_real_tokens_and_charged(db_client, sql, monkeypatch):
    fake_llm(monkeypatch, answer_chunks(["<think>\n</think>\n\nMer", "haba", "!"], prompt=12, completion=5, cache_n=4))
    email = new_individual(db_client, sql)
    top_up(db_client, "2.00")
    response = ask(db_client, model_id=1)
    assert response.status_code == 200 and response.headers["content-type"].startswith("text/event-stream")
    got = events(response)
    assert [name for name, _ in got] == ["start", "delta", "delta", "delta", "done"]
    assert got[0][1]["servedModel"] == "qwen3-0.6b"
    assert "".join(d["text"] for name, d in got if name == "delta") == "Merhaba!"
    done = got[-1][1]
    assert (done["status"], done["inputTokens"], done["outputTokens"], done["cacheHitTokens"]) == ("success", 12, 5, 4)

    row = sql(
        """SELECT r.status, r.served_by, r.local_model, r.input_tokens, r.output_tokens, r.cache_hit_tokens, r.cost, r.reserved_amount,
                        fn_inference_cost(12, 5, 4, p.input_price, p.output_price, p.cache_hit_price) AS expected,
                        p.model_id, fn_customer_available_credit(c.customer_id) AS available
                 FROM inference_request r JOIN model_price p ON p.price_id = r.price_id
                 JOIN api_key k ON k.key_id = r.key_id JOIN project pr ON pr.project_id = k.project_id
                 JOIN customer c ON c.customer_id = pr.customer_id
                 JOIN individual_user iu ON iu.customer_id = c.customer_id JOIN account a ON a.account_id = iu.account_id
                 WHERE r.request_id = %s AND a.email = %s""",
        (int(done["requestId"]), email),
    )[0]
    assert (row["status"], row["served_by"], row["local_model"], row["model_id"]) == (
        "success",
        "local",
        "qwen3-0.6b",
        1,
    )
    assert (row["input_tokens"], row["output_tokens"], row["cache_hit_tokens"]) == (12, 5, 4)
    assert row["cost"] == row["expected"] == Decimal(done["cost"])
    assert row["reserved_amount"] == Decimal("1")
    assert row["available"] == Decimal("2") - row["cost"]  # ayrım kalktı, yalnızca gerçek maliyet düştü


def test_model_server_down_records_an_uncharged_error(db_client, sql, monkeypatch):
    fake_llm(monkeypatch, error=httpx.ConnectError("refused"))
    new_individual(db_client, sql)
    top_up(db_client, "1.00")
    got = events(ask(db_client))
    assert [name for name, _ in got] == ["start", "error"]
    assert got[1][1]["error"] == "llm_unavailable"
    row = sql(
        "SELECT status, error_code, cost FROM inference_request WHERE request_id = %s", (int(got[1][1]["requestId"]),)
    )[0]
    assert (row["status"], row["error_code"], row["cost"]) == ("error", "llm_unavailable", Decimal("0"))


def test_inactive_or_unknown_model_is_refused(db_client, sql, monkeypatch):
    fake_llm(monkeypatch, answer_chunks(["x"]))
    new_individual(db_client, sql)
    top_up(db_client, "1.00")
    assert ask(db_client, model_id=999999).json()["error"] == "model_not_found"


def test_viewer_cannot_create_a_workspace_key(db_client, sql, monkeypatch):
    from argon2 import PasswordHasher

    fake_llm(monkeypatch, answer_chunks(["x"]))
    email = f"u3-viewer-{uuid.uuid4().hex[:8]}@example.test"
    sql("INSERT INTO account (account_type, email) VALUES ('org_user', %s)", (email,))
    sql(
        "INSERT INTO account_credential (account_id, password_hash) VALUES (LAST_INSERT_ID(), %s)",
        (PasswordHasher().hash("u3-viewer-password"),),
    )
    sql(
        "INSERT INTO org_user (organization_id, account_id, full_name, role)"
        " SELECT 1, account_id, 'U3 Viewer', 'viewer' FROM account WHERE email = %s",
        (email,),
    )
    user_id = sql(
        "SELECT u.user_id FROM org_user u JOIN account a ON a.account_id = u.account_id WHERE a.email = %s", (email,)
    )[0]["user_id"]
    sql("INSERT INTO org_user_team (user_id, team_id, organization_id) VALUES (%s, 1, 1)", (user_id,))
    sign_in(db_client, sql, "organization", user_id)
    response = ask(db_client)
    assert response.status_code == 403


def test_member_outside_a_project_gets_404(as_user, monkeypatch):
    fake_llm(monkeypatch, answer_chunks(["x"]))
    client = as_user("organization", 2)  # geliştirici; seed'de yalnızca Platform takımında
    response = client.post(
        "/api/inference", json={"modelId": 1, "projectId": 3, "messages": [{"role": "user", "content": "selam"}]}
    )
    assert response.status_code == 404


def test_member_with_own_key_streams(as_user, sql, monkeypatch):
    fake_llm(monkeypatch, answer_chunks(["Tamam"]))
    client = as_user("organization", 2)
    sql(
        "INSERT INTO api_key (project_id, label, key_hash, key_hint) VALUES (1, 'u3-member', SHA2(%s, 256), 'u3mb')",
        (uuid.uuid4().hex,),
    )
    sql("INSERT INTO api_key_owner (key_id, owner_user_id) VALUES (LAST_INSERT_ID(), 2)")
    got = events(
        client.post(
            "/api/inference", json={"modelId": 3, "projectId": 1, "messages": [{"role": "user", "content": "selam"}]}
        )
    )
    assert got[-1][0] == "done"
    row = sql(
        """SELECT o.owner_user_id, r.reserved_amount FROM inference_request r JOIN api_key_owner o ON o.key_id = r.key_id
                 WHERE r.request_id = %s""",
        (int(got[-1][1]["requestId"]),),
    )[0]
    assert (row["owner_user_id"], row["reserved_amount"]) == (2, Decimal("0"))  # kurumsal: ayırma yok
