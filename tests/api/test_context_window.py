import asyncio

import httpx

from backend.inference import llm


def test_catalog_fallback_and_runtime_limits(monkeypatch):
    llm._context.clear()
    llm.forget()
    responses = {"/props": {"default_generation_settings": {"n_ctx": 2048}},
                 "/v1/models": {"data": [{"id": "example", "max_model_len": 3072}]}}
    monkeypatch.setattr(llm, "transport", httpx.MockTransport(
        lambda request: httpx.Response(200, json=responses[request.url.path])))
    assert asyncio.run(llm.local_context()) == 2048
    server = llm.provider_target("http://example.test/v1", None, "example", "Provider")
    assert asyncio.run(llm.probe(server))
    assert llm.advertised_context(server.base_url, "example") == 3072
    assert llm.advertised_context(server.base_url, "unknown") is None
    llm._context.clear()
    responses["/props"] = {}
    assert asyncio.run(llm.local_context()) is None
    llm._context.clear()
    llm.forget()
