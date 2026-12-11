"""
OpenRouter chat completion provider — sole LLM provider for Sync AI chat/RAG.

Routes all chat completions (intent classification, query rewriting, RAG
generation, direct chat) through OpenRouter's Chat Completions API
(POST https://openrouter.ai/api/v1/chat/completions).

OpenRouter is the sole chat/RAG provider; Gemini is used ONLY for embeddings
(pgvector_store batchEmbedContents path) and is never called for chat here.

API keys rotate through KeyPool across OPENROUTER_API_KEYS.
"""

from typing import Any, AsyncGenerator, Iterator, List, Optional

import asyncio
import httpx
from langchain_core.callbacks import CallbackManagerForLLMRun, AsyncCallbackManagerForLLMRun
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage, AIMessageChunk, BaseMessage
from langchain_core.outputs import ChatGeneration, ChatResult, ChatGenerationChunk
from pydantic import Field

from app.services.key_pool import openrouter_key_pool
from app.config import settings
from app.utils.logger import logger

_OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"


class ChatOpenRouter(BaseChatModel):
    """LangChain chat model backed by OpenRouter chat completions.

    Supports:
      - invoke(messages) -> AIMessage  (non-streaming)
      - astream(messages) -> async chunks of AIMessageChunk-like content
      - bind_tools(tools) (tools passed through to the API)

    API key is rotated per call via KeyPool.
    """

    model: str = Field(default=settings.openrouter_chat_model)
    temperature: float = Field(default=0.7)
    max_tokens: Optional[int] = Field(default=None)
    request_timeout: float = Field(default=120.0, gt=0)
    top_p: Optional[float] = Field(default=None)
    api_key: Optional[str] = Field(default=None, exclude=True)

    @property
    def _llm_type(self) -> str:
        return "openrouter"

    @property
    def _identifying_params(self) -> dict:
        return {
            "model": self.model,
            "temperature": self.temperature,
            "provider": "openrouter",
        }

    # ── request building ──────────────────────────────────────────

    def _build_payload(
        self,
        messages: List[BaseMessage],
        stream: bool = False,
        tools: Optional[list] = None,
        tool_choice: Optional[str] = None,
        **kwargs: Any,
    ) -> dict:
        lc_messages = [
            {
                "role": _lc_role_to_openrouter(m),
                "content": _lc_content_to_openrouter(m),
            }
            for m in messages
        ]

        payload: dict = {
            "model": self.model,
            "messages": lc_messages,
            "stream": stream,
            "temperature": self.temperature,
        }
        if self.max_tokens is not None:
            payload["max_tokens"] = self.max_tokens
        if self.top_p is not None:
            payload["top_p"] = self.top_p
        if tools:
            payload["tools"] = tools
        if tool_choice:
            payload["tool_choice"] = tool_choice
        payload.update(kwargs)
        return payload

    def _headers(self) -> dict:
        # Honor caller-supplied key; otherwise rotate via the shared pool
        key = self.api_key or openrouter_key_pool.get_key()
        return {
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json",
        }

    # ── sync (non-streaming) ──────────────────────────────────────

    def _generate(
        self,
        messages: List[BaseMessage],
        stop: Optional[List[str]] = None,
        run_manager: Optional[CallbackManagerForLLMRun] = None,
        **kwargs: Any,
    ) -> ChatResult:
        payload = self._build_payload(messages, stream=False, **kwargs)
        if stop:
            payload["stop"] = stop

        resp = httpx.post(_OPENROUTER_URL, headers=self._headers(), json=payload, timeout=self.request_timeout)
        resp.raise_for_status()
        data = resp.json()

        content = ""
        if data.get("choices"):
            message = data["choices"][0].get("message", {})
            content = message.get("content", "") or ""

        generation = ChatGeneration(message=AIMessage(content=content))
        return ChatResult(generations=[generation])

    async def _agenerate(
        self,
        messages: List[BaseMessage],
        stop: Optional[List[str]] = None,
        run_manager: Optional[AsyncCallbackManagerForLLMRun] = None,
        **kwargs: Any,
    ) -> ChatResult:
        # OpenRouter is an HTTP API; run the sync call in a thread to avoid
        # blocking the event loop.
        return await asyncio.to_thread(self._generate, messages, stop, None, **kwargs)

    # ── streaming ─────────────────────────────────────────────────

    def _stream(
        self,
        messages: List[BaseMessage],
        stop: Optional[List[str]] = None,
        run_manager: Optional[CallbackManagerForLLMRun] = None,
        **kwargs: Any,
    ) -> Iterator[ChatGenerationChunk]:
        """Sync stream: collect chunks via the async SSE consumer in a thread."""
        chunks = asyncio.run(self._collect_stream_chunks(messages, stop, **kwargs))
        for chunk in chunks:
            yield chunk

    async def _astream(
        self,
        messages: List[BaseMessage],
        stop: Optional[List[str]] = None,
        run_manager: Optional[AsyncCallbackManagerForLLMRun] = None,
        **kwargs: Any,
    ) -> AsyncGenerator[ChatGenerationChunk, None]:
        async for chunk in self._stream_messages(messages, stop, **kwargs):
            yield chunk

    async def _stream_messages(
        self,
        messages: List[BaseMessage],
        stop: Optional[List[str]] = None,
        require_complete: bool = False,
        **kwargs: Any,
    ) -> AsyncGenerator[ChatGenerationChunk, None]:
        payload = self._build_payload(messages, stream=True, **kwargs)
        if stop:
            payload["stop"] = stop

        yielded = False
        completed = False
        api_error: Optional[str] = None

        timeout = httpx.Timeout(120.0, connect=15.0)
        async with httpx.AsyncClient(timeout=timeout) as client:
            async with client.stream(
                "POST", _OPENROUTER_URL, headers=self._headers(), json=payload
            ) as resp:
                resp.raise_for_status()
                async for line in resp.aiter_lines():
                    if not line.startswith("data:"):
                        continue
                    data = line[len("data:") :].strip()
                    if data == "[DONE]":
                        completed = True
                        break
                    try:
                        chunk = _parse_stream_chunk(data)
                    except RuntimeError as e:
                        # OpenRouter returned an error object in the stream
                        if require_complete:
                            raise
                        api_error = str(e)
                        logger.error(f"OpenRouter stream error: {e}")
                        break
                    except Exception as e:
                        if require_complete:
                            raise RuntimeError("Invalid OpenRouter stream") from e
                        logger.warning(f"OpenRouter stream parse error: {e}")
                        continue
                    if chunk:
                        yielded = yielded or bool(chunk.message.content)
                        yield chunk

        if require_complete and not completed:
            raise RuntimeError("OpenRouter stream ended before completion")

        # Guarantee at least one chunk so LangChain doesn't raise
        # "No generation chunks were returned"
        if not yielded:
            if require_complete:
                raise RuntimeError("OpenRouter returned an empty reply")
            fallback = api_error or (
                f"Model '{self.model}' returned no content. "
                "The model may be temporarily unavailable or rate-limited."
            )
            logger.warning(f"OpenRouter stream produced 0 chunks — sending fallback: {fallback}")
            yield ChatGenerationChunk(message=AIMessageChunk(content=fallback))

    async def _collect_stream_chunks(
        self,
        messages: List[BaseMessage],
        stop: Optional[List[str]] = None,
        **kwargs: Any,
    ) -> List[ChatGenerationChunk]:
        out: List[ChatGenerationChunk] = []
        async for chunk in self._stream_messages(messages, stop, **kwargs):
            out.append(chunk)
        return out

    # ── tools ─────────────────────────────────────────────────────

    def bind_tools(self, tools: list, **kwargs: Any) -> "ChatOpenRouter":
        """Bind tools to be passed through to OpenRouter (native tool calling)."""
        self._tools = [
            t if isinstance(t, dict) else getattr(t, "dict", lambda: t)()
            for t in tools
        ]
        return self


