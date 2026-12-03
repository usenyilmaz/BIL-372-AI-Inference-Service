"""Client for the model servers, all OpenAI compatible (`POST {base}/chat/completions`).

Where a request goes (`choose`):
  * the provider's own server, when the provider has set one (provider_endpoint) and it answers a short probe;
  * otherwise the platform's local llama.cpp `llama-server` (LLM_BASE_URL, LLM_MODEL), as the fallback.
The chosen `Target` is decided before the request is reserved, so inference_request.served_by (and local_model) always
record who really answered. This module only talks to model servers; reserving capacity and charging the request happen
in backend.inference.routes.

    async for event in stream_chat(messages, max_tokens=512, temperature=0.7):
        if isinstance(event, Delta): ...      # text to show
        else: ...                             # Usage: final token counts

Qwen3 may open its answer with a <think>…</think> block. Thinking is switched off in the chat template
(`chat_template_kwargs.enable_thinking = false`); any thinking text that still arrives is removed before it reaches
the user. Its tokens are still counted as output tokens by the server, which the sprint accepts.
"""

import json
import time
from collections.abc import AsyncIterator
from dataclasses import dataclass

import httpx

from ..config import env

# Tests replace this with httpx.MockTransport to stand in for llama-server.
transport: httpx.AsyncBaseTransport | None = None


class LLMError(Exception):
    """The model server answered, but not with a usable completion."""

    code = "llm_error"


class LLMUnavailable(LLMError):
    """The model server cannot be reached (not running, wrong LLM_BASE_URL)."""

    code = "llm_unavailable"


class LLMTimeout(LLMError):
    code = "llm_timeout"


class LLMContextExceeded(LLMError):
    """The conversation does not fit the model's context window (#52)."""

    code = "context_exceeded"


@dataclass
class Delta:
    text: str


@dataclass
class Usage:
    input_tokens: int
    output_tokens: int
    cache_hit_tokens: int


def served_model() -> str:
    return env("LLM_MODEL", "qwen3-0.6b")


@dataclass(frozen=True)
class Target:
    """One model server. `served` is the display label ("Provider · model" or the local model name); the request record
    stores `served_by` and `local_model` instead (db/40_inference.sql)."""

    base_url: str
    model: str  # model name sent to the server
    served: str
    api_key: str | None = None
    provider: str | None = None  # provider name when the provider's own server answers
    fallback: bool = False  # True: the provider has a server, but it did not answer the probe

    @property
    def by(self) -> str:
        return "provider" if self.provider else "local"

    @property
    def served_by(self) -> str:
        """inference_request.served_by: provider | local | fallback (local model because the provider's server is down)."""
        return "provider" if self.provider else ("fallback" if self.fallback else "local")

    @property
    def local_model(self) -> str | None:
        """inference_request.local_model: the local model's name; None when the provider's own server answers."""
        return None if self.provider else self.model[:64]


def local_target(fallback: bool = False) -> Target:
    return Target(base_url(), served_model(), served_model(), fallback=fallback)


def provider_target(endpoint_url: str, api_key: str | None, model: str, provider: str) -> Target:
    return Target(endpoint_url.rstrip("/"), model, f"{provider} · {model}"[:64], api_key or None, provider)


# Probe results per server, so a request does not wait for a dead provider every time: base_url -> (ok, checked_at).
_windows: dict[str, dict[str, int]] = {}


def advertised_context(base: str, model: str) -> int | None:
    return _windows.get(base, {}).get(model)


_probes: dict[str, tuple[bool, float]] = {}
PROBE_TTL = 30.0


def forget(base: str | None = None) -> None:
    """Drops cached probe results (one server, or all): the next request probes again."""
    if base is None:
        _probes.clear()
        _windows.clear()
    else:
        _probes.pop(base.rstrip("/"), None)
        _windows.pop(base.rstrip("/"), None)


async def probe(target: Target) -> bool:
    """True when the server answers GET {base}/models within a few seconds (any HTTP answer below 500)."""
    known = _probes.get(target.base_url)
    if known and time.monotonic() - known[1] < PROBE_TTL:
        return known[0]
    headers = {"Authorization": f"Bearer {target.api_key}"} if target.api_key else {}
    try:
        async with httpx.AsyncClient(transport=transport, timeout=httpx.Timeout(3.0)) as client:
            response = await client.get(target.base_url + "/models", headers=headers)
            ok = response.status_code < 500
            windows = {}
            if response.is_success:
                try:
                    payload = response.json()
                except ValueError:
                    payload = {}
                items = payload.get("data") if isinstance(payload, dict) else None
                for item in items if isinstance(items, list) else ():
                    if isinstance(item, dict) and isinstance(item.get("id"), str):
                        limit = item.get("max_model_len") or item.get("context_length")
                        if type(limit) is int and limit > 0:
                            windows[item["id"]] = limit
            _windows[target.base_url] = windows
    except httpx.HTTPError:
        ok = False
    _probes[target.base_url] = (ok, time.monotonic())
    return ok


async def choose(endpoint: dict | None) -> Target:
    """The provider's server if it has one that answers, else the local llama.cpp server.

    endpoint: {"url", "key", "model", "provider"} for the requested catalog model, or None when its provider has no
    server of its own."""
    if not endpoint or not endpoint.get("url"):
        return local_target()
    target = provider_target(endpoint["url"], endpoint.get("key"), endpoint["model"], endpoint["provider"])
    return target if await probe(target) else local_target(fallback=True)


