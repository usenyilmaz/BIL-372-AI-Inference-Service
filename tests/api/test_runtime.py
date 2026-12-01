"""U4: eşzamanlılık slotları, heartbeat ve zaman aşımı temizliği. llama-server yerine httpx.MockTransport.
Veritabanlı testler UKUS_TEST_MYSQL=1 ister."""

import asyncio
import uuid

import anyio
import pytest
from test_inference import answer_chunks, ask, events, fake_llm, new_individual, top_up  # aynı klasör (pytest sys.path)

from backend.inference import llm, routes, runtime

# ---- Slotlar, heartbeat, temizlik (veritabanı gerekmez) ---------------------------------------------------------


def test_slots_refuse_instead_of_waiting():
    slots = runtime.Slots(2)
    assert slots.try_acquire() and slots.try_acquire()
    assert not slots.try_acquire() and slots.available == 0
    slots.release()
    assert slots.available == 1 and slots.try_acquire()
    for _ in range(3):
        slots.release()
    assert slots.available == 2  # fazladan bırakma sayacı bozmaz


def test_slot_count_comes_from_the_environment(monkeypatch):
    monkeypatch.setenv("LLM_SLOTS", "1")
    assert runtime.slots_from_env().size == 1
    monkeypatch.setenv("LLM_SLOTS", "0")
    assert runtime.slots_from_env().size == 1  # en az bir slot


def test_keep_alive_beats_until_the_request_is_no_longer_running(monkeypatch):
    answers = iter([True, True, False])
    calls = []
    monkeypatch.setattr(runtime, "heartbeat", lambda pool, rid: calls.append(rid) or next(answers))

    async def run():
        expired = asyncio.Event()
        await asyncio.wait_for(runtime.keep_alive("pool", 5, expired, interval=0.01), 2)
        return expired.is_set()

    assert anyio.run(run) is True and calls == [5, 5, 5]


def body():
    return routes.InferenceBody(modelId=1, messages=[{"role": "user", "content": "selam"}])


def record_finish(monkeypatch):
    finished = []
    monkeypatch.setattr(
        routes, "finish", lambda pool, rid, status, usage=None, code=None: finished.append((status, code)) or ("x", 0)
    )
    return finished


async def drain(stream):
    return [chunk async for chunk in stream]


@pytest.mark.parametrize("outcome,expected", [("ok", [("success", None)]), ("down", [("error", "llm_unavailable")])])
def test_the_slot_is_released_when_the_stream_ends(monkeypatch, outcome, expected):
    import httpx

    if outcome == "ok":
        fake_llm(monkeypatch, answer_chunks(["selam"]))
    else:
        fake_llm(monkeypatch, error=httpx.ConnectError("refused"))
    finished = record_finish(monkeypatch)
    monkeypatch.setattr(runtime, "keep_alive", lambda *a, **k: asyncio.sleep(3600))
    slots = runtime.Slots(1)
    assert slots.try_acquire()
    anyio.run(drain, routes.answer("pool", 1, body(), slots))
    assert finished == expected and slots.available == 1


def test_the_slot_is_released_when_the_user_stops(monkeypatch):
    finished = record_finish(monkeypatch)
    monkeypatch.setattr(runtime, "keep_alive", lambda *a, **k: asyncio.sleep(3600))

    async def endless(messages, max_tokens, temperature):
        yield llm.Delta("ilk")
        await asyncio.sleep(3600)
        yield llm.Delta("gelmez")

    monkeypatch.setattr(llm, "stream_chat", endless)
    slots = runtime.Slots(1)
    slots.try_acquire()

    async def run():
        stream = routes.answer("pool", 1, body(), slots)
        await stream.__anext__()
        await stream.__anext__()
        await stream.aclose()

    anyio.run(run)
    assert finished == [("cancelled", "client_cancelled")] and slots.available == 1


def test_a_reaped_request_stops_streaming_without_a_charge(monkeypatch):
    finished = record_finish(monkeypatch)

    async def expire_now(pool, rid, expired, interval=None):
        expired.set()

    monkeypatch.setattr(runtime, "keep_alive", expire_now)

    async def slow(messages, max_tokens, temperature):
        yield llm.Delta("ilk")
        await asyncio.sleep(0.05)
        yield llm.Delta("ikinci")
        yield llm.Usage(1, 2, 0)

    monkeypatch.setattr(llm, "stream_chat", slow)
    slots = runtime.Slots(1)
    slots.try_acquire()
    chunks = anyio.run(drain, routes.answer("pool", 9, body(), slots))
    assert "request_expired" in chunks[-1] and not any("event: done" in c for c in chunks)
    assert finished == [] and slots.available == 1  # kayıt zaten kapandı; finish çağrılmaz


