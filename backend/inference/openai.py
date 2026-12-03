"""OpenAI uyumlu dış API (U7, A9): POST /v1/chat/completions, `Authorization: Bearer uk_...`.

    from openai import OpenAI
    client = OpenAI(api_key=os.environ["UKUS_API_KEY"], base_url="http://<sunucu>:8000/v1")
    client.chat.completions.create(model="Claude Sonnet", messages=[{"role": "user", "content": "Merhaba"}])

Çalışma alanıyla aynı yol: slot → sp_inference_reserve (kapasite, ön ödemeli bakiye, fiyat) → llama-server →
sp_inference_finish. Oturum çerezi kullanılmaz; müşteri anahtardan gelir (anahtar → proje → müşteri).
`model` katalogdaki model adıdır (ör. "Claude Sonnet") ya da model kimliği ("1"). Beta: yanıtı her zaman yerel model
üretir; cevaptaki `ukus.served_model` bunu, `ukus.cost` ücreti gösterir. Ücret seçilen modelin fiyatıyladır.
Hatalar OpenAI biçimindedir: {"error": {"message", "type", "code"}}.
İstek tekrarına karşı isteğe bağlı `Idempotency-Key` başlığı: aynı anahtarla ikinci istek ikinci kayıt açmaz (409).
"""

import json
import time
import uuid
from contextlib import aclosing
from typing import Annotated, Literal

import anyio.from_thread
import pymysql
from fastapi import APIRouter, Header, Request
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, ValidationError
from starlette.concurrency import run_in_threadpool

from .. import errors
from ..catalog import keys
from ..db import call, errno
from . import llm
from .routes import fallback_key, model_endpoint, stream_events

router = APIRouter(prefix="/v1", tags=["openai"])


class Part(BaseModel):
    model_config = ConfigDict(extra="ignore")
    type: Literal["text"]
    text: str


class Message(BaseModel):
    model_config = ConfigDict(extra="ignore")
    role: Literal["system", "user", "assistant"]
    content: Annotated[str, StringConstraints(max_length=20000)] | list[Part]

    def text(self) -> str:
        return self.content if isinstance(self.content, str) else "".join(p.text for p in self.content)


class StreamOptions(BaseModel):
    model_config = ConfigDict(extra="ignore")
    include_usage: bool = False


class Completion(BaseModel):
    """Yalnızca kullanılan alanlar okunur; OpenAI istemcilerinin gönderdiği diğer alanlar yok sayılır."""

    model_config = ConfigDict(extra="ignore")
    model: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    messages: list[Message] = Field(min_length=1, max_length=50)
    store: bool = True  # The account must also explicitly enable storage.
    stream: bool = False
    stream_options: StreamOptions | None = None
    max_tokens: int | None = Field(default=None, ge=1, le=4096)
    max_completion_tokens: int | None = Field(default=None, ge=1, le=4096)
    temperature: float = Field(default=0.7, ge=0, le=2)


class Refusal(Exception):
    def __init__(self, status: int, message: str, kind: str, code: str):
        self.status, self.message, self.kind, self.code = status, message, kind, code


def failure(status: int, message: str, kind: str, code: str) -> JSONResponse:
    return JSONResponse({"error": {"message": message, "type": kind, "code": code}}, status_code=status)


KIND = {
    400: "invalid_request_error",
    401: "authentication_error",
    402: "insufficient_credit",
    403: "permission_error",
    404: "not_found_error",
    409: "conflict_error",
    429: "rate_limit_error",
    503: "server_error",
}


def from_mysql(exc: pymysql.MySQLError) -> Refusal:
    code = errno(exc)
    if code in (45102, 45103):
        return Refusal(401, "API anahtarı geçersiz ya da iptal edilmiş.", "authentication_error", "invalid_api_key")
    if code == 45101:
        return Refusal(429, errors.MYSQL_ERRORS[code][2], "rate_limit_error", "capacity_full")
    if code in errors.MYSQL_ERRORS:
        status, slug, message = errors.MYSQL_ERRORS[code]
        return Refusal(status, message, KIND.get(status, "invalid_request_error"), slug)
    raise exc


