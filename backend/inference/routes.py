"""Çalışma alanından inference (U3: C1 + C2).

POST /api/inference  → text/event-stream

    sağlayıcının kendi sunucusu yoklamaya cevap veriyorsa o, yoksa yerel llama-server (yedek)  (llm.choose)
    sp_inference_reserve  (kapasite, bakiye, fiyat; yanıtlayan sunucu served_by / local_model'e yazılır; kilit tutmaz)
      → seçilen sunucudan akış (backend.inference.llm)
      → sp_inference_finish (success | error | cancelled, gerçek token sayılarıyla)

Akıştan önce oluşan hatalar (bakiye yok 45113, kapasite dolu 45101, anahtar yok…) normal JSON hata gövdesiyle ve
HTTP koduyla döner. Akış başladıktan sonra olaylar:

    event: start  data: {"requestId", "servedModel", "servedBy": "provider" | "local", "provider", "fallback"}
    event: delta  data: {"text"}
    event: done   data: {"requestId", "status": "success", "inputTokens", "outputTokens", "cacheHitTokens", "cost"}
    event: fallback data: {"requestId", "previousRequestId", "servedModel", "servedBy": "local", "fallback": true, "restart"}
                  (sağlayıcı sunucusu koptu: önceki kayıt ücretsiz kapandı, yanıt yerel yedekten baştan gelir; #46)
    event: error  data: {"requestId", "error", "message"}         (istek 'error' olarak kapanmıştır, ücret yok)

Kullanıcı durdurursa (bağlantıyı keserse) model sunucusuna giden istek de kesilir ve kayıt 'cancelled' olur.
Hangi anahtar kullanılır: bireysel hesapta müşterinin etkin anahtarı; kurumsal üyede üyenin kendi anahtarı
(api_key_owner.owner_user_id), yoksa erişebildiği projede ilk kullanımda oluşturulur. Görüntüleyici anahtar
oluşturamaz. Açık hesap onayı varsa başarılı mesaj çifti şifrelenerek kaydedilir.
"""

import asyncio
import json
import uuid
from contextlib import aclosing
from typing import Annotated, Literal

import anyio
import pymysql
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator
from starlette.concurrency import run_in_threadpool

from .. import chat, secretbox, session
from ..catalog import keys, scope
from ..catalog import queries as catalog_queries
from ..db import call
from . import llm, runtime

router = APIRouter(prefix="/api", tags=["inference"])


class Message(BaseModel):
    model_config = ConfigDict(extra="forbid")
    role: Literal["user", "assistant"]
    content: Annotated[str, StringConstraints(min_length=1, max_length=20000)]


class InferenceBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    sessionId: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{1,64}$")] | None = None
    modelId: int = Field(gt=0)
    messages: list[Message] = Field(min_length=1, max_length=50)
    projectId: int | None = Field(default=None, gt=0)
    maxTokens: int = Field(default=512, ge=1, le=4096)
    temperature: float = Field(default=0.7, ge=0, le=2)
    # İstemci aynı mesajı yeniden gönderirse ikinci kayıt ve ikinci ücret oluşmaz.
    idempotencyKey: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{8,128}$")] | None = None

    @field_validator("messages")
    @classmethod
    def ends_with_user(cls, messages):
        if messages[-1].role != "user":
            raise ValueError("son mesaj kullanıcıdan olmalı")
        return messages


def workspace_key(conn, user, project_id: int | None) -> int:
    """The key a workspace request runs under. The customer always comes from the session."""
    customer = session.customer_id(user)
    if user.kind == "individual":
        sql = (
            "SELECT k.key_id FROM api_key k JOIN project p ON p.project_id = k.project_id"
            " WHERE p.customer_id = %s AND k.revoked_at IS NULL"
        )
        args: tuple = (customer,)
        if project_id is not None:
            sql += " AND p.project_id = %s"
            args += (project_id,)
        row = scope.one(conn, sql + " ORDER BY k.key_id LIMIT 1", args)
        if not row:
            raise HTTPException(409, "Etkin API anahtarı yok. API anahtarları ekranından bir anahtar oluşturun.")
        return row["key_id"]

    project = scope.project(conn, user, project_id)
    row = scope.one(
        conn,
        "SELECT k.key_id FROM api_key k JOIN api_key_owner o ON o.key_id = k.key_id"
        " WHERE k.project_id = %s AND o.owner_user_id = %s AND k.revoked_at IS NULL"
        " ORDER BY k.key_id LIMIT 1",
        (project, int(user.id)),
    )
    if row:
        return row["key_id"]
    if user.role == "viewer":
        raise HTTPException(403, "Görüntüleyici rolü API anahtarı oluşturamaz; yöneticinizden rol isteyin.")
    _plain, key_hash, key_hint = keys.generate()  # çalışma alanı anahtarı kullanıcıya gösterilmez
    return catalog_queries.insert_api_key(conn, project, int(user.id), "workspace", key_hash, key_hint)


