"""
Core Agent — OpenRouter chat pipeline with smart intent routing
+ concurrency, hybrid retrieval, and proper LangChain tool binding.

Architecture (v3 — context-aware, OpenRouter, hybrid retrieval):
  ┌─────────────────────────────────────────────────────────────────┐
  │  User message arrives                                           │
  │  ├─ 1. Read from checkpointed memory (0 DB calls if warm)      │
  │  ├─ 2. Try RAG: hybrid search → LLM if docs found              │
  │  └─ 3. Smart routing pipeline:                                  │
  │         ├─ Heuristic pre-filter (0 LLM calls for ~60%)         │
  │         ├─ LLM intent classifier (1 call, context-aware)       │
  │         ├─ Execute web search if needed (bound LangChain tool) │
  │         └─ LLM generates final response (via OpenRouter)       │
  └─────────────────────────────────────────────────────────────────┘

Improvements over v2:
  - Sole chat provider: OpenRouter (all chat/RAG completions)
  - Hybrid search: vector + BM25 + RRF fusion instead of pure vector
  - Query rewriting: LLM rewrites queries for better retrieval
  - Proper tool binding: Serper search bound as LangChain tool
  - Sync AI identity included in RAG path too
  - Gemini is used ONLY for embeddings (pgvector_store), never for chat

API Key Rotation:
  - OpenRouter: KeyPool across OPENROUTER_API_KEYS
  - Serper:     KeyPool across SERPER_API_KEYS
"""

import asyncio
import re
from datetime import datetime, timezone
from typing import AsyncGenerator, Optional

from langchain_core.messages import HumanMessage, SystemMessage
from langchain_core.prompts import ChatPromptTemplate, MessagesPlaceholder
from langchain_core.output_parsers import StrOutputParser

from app.core.tools import (
    _execute_web_search,
    google_search,
    get_word_count,
    TOOLS_BY_NAME,
)
from app.core.memory import memory  # CheckpointedMemory singleton
from app.core.openrouter import ChatOpenRouter
from app.core.rag import rag_chat, rag_chat_stream, get_rag_docs
from app.core.intent import classify_intent
from app.core.key_pool import KeyPool
from app.db.postgres import session_has_documents
from app.config import settings
from app.utils.logger import logger


# ── Load Sync AI identity prompt from .env ────────────────────────────
_SYNC_AI_IDENTITY = settings.sync_ai_system_prompt
if _SYNC_AI_IDENTITY:
    logger.info(f"Loaded Sync AI identity prompt from .env ({len(_SYNC_AI_IDENTITY)} chars)")
else:
    logger.warning(
        "SYNC_AI_SYSTEM_PROMPT not set in .env — identity prompt will be empty"
    )


# ── API Key Rotation Pools ────────────────────────────────────────────
from app.core.key_pool import openrouter_key_pool


# ── LLM factory (OpenRouter is the sole chat/RAG provider) ────────────

def _get_chat_llm(provider: Optional[str] = None, temperature: float = 0.7):
    """
    Get an OpenRouter chat model instance with a rotated API key.

    Args:
        provider: accepted for backward compatibility; ignored — OpenRouter
            is the sole chat provider.
        temperature: Sampling temperature.

    Returns:
        A ChatOpenRouter instance.
    """
    api_key = openrouter_key_pool.get_key()
    return ChatOpenRouter(
        model=settings.openrouter_chat_model,
        api_key=api_key,
        temperature=temperature,
    )


def _get_classifier_llm():
    """Get a classifier LLM instance (temperature=0 for deterministic routing)."""
    api_key = openrouter_key_pool.get_key()
    return ChatOpenRouter(
        model=settings.openrouter_chat_model,
        api_key=api_key,
        temperature=0,
    )


def _get_rag_llm(provider: Optional[str] = None):
    """Get a RAG-generation LLM instance (temperature=0.3 for factual accuracy)."""
    return _get_chat_llm(provider=provider, temperature=0.3)


# ── Query Rewriting for Retrieval ─────────────────────────────────────

_QUERY_REWRITE_PROMPT = ChatPromptTemplate.from_messages([
    (
        "system",
        "You are a query rewriter for a RAG system. Given the user's question "
        "and the conversation history, rewrite it into a standalone, self-contained "
        "search query optimized for vector retrieval. Resolve pronouns and references "
        "(e.g., 'it', 'that', 'this') using the conversation context.\n\n"
        "Return ONLY the rewritten query, no explanation, no quotes."
    ),
    MessagesPlaceholder(variable_name="history"),
    ("human", "{question}"),
])