def resolve(pool, plain_key: str, model: str, idempotency_key: str) -> tuple[int, str, llm.Target, int, int]:
    """Key and catalog model → reserved request id, the model's catalog name, the server that answers it, key id and
    model id (the last two let a provider-server failure reserve a local fallback request, #46).
    Runs in a worker thread; the provider-server probe (async) is awaited through anyio.from_thread."""
    with pool.connection() as conn, conn.cursor() as cur:
        cur.execute("SELECT key_id, revoked_at FROM api_key WHERE key_hash = %s", (keys.digest(plain_key),))
        key = cur.fetchone()
        if not key or key["revoked_at"] is not None:
            raise Refusal(401, "API anahtarı geçersiz ya da iptal edilmiş.", "authentication_error", "invalid_api_key")
        if model.isdigit():
            cur.execute("SELECT model_id, name FROM ai_model WHERE model_id = %s", (int(model),))
        else:
            cur.execute("SELECT model_id, name FROM ai_model WHERE name = %s", (model,))
        found = cur.fetchall()
        if not found:
            raise Refusal(404, f"Model bulunamadı: {model}", "not_found_error", "model_not_found")
        if len(found) > 1:
            raise Refusal(
                400,
                f"Bu adla birden fazla model var; model kimliğini kullanın: {', '.join(str(m['model_id']) for m in found)}",
                "invalid_request_error",
                "model_ambiguous",
            )
        target = anyio.from_thread.run(llm.choose, model_endpoint(conn, found[0]["model_id"]))
        try:
            request_id, _status, replayed = call(
                conn,
                "sp_inference_reserve",
                (key["key_id"], found[0]["model_id"], idempotency_key, target.served_by, target.local_model),
                out=3,
            )
        except pymysql.MySQLError as exc:
            raise from_mysql(exc) from exc
    if replayed:
        raise Refusal(409, "Bu Idempotency-Key ile istek zaten gönderildi.", "conflict_error", "duplicate_request")
    return int(request_id), found[0]["name"], target, int(key["key_id"]), int(found[0]["model_id"])


def reserve_fallback(pool, key_id: int, model_id: int, idempotency_key: str, local: llm.Target) -> int:
    """Yerel yedek için yeni istek kaydı (served_by='fallback'); sağlayıcı sunucusu koptuğunda stream_events çağırır."""
    with pool.connection() as conn:
        request_id, _status, _replayed = call(
            conn,
            "sp_inference_reserve",
            (key_id, model_id, fallback_key(idempotency_key), local.served_by, local.local_model),
            out=3,
        )
    return int(request_id)


def usage(done: dict) -> dict:
    return {
        "prompt_tokens": done["inputTokens"],
        "completion_tokens": done["outputTokens"],
        "total_tokens": done["inputTokens"] + done["outputTokens"],
        "prompt_tokens_details": {"cached_tokens": done["cacheHitTokens"]},
    }


def extra(done: dict | None, request_id: int, target: llm.Target) -> dict:
    return {
        **({"session_id": done["storedSessionId"]} if done and done.get("storedSessionId") else {}),
        "request_id": str(request_id),
        "served_model": target.served,
        "served_by": target.by,
        "fallback": target.fallback,
        "cost": done["cost"] if done else "0.00000000",
    }