def model_endpoint(conn, model_id: int) -> dict | None:
    """The provider server for a catalog model: {"url", "key", "model", "provider"}, or None (local server)."""
    row = scope.one(
        conn,
        "SELECT p.provider_id, p.name AS provider, e.endpoint_url AS url, e.endpoint_key_encrypted AS sealed, m.name AS model"
        " FROM ai_model m JOIN provider p ON p.provider_id = m.provider_id"
        " LEFT JOIN provider_endpoint e ON e.provider_id = p.provider_id WHERE m.model_id = %s",
        (model_id,),
    )
    if not row or not row["url"]:
        return None
    # Anahtar veritabanında şifreli durur (#45); yalnızca sunucuya gönderilmeden hemen önce çözülür.
    key = secretbox.open_endpoint_key(row["provider_id"], row["sealed"])
    return {"url": row["url"], "key": key, "model": row["model"], "provider": row["provider"]}


def endpoint_for(pool, model_id: int) -> dict | None:
    with pool.connection() as conn:
        return model_endpoint(conn, model_id)


def started(request_id: int, target: llm.Target) -> dict:
    """The start event: who answers this request (the provider's server, or the local fallback)."""
    return {
        "requestId": str(request_id),
        "servedModel": target.served,
        "servedBy": target.by,
        "provider": target.provider,
        "fallback": target.fallback,
    }


def reserve(pool, user, body: InferenceBody, idempotency_key: str, target: llm.Target) -> int:
    with pool.connection() as conn:
        key_id = workspace_key(conn, user, body.projectId)
        request_id, status, replayed = call(
            conn,
            "sp_inference_reserve",
            (key_id, body.modelId, idempotency_key, target.served_by, target.local_model),
            out=3,
        )
    if replayed:
        raise HTTPException(409, "Bu istek zaten gönderildi.")
    return int(request_id)


def finish(pool, request_id: int, status: str, usage: llm.Usage | None = None, error_code: str | None = None):
    counts = (usage.input_tokens, usage.output_tokens, usage.cache_hit_tokens) if usage else (0, 0, 0)
    with pool.connection() as conn:
        _outcome, final_status, cost = call(
            conn, "sp_inference_finish", (request_id, status, *counts, error_code), out=3
        )
    return final_status, cost


def event(name: str, data: dict) -> str:
    return f"event: {name}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


ERROR_MESSAGES = {
    "llm_unavailable": "Model sunucusuna ulaşılamıyor. llama-server çalışıyor mu?",
    "llm_timeout": "Model sunucusu zamanında yanıt vermedi.",
    "llm_error": "Model sunucusu yanıtı tamamlayamadı.",
    "request_expired": "İstek zaman aşımına uğradı ve kapatıldı; ücretlendirilmedi.",
    "context_exceeded": "Konuşma modelin bağlam penceresini aşıyor. Yeni bir oturum başlatın ya da mesajı kısaltın.",
}


class Expired(Exception):
    """The database closed the request while it was streaming (heartbeat said it is no longer running)."""


# Sağlayıcı sunucusu koptuğunda yedek istek için türetilen idempotency anahtarının eki. '~' istemcinin gönderebileceği
# anahtarlarda yoktur (^[A-Za-z0-9_-]+$), bu yüzden yedek kayıt bir kullanıcı isteğiyle çakışamaz.
FALLBACK_SUFFIX = "~fb"