# Yerel sunucunun bağlam penceresi (#52): llama-server GET /props > default_generation_settings.n_ctx. Okunamazsa
# Okunamıyorsa arayüz katalog değerini kullanır. Sonuç 60 saniye önbellekte.
_context: dict[str, tuple[int | None, float]] = {}


async def local_context() -> int | None:
    fallback = None
    root = base_url().removesuffix("/v1")
    known = _context.get(root)
    if known and time.monotonic() - known[1] < 60:
        return known[0]
    value = fallback
    try:
        async with httpx.AsyncClient(transport=transport, timeout=httpx.Timeout(2.0)) as client:
            response = await client.get(root + "/props")
        if response.status_code == 200 and isinstance(props := response.json(), dict):
            settings = props.get("default_generation_settings")
            n_ctx = (settings.get("n_ctx") if isinstance(settings, dict) else None) or props.get("n_ctx")
            if isinstance(n_ctx, int) and n_ctx > 0:
                value = n_ctx
    except (httpx.HTTPError, ValueError):
        pass
    _context[root] = (value, time.monotonic())
    return value


def base_url() -> str:
    return env("LLM_BASE_URL", "http://127.0.0.1:8080/v1").rstrip("/")


def timeouts() -> httpx.Timeout:
    # Connect fast (a stopped server should fail at once); allow a slow first token on the Pi.
    return httpx.Timeout(connect=5.0, read=float(env("LLM_READ_TIMEOUT_SECONDS", "60")), write=10.0, pool=5.0)


class ThinkFilter:
    """Removes <think>…</think> spans from streamed text, also when a tag is split across chunks."""

    OPEN, CLOSE = "<think>", "</think>"

    def __init__(self):
        self.buffer = ""
        self.thinking = False

    def feed(self, text: str) -> str:
        self.buffer += text
        out = []
        while self.buffer:
            tag = self.CLOSE if self.thinking else self.OPEN
            at = self.buffer.find(tag)
            if at >= 0:
                if not self.thinking:
                    out.append(self.buffer[:at])
                self.buffer = self.buffer[at + len(tag) :]
                self.thinking = not self.thinking
                continue
            # Keep a possible partial tag at the end for the next chunk.
            keep = next(
                (n for n in range(min(len(tag) - 1, len(self.buffer)), 0, -1) if tag.startswith(self.buffer[-n:])), 0
            )
            ready, self.buffer = self.buffer[: len(self.buffer) - keep], self.buffer[len(self.buffer) - keep :]
            if not self.thinking:
                out.append(ready)
            break
        return "".join(out)

    def flush(self) -> str:
        rest, self.buffer = ("" if self.thinking else self.buffer), ""
        return rest


def usage_from(chunk: dict) -> Usage | None:
    usage = chunk.get("usage")
    if not usage:
        return None
    prompt = int(usage.get("prompt_tokens") or 0)
    completion = int(usage.get("completion_tokens") or 0)
    # llama-server reports prompt tokens reused from its cache in timings.cache_n; other servers omit it.
    cached = (chunk.get("timings") or {}).get("cache_n")
    if cached is None:
        cached = ((usage.get("prompt_tokens_details") or {}).get("cached_tokens")) or 0
    cached = max(0, min(int(cached), prompt))
    return Usage(prompt, completion, cached)


async def stream_chat(
    messages: list[dict], max_tokens: int, temperature: float, target: Target | None = None
) -> AsyncIterator[Delta | Usage]:
    """Yield Delta events while the answer streams, then exactly one Usage event. Default target: the local server."""
    target = target or local_target()
    payload = {
        "model": target.model,
        "messages": messages,
        "stream": True,
        "stream_options": {"include_usage": True},
        "max_tokens": max_tokens,
        "temperature": temperature,
    }
    if not target.provider:  # llama-server option; other servers may reject unknown fields
        payload["chat_template_kwargs"] = {"enable_thinking": False}
    think = ThinkFilter()
    usage = None
    try:
        headers = {"Authorization": f"Bearer {target.api_key}"} if target.api_key else {}
        async with httpx.AsyncClient(transport=transport, timeout=timeouts()) as client:
            async with client.stream(
                "POST", target.base_url + "/chat/completions", json=payload, headers=headers
            ) as response:
                if response.status_code != 200:
                    body = (await response.aread()).decode("utf-8", "replace").lower()
                    if response.status_code == 400 and "context" in body:
                        raise LLMContextExceeded("conversation exceeds the context window")
                    raise LLMError(f"model server answered {response.status_code}")
                async for line in response.aiter_lines():
                    if not line.startswith("data:"):
                        continue
                    data = line[5:].strip()
                    if data == "[DONE]":
                        break
                    try:
                        chunk = json.loads(data)
                    except json.JSONDecodeError as exc:
                        raise LLMError("model server sent malformed data") from exc
                    for choice in chunk.get("choices") or []:
                        text = think.feed((choice.get("delta") or {}).get("content") or "")
                        if text:
                            yield Delta(text)
                    usage = usage_from(chunk) or usage
    except httpx.ConnectError as exc:
        raise LLMUnavailable("model server is not reachable") from exc
    except httpx.TimeoutException as exc:
        raise LLMTimeout("model server timed out") from exc
    except httpx.HTTPError as exc:
        raise LLMError("model server connection failed") from exc
    rest = think.flush()
    if rest:
        yield Delta(rest)
    if usage is None:
        raise LLMError("model server did not report token usage")
    yield Usage(usage.input_tokens, usage.output_tokens, usage.cache_hit_tokens)