@router.post("/chat/completions")
async def chat_completions(
    request: Request,
    authorization: str | None = Header(default=None),
    idempotency_key: str | None = Header(default=None),
):
    scheme, _, token = (authorization or "").partition(" ")
    if scheme.lower() != "bearer" or not token.startswith("uk_"):
        return failure(401, "Authorization: Bearer uk_... başlığı gerekli.", "authentication_error", "missing_api_key")
    try:
        body = Completion.model_validate(await request.json())
    except (ValidationError, json.JSONDecodeError, UnicodeDecodeError):
        return failure(
            400, "İstek gövdesi geçersiz: model ve messages gerekli.", "invalid_request_error", "invalid_body"
        )
    if body.messages[-1].role != "user":
        return failure(400, "Son mesaj kullanıcıdan (role=user) olmalı.", "invalid_request_error", "invalid_body")
    if idempotency_key is not None and not (
        8 <= len(idempotency_key) <= 128 and idempotency_key.replace("-", "").replace("_", "").isalnum()
    ):
        return failure(
            400,
            "Idempotency-Key 8–128 harf, rakam, - ya da _ olmalı.",
            "invalid_request_error",
            "invalid_idempotency_key",
        )

    pool, slots = request.app.state.pool, request.app.state.llm_slots
    if not slots.try_acquire():
        return failure(
            429,
            "Model sunucusu şu an meşgul (bütün slotlar dolu). Biraz sonra tekrar deneyin.",
            "rate_limit_error",
            "llm_busy",
        )
    try:
        key = idempotency_key or uuid.uuid4().hex
        request_id, model_name, target, key_id, model_id = await run_in_threadpool(
            resolve, pool, token, body.model, key
        )
    except Refusal as r:
        slots.release()
        return failure(r.status, r.message, r.kind, r.code)
    except BaseException:
        slots.release()
        raise

    messages = [{"role": m.role, "content": m.text()} for m in body.messages]
    max_tokens = body.max_completion_tokens or body.max_tokens or 512
    completion_id, created = f"chatcmpl-{request_id}", int(time.time())
    # Yanıtı gerçekten veren kayıt: sağlayıcı sunucusu koparsa "fallback" olayıyla yerel yedeğe geçer (#46).
    current = {"request_id": request_id, "target": target}

    def refallback(local: llm.Target) -> int:
        current["target"] = local
        current["request_id"] = reserve_fallback(pool, key_id, model_id, key, local)
        return current["request_id"]

    # Akışsız cevapta metin henüz istemciye gitmedi: her an yedeğe geçilebilir. Akışlı cevapta gönderilmiş metin geri
    # alınamaz; yedeğe yalnızca ilk metinden önce geçilir.
    events = stream_events(
        pool,
        request_id,
        messages,
        max_tokens,
        body.temperature,
        slots,
        target,
        refallback,
        restart_after_text=not body.stream,
        allow_storage=body.store,
    )

    if not body.stream:
        text, done, error = [], None, None
        async with aclosing(events) as stream:
            async for name, data in stream:
                if name == "fallback":
                    text.clear()
                elif name == "delta":
                    text.append(data["text"])
                elif name == "done":
                    done = data
                elif name == "error":
                    error = data
        if error:
            if error["error"] == "context_exceeded":
                return failure(400, error["message"], "invalid_request_error", "context_length_exceeded")
            status = 504 if error["error"] in ("llm_timeout", "request_expired") else 502
            return failure(status, error["message"], "server_error", error["error"])
        return {
            "id": completion_id,
            "object": "chat.completion",
            "created": created,
            "model": model_name,
            "choices": [
                {"index": 0, "message": {"role": "assistant", "content": "".join(text)}, "finish_reason": "stop"}
            ],
            "usage": usage(done),
            "ukus": extra(done, current["request_id"], current["target"]),
        }

    include_usage = bool(body.stream_options and body.stream_options.include_usage)

    def chunk(delta: dict, finish_reason=None, **more) -> str:
        data = {
            "id": completion_id,
            "object": "chat.completion.chunk",
            "created": created,
            "model": model_name,
            "choices": [{"index": 0, "delta": delta, "finish_reason": finish_reason}],
            **more,
        }
        return f"data: {json.dumps(data, ensure_ascii=False)}\n\n"

    async def sse():
        async with aclosing(events) as stream:
            async for name, data in stream:
                if name == "start":
                    yield chunk({"role": "assistant"})
                elif name == "delta":
                    yield chunk({"content": data["text"]})
                elif name == "done":
                    yield chunk({}, "stop", ukus=extra(data, current["request_id"], current["target"]))
                    if include_usage:
                        yield f"data: {json.dumps({'id': completion_id, 'object': 'chat.completion.chunk', 'created': created, 'model': model_name, 'choices': [], 'usage': usage(data)})}\n\n"
                elif name == "error":
                    yield f"data: {json.dumps({'error': {'message': data['message'], 'type': 'server_error', 'code': data['error']}}, ensure_ascii=False)}\n\n"
        yield "data: [DONE]\n\n"

    return StreamingResponse(
        sse(), media_type="text/event-stream", headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"}
    )


def install(app) -> None:
    app.include_router(router)
