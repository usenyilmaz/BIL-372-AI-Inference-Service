"""Ural'ın elle yazacağı sorguların testleri (backend/catalog/hand.py). CI bunları çalıştırmaz (pytest -m "not hand").

    pytest -m hand -k U_H1      # yalnızca U-H1
    pytest -m hand -k U_H       # Ural'ın hepsi

MySQL ister (UKUS_TEST_MYSQL=1). Seed: Anthropic (Claude Sonnet, Claude Haiku) ve OpenAI (GPT-4o); şema diğer
testlerle paylaşılır, bu yüzden testler kendi eklediği satırları benzersiz adlarla ayırır.
"""
import json
import uuid
from decimal import Decimal

import httpx
import pytest

from backend.catalog import keys

pytestmark = pytest.mark.hand


def test_U_H1_catalog_lists_active_models_with_current_and_next_price(as_user, sql):
    tag = uuid.uuid4().hex[:6]
    # Yayında, şu an geçerli fiyatı ve planlanmış bir sonraki fiyatı olan bir model.
    sql("INSERT INTO ai_model (provider_id, name) VALUES (2, %s)", (f"U-H1 Future {tag}",))
    future = sql("SELECT model_id FROM ai_model WHERE name = %s", (f"U-H1 Future {tag}",))[0]["model_id"]
    sql("""INSERT INTO model_price (model_id, input_price, output_price, cache_hit_price, valid_from) VALUES
           (%s, 1, 2, 0.1, '2020-01-01'), (%s, 0.5, 1, 0.05, '2020-06-01'), (%s, 3, 4, 0.3, '2099-01-01'),
           (%s, 9, 9, 0.9, '2099-06-01')""", (future, future, future, future))
    # Yayından kaldırılmış bir model ve henüz fiyatı başlamamış bir model listede olmamalı.
    sql("INSERT INTO ai_model (provider_id, name, is_active) VALUES (2, %s, FALSE)", (f"U-H1 Off {tag}",))
    off = sql("SELECT model_id FROM ai_model WHERE name = %s", (f"U-H1 Off {tag}",))[0]["model_id"]
    sql("INSERT INTO model_price (model_id, input_price, output_price, cache_hit_price, valid_from) VALUES (%s, 1, 1, 1, '2020-01-01')", (off,))
    sql("INSERT INTO ai_model (provider_id, name) VALUES (2, %s)", (f"U-H1 Later {tag}",))
    later = sql("SELECT model_id FROM ai_model WHERE name = %s", (f"U-H1 Later {tag}",))[0]["model_id"]
    sql("INSERT INTO model_price (model_id, input_price, output_price, cache_hit_price, valid_from) VALUES (%s, 1, 1, 1, '2099-01-01')", (later,))

    response = as_user("individual", 2).get("/api/models")
    assert response.status_code == 200, response.text
    rows = response.json()
    by_id = {r["id"]: r for r in rows}
    assert off not in by_id and later not in by_id

    sonnet = by_id[1]
    assert (sonnet["name"], sonnet["providerId"], sonnet["providerName"]) == ("Claude Sonnet", 1, "Anthropic")
    assert [Decimal(sonnet[k]) for k in ("inputPrice", "outputPrice", "cacheHitPrice")] == [Decimal(3), Decimal(15), Decimal("0.3")]
    assert sonnet["priceValidFrom"].startswith("2026-09-30T21:00:00")
    assert sonnet["nextInputPrice"] is None and sonnet["nextValidFrom"] is None

    f = by_id[future]
    assert [Decimal(f[k]) for k in ("inputPrice", "outputPrice", "cacheHitPrice")] == [Decimal("0.5"), Decimal(1), Decimal("0.05")]
    assert f["priceValidFrom"].startswith("2020-06-01")
    assert [Decimal(f[k]) for k in ("nextInputPrice", "nextOutputPrice", "nextCacheHitPrice")] == [Decimal(3), Decimal(4), Decimal("0.3")]
    assert f["nextValidFrom"].startswith("2099-01-01")            # en yakın planlanmış dönem

    order = [(r["providerName"], r["name"]) for r in rows]
    assert order == sorted(order)
    assert [n for p, n in order if p == "Anthropic"][:2] == ["Claude Haiku", "Claude Sonnet"]


def test_U_H5_insert_api_key_stores_only_the_digest(as_user, sql):
    from backend.catalog import hand
    from backend.db import Pool
    plain, key_hash, hint = keys.generate()
    with Pool(1).connection() as conn:
        key_id = hand.insert_api_key(conn, 1, 2, "u-h5", key_hash, hint)
        assert isinstance(key_id, int)
        row = sql("SELECT project_id, owner_user_id, label, key_hash, key_hint, revoked_at FROM api_key WHERE key_id = %s", (key_id,))[0]
        assert row == {"project_id": 1, "owner_user_id": 2, "label": "u-h5", "key_hash": key_hash, "key_hint": hint, "revoked_at": None}
        assert sql("SELECT COUNT(*) AS n FROM api_key WHERE key_hash = %s", (plain,))[0]["n"] == 0
        individual = hand.insert_api_key(conn, 3, None, "u-h5-personal", keys.digest(plain + "x"), "abcd")
        assert sql("SELECT owner_user_id FROM api_key WHERE key_id = %s", (individual,))[0]["owner_user_id"] is None

        import pymysql
        with pytest.raises(pymysql.MySQLError) as same:
            hand.insert_api_key(conn, 1, 2, "u-h5-again", key_hash, hint)
        assert same.value.args[0] == 1062
        with pytest.raises(pymysql.MySQLError) as foreign:
            hand.insert_api_key(conn, 3, 2, "u-h5-wrong-org", keys.digest(plain + "y"), "wxyz")
        assert foreign.value.args[0] % 65536 == 45114


def test_U_H5_workspace_creates_the_members_own_key_on_first_use(as_user, sql, monkeypatch):
    from backend.inference import llm
    body = "".join(f"data: {json.dumps(c)}\n\n" for c in (
        {"choices": [{"delta": {"content": "Selam"}}]},
        {"choices": [], "usage": {"prompt_tokens": 3, "completion_tokens": 1}})) + "data: [DONE]\n\n"
    monkeypatch.setattr(llm, "transport", httpx.MockTransport(lambda r: httpx.Response(200, content=body.encode())))
    sql("UPDATE api_key SET revoked_at = UTC_TIMESTAMP(6) WHERE owner_user_id = 1 AND revoked_at IS NULL")
    client = as_user("organization", 1)                      # yönetici, kendi etkin anahtarı yok
    first = client.post("/api/inference", json={"modelId": 1, "projectId": 2, "messages": [{"role": "user", "content": "selam"}]})
    assert first.status_code == 200, first.text
    owned = sql("SELECT key_id, project_id, label FROM api_key WHERE owner_user_id = 1 AND revoked_at IS NULL")
    assert len(owned) == 1 and owned[0]["project_id"] == 2
    again = client.post("/api/inference", json={"modelId": 1, "projectId": 2, "messages": [{"role": "user", "content": "yine"}]})
    assert again.status_code == 200
    assert len(sql("SELECT key_id FROM api_key WHERE owner_user_id = 1 AND revoked_at IS NULL")) == 1   # ikinci anahtar yok