# ── LangChain message <-> OpenRouter message conversion ───────────


def _lc_role_to_openrouter(msg: BaseMessage) -> str:
    role_map = {"human": "user", "ai": "assistant", "system": "system"}
    role = getattr(msg, "type", None) or getattr(msg, "role", None)
    return role_map.get(role, "user")


def _lc_content_to_openrouter(msg: BaseMessage) -> str:
    content = msg.content
    if isinstance(content, list):
        parts = []
        for part in content:
            if isinstance(part, str):
                parts.append(part)
            elif isinstance(part, dict):
                parts.append(part.get("text", ""))
        return "\n".join(parts)
    return content or ""


def _parse_stream_chunk(data: str) -> Optional[ChatGenerationChunk]:
    """Parse a single SSE `data:` line into a ChatGenerationChunk.

    Raises RuntimeError when OpenRouter returns an error object so the
    caller can surface the real failure reason instead of silently
    yielding nothing.
    """
    import json

    obj = json.loads(data)

    # ── Surface OpenRouter error responses instead of swallowing them ──
    if "error" in obj:
        err = obj["error"]
        msg = err.get("message", str(err)) if isinstance(err, dict) else str(err)
        code = err.get("code", "unknown") if isinstance(err, dict) else "unknown"
        raise RuntimeError(
            f"OpenRouter API error (code={code}): {msg}"
        )

    choices = obj.get("choices") or []
    if not choices:
        return None
    delta = choices[0].get("delta", {}) or {}
    content = delta.get("content")
    if content is None:
        content = ""
    return ChatGenerationChunk(message=AIMessageChunk(content=content))
