"""Client for the local model: llama.cpp `llama-server`, OpenAI compatible (`POST {LLM_BASE_URL}/chat/completions`).

Beta: every catalog model is served by one local model (LLM_MODEL, default qwen3-0.6b). This module only talks to
the model server; reserving capacity and charging the request happen in backend.inference.routes.

    async for event in stream_chat(messages, max_tokens=512, temperature=0.7):
        if isinstance(event, Delta): ...      # text to show
        else: ...                             # Usage: final token counts

Qwen3 may open its answer with a <think>…</think> block. Thinking is switched off in the chat template
(`chat_template_kwargs.enable_thinking = false`); any thinking text that still arrives is removed before it reaches
the user. Its tokens are still counted as output tokens by the server, which the sprint accepts.
"""

import json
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


async def stream_chat(messages: list[dict], max_tokens: int, temperature: float) -> AsyncIterator[Delta | Usage]:
    """Yield Delta events while the answer streams, then exactly one Usage event."""
    payload = {
        "model": served_model(),
        "messages": messages,
        "stream": True,
        "stream_options": {"include_usage": True},
        "max_tokens": max_tokens,
        "temperature": temperature,
        "chat_template_kwargs": {"enable_thinking": False},
    }
    think = ThinkFilter()
    usage = None
    try:
        async with httpx.AsyncClient(transport=transport, timeout=timeouts()) as client:
            async with client.stream("POST", base_url() + "/chat/completions", json=payload) as response:
                if response.status_code != 200:
                    await response.aread()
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