def fallback_key(key: str) -> str:
    return key[: 128 - len(FALLBACK_SUFFIX)] + FALLBACK_SUFFIX


async def stream_events(
    pool,
    request_id: int,
    messages: list[dict],
    max_tokens: int,
    temperature: float,
    slots: runtime.Slots | None = None,
    target: llm.Target | None = None,
    refallback=None,
    restart_after_text: bool = True,
    allow_storage: bool = False,
    session_id: str | None = None,
):
    """The request after reservation: yields ("start" | "delta" | "fallback" | "done" | "error", data) and always closes
    the request record and gives the slot back, also when the consumer stops early (close it with aclosing).

    Sağlayıcı sunucusu hata verir ya da yanıtın ortasında koparsa (#46) ve ``refallback`` verilmişse:
      * o istek kaydı 'error' (provider_failed) olarak kapanır, ücretlendirilmez;
      * ``refallback()`` aynı model için served_by='fallback' olan yeni bir kayıt açar ve kimliğini döner;
      * "fallback" olayı gider (istemci yarım metni atar) ve yerel model yanıtı baştan üretir; ücret yalnızca bu
        kayıttandır. Kayıtlar değişmez: her biri gerçekten yanıt veren sunucuyu tutar.
    ``restart_after_text`` False ise (akışlı OpenAI API'si: gönderilmiş metin geri alınamaz) yedeğe yalnızca ilk metin
    gelmeden geçilir; metin geldikten sonra istek bugünkü gibi hatayla kapanır.
    """
    finished = False
    expired = asyncio.Event()

    def heartbeat(rid):
        return asyncio.create_task(runtime.keep_alive(pool, rid, expired)) if pool is not None else None

    beat = heartbeat(request_id)
    try:
        recording = await run_in_threadpool(chat.intent, pool, request_id, session_id) if allow_storage else None
        target = target or llm.local_target()
        yield "start", started(request_id, target)
        while True:
            reply_parts = []
            begun = False
            try:
                async for item in llm.stream_chat(messages, max_tokens, temperature, target):
                    if expired.is_set():
                        raise Expired()
                    if isinstance(item, llm.Delta):
                        text = item.text if begun else item.text.lstrip()  # boş düşünme bloğundan kalan satır başları
                        if text:
                            begun = True
                            if recording:
                                reply_parts.append(text)
                            yield "delta", {"text": text}
                    else:
                        status, cost = await run_in_threadpool(finish, pool, request_id, "success", item)
                        finished = True
                        stored = False
                        if recording:
                            try:
                                stored = await run_in_threadpool(chat.save, pool, recording, request_id,
                                                                 messages[-1]["content"], "".join(reply_parts))
                            except (pymysql.MySQLError, RuntimeError, ValueError):
                                # Avoid logging SQL errors: they may include query parameters.
                                import logging
                                logging.getLogger("ukus").warning("Sohbet kaydı tamamlanamadı: %s", request_id)
                        yield (
                            "done",
                            {
                                "requestId": str(request_id),
                                "status": status,
                                "storedSessionId": recording.session if stored else None,
                                "inputTokens": item.input_tokens,
                                "outputTokens": item.output_tokens,
                                "cacheHitTokens": item.cache_hit_tokens,
                                "cost": str(cost),
                            },
                        )
                break
            except llm.LLMError as exc:
                # Bağlamı aşan konuşma yerel modele de sığmaz (yerel bağlam daha küçüktür): yedeğe geçilmez.
                overflow = isinstance(exc, llm.LLMContextExceeded)
                if overflow or not (target.provider and refallback is not None and (restart_after_text or not begun)):
                    raise
                # Sağlayıcı sunucusu koptu: bu kayıt ücretsiz kapanır, yerel yedek yeni bir kayıtla baştan yanıtlar.
                await run_in_threadpool(finish, pool, request_id, "error", None, "provider_failed")
                finished = True
                previous, target = request_id, llm.local_target(fallback=True)
                request_id = await run_in_threadpool(refallback, target)
                finished = False
                if beat is not None:
                    beat.cancel()
                beat = heartbeat(request_id)
                yield (
                    "fallback",
                    {
                        **started(request_id, target),
                        "previousRequestId": str(previous),
                        "restart": begun,
                        "reason": exc.code,
                        "message": "Sağlayıcı sunucusu yanıt sırasında koptu; yanıt yerel modelden baştan geliyor.",
                    },
                )
    except llm.LLMError as exc:
        await run_in_threadpool(finish, pool, request_id, "error", None, exc.code)
        finished = True
        yield "error", {"requestId": str(request_id), "error": exc.code, "message": ERROR_MESSAGES[exc.code]}
    except Expired:
        finished = True  # veritabanı isteği zaman aşımıyla kapattı; ücret yok
        yield (
            "error",
            {"requestId": str(request_id), "error": "request_expired", "message": ERROR_MESSAGES["request_expired"]},
        )
    except (HTTPException, pymysql.MySQLError) as exc:
        # Yedek kayıt açılamadı (ör. bakiye ayrılan tutardan azaldı): önceki kayıt zaten kapandı, ücret yok.
        finished = True
        detail = getattr(exc, "detail", None) or "Yedek istek açılamadı."
        yield "error", {"requestId": str(request_id), "error": "fallback_failed", "message": str(detail)}
    finally:
        if beat is not None:
            beat.cancel()
        try:
            if not finished:
                # Kullanıcı durdurdu ya da bağlantı koptu: görev iptal edilirken de kayıt kapanmalı, slot boşalmalı.
                with anyio.CancelScope(shield=True):
                    await run_in_threadpool(finish, pool, request_id, "cancelled", None, "client_cancelled")
        finally:
            if slots is not None:
                slots.release()