def _rewrite_query_for_retrieval(
    question: str,
    history: list,
    provider: Optional[str] = None,
) -> str:
    """
    Rewrite the user's question into a standalone retrieval query using
    conversation context. Falls back to the original question on error.
    """
    try:
        llm = _get_chat_llm(provider=provider, temperature=0)
        chain = _QUERY_REWRITE_PROMPT | llm | StrOutputParser()
        rewritten = chain.invoke({
            "history": history,
            "question": question,
        })
        # Clean up any extra whitespace/quotes
        rewritten = rewritten.strip().strip('"').strip("'")
        if not rewritten:
            return question
        logger.info(f"Query rewritten: '{question}' → '{rewritten}'")
        return rewritten
    except Exception as e:
        logger.warning(f"Query rewriting failed ({e}) — using original query")
        return question


# ── System Prompt (with date awareness) ───────────────────────────────

def _build_system_prompt() -> str:
    """Build the system prompt with current date and search instructions injected."""
    today = datetime.now(timezone.utc).strftime("%A, %B %d, %Y")
    return (
        f"{_SYNC_AI_IDENTITY}\n\n"
        "---\n\n"
        "## FUNCTIONAL INSTRUCTIONS\n\n"
        "You are Sync AI, a helpful AI assistant built by the Sync AI team. "
        "Answer the user's question concisely, accurately, and helpfully.\n"
        "Do not mention Google, OpenRouter, or any underlying model. "
        "If asked what model you are, say only that you are Sync AI.\n\n"
        f"Today's date: {today}\n\n"
        "## REAL-TIME WEB SEARCH CONTEXT\n"
        "- When the user's prompt includes a '--- Additional context from web search ---' section, "
        "you have access to live, up-to-date web search results.\n"
        "- You MUST use these search results to answer questions about current news, events, and live data.\n"
        "- NEVER claim that you do not have real-time internet access or cannot fetch current information "
        "when search results are provided in the context."
    )


# ── History trimming ─────────────────────────────────────────────────

def _trim_history(messages: list, window: int) -> list:
    """
    Keep only the last `window` message pairs (user + AI) from history.

    Also enforces strict human→ai alternation required by chat models.
    Drops leading AI messages if history starts with one.
    """
    max_messages = window * 2  # each pair = 1 user + 1 AI message
    if len(messages) <= max_messages:
        trimmed = list(messages)
    else:
        trimmed = list(messages[-max_messages:])
        logger.info(
            f"History trimmed: {len(messages)} -> {len(trimmed)} messages "
            f"(window={window} pairs)"
        )

    # Strictly alternating roles required
    while trimmed and not isinstance(trimmed[0], HumanMessage):
        trimmed.pop(0)

    return trimmed


# ── Synchronous chat pipeline ─────────────────────────────────────────

def _chat_sync(
    session_id: str,
    user_message: str,
    provider: Optional[str] = None,
) -> str:
    """
    Synchronous chat pipeline — called via asyncio.to_thread() from the
    async endpoint so it doesn't block the event loop.

    Flow:
      1. Read from checkpointed memory (cached if warm, DB if cold)
      2. Rewrite query for retrieval (context-aware)
      3. Try RAG: hybrid search → LLM if docs found
      4. Smart intent routing:
         a. Classify intent (heuristic → LLM fallback)
         b. Execute web search if needed
         c. LLM generates the final response
    """
    logger.info(f"Chat request: session={session_id[:8]}..., message='{user_message[:50]}...'")

    # ── Step 1: Read from checkpointed memory (cached) ────
    full_history = memory.get_messages(session_id)
    trimmed_history = _trim_history(full_history, settings.history_window)

    # ── Step 2 & 3: Try RAG only if session has uploaded documents ──
    if session_has_documents(session_id):
        retrieval_query = _rewrite_query_for_retrieval(
            user_message, trimmed_history, provider=provider
        )
        rag_response = rag_chat(
            session_id,
            retrieval_query,
            trimmed_history,
            provider=provider,
        )
        if rag_response:
            memory.add_user_message(session_id, user_message)
            memory.add_ai_message(session_id, rag_response)
            logger.info("Responded via RAG pipeline (1 LLM call)")
            return rag_response

    # ── Step 4a: Smart intent classification ──────────────
    classifier_llm = _get_classifier_llm()
    intent = classify_intent(user_message, trimmed_history, classifier_llm)

    # ── Step 4b: Execute web search if intent says so ─────
    tool_context = None
    if intent.needs_search():
        search_query = intent.rewritten_query or user_message
        tool_context = _execute_web_search(search_query)
        if tool_context:
            logger.info(
                f"Web search triggered (confidence={intent.confidence:.2f}, "
                f"method={intent.method})"
            )

    # ── Step 4c: Generate the final response ──────────────
    chat_llm = _get_chat_llm(provider=provider)
    system_prompt = _build_system_prompt()

    messages = [SystemMessage(content=system_prompt)]
    messages.extend(trimmed_history)

    if tool_context:
        messages.append(HumanMessage(
            content=(
                f"{user_message}\n\n"
                f"--- Additional context from web search ---\n{tool_context}"
            )
        ))
        logger.info("LLM responding with web search context")
    else:
        messages.append(HumanMessage(content=user_message))
        if intent.needs_search():
            logger.info("LLM responding directly (search was attempted but failed)")
        else:
            logger.info("LLM responding directly (no search needed)")

    response = chat_llm.invoke(messages)
    ai_text = response.content

    # Save to checkpointed memory (write-through to DB)
    memory.add_user_message(session_id, user_message)
    memory.add_ai_message(session_id, ai_text)

    logger.info(
        f"Responded via {intent.method} pipeline "
        f"(intent={intent.intent}, search={'yes' if tool_context else 'no'}, provider={provider or settings.llm_provider})"
    )
    return ai_text