def test_reaper_calls_the_cleanup_on_its_interval(monkeypatch):
    calls = []
    monkeypatch.setattr(runtime.db, "configured", lambda: True)
    monkeypatch.setattr(runtime, "reap", lambda pool, timeout: calls.append(timeout) or 0)

    async def run():
        task = asyncio.create_task(runtime.reaper("pool", interval=0.01, timeout=300))
        await asyncio.sleep(0.08)
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)

    anyio.run(run)
    assert len(calls) >= 2 and set(calls) == {300}


def test_reaper_can_be_turned_off():
    anyio.run(lambda: asyncio.wait_for(runtime.reaper("pool", interval=0), 1))  # hemen döner


# ---- API ve veritabanı -------------------------------------------------------------------------------------------


def test_config_tells_the_ui_which_model_answers(db_client, sql, monkeypatch):
    new_individual(db_client, sql)
    monkeypatch.setenv("LLM_MODEL", "tiny-model")
    cfg = db_client.get("/api/inference/config").json()
    assert cfg["beta"] is True and cfg["servedModel"] == "tiny-model"
    assert cfg["slots"] == db_client.app.state.llm_slots.size


def test_busy_model_server_refuses_without_opening_a_request(db_client, sql, monkeypatch):
    fake_llm(monkeypatch, answer_chunks(["x"]))
    email = new_individual(db_client, sql)
    top_up(db_client, "1.00")
    slots = db_client.app.state.llm_slots
    taken = 0
    while slots.try_acquire():
        taken += 1
    try:
        busy = ask(db_client)
        assert busy.status_code == 503 and "meşgul" in busy.json()["message"]
        count = sql(
            """SELECT COUNT(*) AS n FROM inference_request r JOIN api_key k ON k.key_id = r.key_id
                       JOIN project p ON p.project_id = k.project_id JOIN customer c ON c.customer_id = p.customer_id
                       WHERE c.email = %s""",
            (email,),
        )[0]["n"]
        assert count == 0
    finally:
        for _ in range(taken):
            slots.release()
    assert [name for name, _ in events(ask(db_client))][-1] == "done"
    assert slots.available == slots.size  # akış bitince slot geri geldi


def test_refused_reservation_gives_the_slot_back(db_client, sql, monkeypatch):
    fake_llm(monkeypatch, answer_chunks(["x"]))
    new_individual(db_client, sql)  # bakiye yok
    slots = db_client.app.state.llm_slots
    assert ask(db_client).status_code == 402
    assert slots.available == slots.size


def test_heartbeat_and_reaper_against_the_database(db_client, sql):
    pool = db_client.app.state.pool
    key = sql("SELECT key_id FROM api_key WHERE project_id = 1 AND revoked_at IS NULL ORDER BY key_id LIMIT 1")[0][
        "key_id"
    ]
    sql(
        """INSERT INTO inference_request (idempotency_key, key_id, price_id, status, max_instances_at_request,
           created_at, started_at, last_heartbeat_at) VALUES (%s, %s, 2, 'running', 4,
           UTC_TIMESTAMP(6) - INTERVAL 1 HOUR, UTC_TIMESTAMP(6) - INTERVAL 1 HOUR, UTC_TIMESTAMP(6) - INTERVAL 1 HOUR)""",
        (uuid.uuid4().hex, key),
    )
    stale = sql("SELECT MAX(request_id) AS id FROM inference_request")[0]["id"]
    sql(
        """INSERT INTO inference_request (idempotency_key, key_id, price_id, status, max_instances_at_request,
           created_at, started_at, last_heartbeat_at) VALUES (%s, %s, 2, 'running', 4,
           UTC_TIMESTAMP(6) - INTERVAL 1 HOUR, UTC_TIMESTAMP(6) - INTERVAL 1 HOUR, UTC_TIMESTAMP(6) - INTERVAL 1 HOUR)""",
        (uuid.uuid4().hex, key),
    )
    alive = sql("SELECT MAX(request_id) AS id FROM inference_request")[0]["id"]

    assert runtime.heartbeat(pool, alive) is True  # heartbeat zamanı ilerler, temizlik dokunmaz
    assert runtime.reap(pool, 300) >= 1
    rows = {
        r["request_id"]: r
        for r in sql(
            "SELECT request_id, status, cost FROM inference_request WHERE request_id IN (%s, %s)", (stale, alive)
        )
    }
    assert rows[stale]["status"] == "error" and rows[stale]["cost"] == 0
    assert rows[alive]["status"] == "running"
    assert runtime.heartbeat(pool, stale) is False  # kapanmış istek için heartbeat "canlı değil" der
    sql(
        "UPDATE inference_request SET status = 'cancelled', finished_at = UTC_TIMESTAMP(6) WHERE request_id = %s",
        (alive,),
    )