async def answer(
    pool,
    request_id: int,
    body: InferenceBody,
    slots: runtime.Slots | None = None,
    target: llm.Target | None = None,
    refallback=None,
    allow_storage=False,
):
    """Çalışma alanı biçimi: event: start|delta|fallback|done|error. Arayüz "fallback" gelince yarım metni atar."""
    messages = [m.model_dump() for m in body.messages]
    stream = stream_events(
        pool, request_id, messages, body.maxTokens, body.temperature, slots, target, refallback, restart_after_text=True,
        allow_storage=allow_storage, session_id=body.sessionId,
    )
    async with aclosing(stream) as events:
        async for name, data in events:
            yield event(name, data)


@router.get("/inference/config")
async def config(request: Request, user=Depends(session.current_user)):
    """Yerel model, eşzamanlı slot sayısı ve yerel modelin bağlam penceresi (contextLength, token; #52).
    Yerel model yanıtlıyorsa etkin sınır min(model.contextLength, contextLength)'tır."""
    slots = request.app.state.llm_slots
    return {
        "beta": True,
        "servedModel": llm.served_model(),
        "slots": slots.size,
        "availableSlots": slots.available,
        "contextLength": await llm.local_context(),
    }


@router.post("/inference")
async def inference(body: InferenceBody, request: Request, user=Depends(session.current_user)):
    pool, slots = request.app.state.pool, request.app.state.llm_slots
    # Slot, veritabanında kapasite ayırmadan önce alınır: model sunucusu doluysa istek kaydı hiç açılmaz.
    if not slots.try_acquire():
        raise HTTPException(503, "Model sunucusu şu an meşgul (bütün slotlar dolu). Biraz sonra tekrar deneyin.")
    try:
        target = await llm.choose(await run_in_threadpool(endpoint_for, pool, body.modelId))
        key = body.idempotencyKey or uuid.uuid4().hex
        request_id = await run_in_threadpool(reserve, pool, user, body, key, target)
    except BaseException:
        slots.release()
        raise

    def refallback(local: llm.Target) -> int:  # sağlayıcı sunucusu koparsa yerel yedek için yeni kayıt (#46)
        return reserve(pool, user, body, fallback_key(key), local)

    return StreamingResponse(
        answer(pool, request_id, body, slots, target, refallback, allow_storage=True),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )


def install(app) -> None:
    app.state.llm_slots = runtime.slots_from_env()
    # backend/app.py lifespan'i app.state.background içindeki görevleri başlatır ve kapanışta durdurur.
    app.state.background = getattr(app.state, "background", []) + [lambda: runtime.reaper(app.state.pool)]
    app.include_router(router)