async def chat(
    session_id: str,
    user_message: str,
    provider: Optional[str] = None,
) -> str:
    """
    Async chat entry point — wraps the sync pipeline in a thread so
    multiple users can chat concurrently without blocking.

    This is the function called by the FastAPI endpoint.
    """
    return await asyncio.to_thread(_chat_sync, session_id, user_message, provider)


async def chat_stream(
    session_id: str,
    user_message: str,
    provider: Optional[str] = None,
) -> AsyncGenerator[str, None]:
    """
    Async generator that streams chat responses chunk by chunk.
    Enforces the same multi-user memory checkpoints and intent routing,
    but does so using LangChain's async streaming APIs (astream).
    """
    logger.info(f"Chat stream request: session={session_id[:8]}..., message='{user_message[:50]}...'")

    # ── Step 1: Read and trim history (run in thread to keep loop free) ──
    full_history = await asyncio.to_thread(memory.get_messages, session_id)
    trimmed_history = _trim_history(full_history, settings.history_window)

    # ── Step 2 & 3: Try RAG only if session has uploaded documents ─────
    docs = []
    retrieval_query = user_message
    if await asyncio.to_thread(session_has_documents, session_id):
        retrieval_query = await asyncio.to_thread(
            _rewrite_query_for_retrieval,
            user_message,
            trimmed_history,
            provider,
        )
        docs = await asyncio.to_thread(get_rag_docs, session_id, retrieval_query)

    # Save the user message to memory immediately (runs in thread)
    await asyncio.to_thread(memory.add_user_message, session_id, user_message)

    full_response = ""

    try:
        if docs:
            logger.info("Responded and streaming via RAG pipeline")
            async for chunk in rag_chat_stream(
                retrieval_query,
                trimmed_history,
                docs,
                provider=provider,
            ):
                full_response += chunk
                yield chunk
        else:
            # ── Step 4: Smart intent routing ────────────────────
            classifier_llm = _get_classifier_llm()
            intent = await asyncio.to_thread(
                classify_intent,
                user_message,
                trimmed_history,
                classifier_llm,
            )

            # ── Step 5: Execute web search if needed ─────────────
            tool_context = None
            if intent.needs_search():
                search_query = intent.rewritten_query or user_message
                tool_context = await asyncio.to_thread(_execute_web_search, search_query)
                if tool_context:
                    logger.info(
                        f"Web search triggered (confidence={intent.confidence:.2f}, "
                        f"method={intent.method})"
                    )

            chat_llm = _get_chat_llm(provider=provider)
            system_prompt = _build_system_prompt()

            messages = [SystemMessage(content=system_prompt)]
            messages.extend(trimmed_history)

            if tool_context:
                messages.append(HumanMessage(
                    content=(
                        f"{user_message}\n\n"
                        f"--- Additional context from web search ---\n{tool_context}"
                    )
                ))
                logger.info("LLM streaming with web search context")
            else:
                messages.append(HumanMessage(content=user_message))
                if intent.needs_search():
                    logger.info("LLM streaming directly (search was attempted but failed)")
                else:
                    logger.info("LLM streaming directly (no search needed)")

            # Stream via the LLM's astream API
            # Some providers return chunk.content as a list of parts instead of str
            async for chunk in chat_llm.astream(messages):
                raw = chunk.content
                if isinstance(raw, list):
                    chunk_text = "".join(
                        part if isinstance(part, str) else part.get("text", "")
                        for part in raw
                    )
                else:
                    chunk_text = raw or ""
                if chunk_text:
                    full_response += chunk_text
                    yield chunk_text

            logger.info(
                f"Responded and streamed via {intent.method} pipeline "
                f"(intent={intent.intent}, search={'yes' if tool_context else 'no'}, "
                f"provider={provider or settings.llm_provider})"
            )
    except Exception as e:
        logger.error(f"Chat stream error: {e}")
        if not full_response:
            error_msg = "Sorry, I'm having trouble responding right now. Please try again."
            full_response = error_msg
            yield error_msg

    # Always save an AI response to memory to prevent history corruption
    # (consecutive human messages without an AI reply break message alternation)
    if full_response:
        await asyncio.to_thread(memory.add_ai_message, session_id, full_response)
