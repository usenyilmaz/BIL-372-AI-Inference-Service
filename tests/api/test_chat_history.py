from test_inference import answer_chunks, ask, fake_llm, new_individual, sign_in, top_up
from test_openai import complete, signup


def test_private_history(db_client, sql, monkeypatch):
    client = db_client
    fake_llm(monkeypatch, answer_chunks(["private answer"]))
    email = new_individual(client, sql)
    account = sql("SELECT account_id FROM account WHERE email=%s", (email,))[0]["account_id"]
    top_up(client)
    project = client.get("/api/projects").json()[0]["id"]
    url = f"/api/chat/sessions?projectId={project}"
    assert client.get("/api/chat/settings").json() == {"enabled": False, "retentionDays": 30}
    assert "event: done" in ask(client).text
    assert client.get(url).json() == []
    assert client.put("/api/chat/settings", json={"enabled":True,"retentionDays":1}).is_success
    payload = {"modelId":1,"projectId":project,"sessionId":"test-session",
               "messages":[{"role":"user","content":"private question"}]}
    result = client.post("/api/inference",json=payload)
    assert "event: done" in result.text
    assert [s["id"] for s in client.get(url).json()] == ["test-session"]
    detail = "/api/chat/sessions/test-session"
    assert [m["content"] for m in client.get(detail).json()] == ["private question","private answer"]
    raw = sql("SELECT content_encrypted FROM chat_message WHERE account_id=%s", (account,))
    assert len(raw) == 2 and all(r["content_encrypted"].startswith("v1:") for r in raw)
    assert all("private" not in r["content_encrypted"] for r in raw)
    other = new_individual(client, sql)
    assert other != email
    assert client.get(detail).status_code == client.delete(detail).status_code == 404
    customer = sql("SELECT customer_id FROM individual_user WHERE account_id=%s",(account,))[0]["customer_id"]
    sign_in(client,sql,"individual",customer)
    assert client.delete(detail).status_code == 204
    assert client.get(detail).status_code == 404
    assert "event: done" in client.post("/api/inference",json=payload).text
    sql("UPDATE chat_message SET created_at=UTC_TIMESTAMP()-INTERVAL 2 DAY WHERE account_id=%s",(account,))
    assert client.get(url).json() == []
    assert client.get(detail).json() == []
    assert client.put("/api/chat/settings",json={"enabled":False,"retentionDays":30}).is_success
    assert not sql("SELECT * FROM chat_message WHERE account_id=%s",(account,))


def test_external_opt_out_and_disabled_account(db_client,sql,monkeypatch):
    fake_llm(monkeypatch, answer_chunks(["secret reply"]))
    key = signup(db_client,sql)
    import hashlib
    row = sql("SELECT i.account_id FROM api_key k JOIN project p USING(project_id) "
              "JOIN individual_user i USING(customer_id) WHERE k.key_hash=%s",(hashlib.sha256(key.encode()).hexdigest(),))[0]
    aid = row["account_id"]
    sql("UPDATE account SET chat_enabled=1 WHERE account_id=%s",(aid,))
    assert complete(db_client,key,store=False).status_code == 200
    assert not sql("SELECT 1 FROM chat_message WHERE account_id=%s",(aid,))
    response = complete(db_client,key)
    assert response.status_code == 200 and response.json()["ukus"]["session_id"]
    assert len(sql("SELECT 1 FROM chat_message WHERE account_id=%s",(aid,))) == 2
    sql("UPDATE account SET disabled_at=UTC_TIMESTAMP() WHERE account_id=%s",(aid,))
    assert not sql("SELECT 1 FROM chat_session WHERE account_id=%s",(aid,))
