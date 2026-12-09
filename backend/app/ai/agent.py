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
import json
import re
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import AsyncGenerator, Optional

from langchain_core.messages import BaseMessage, HumanMessage, SystemMessage
from langchain_core.prompts import ChatPromptTemplate, MessagesPlaceholder
from langchain_core.output_parsers import StrOutputParser

from app.ai.tools import (
    _execute_web_search,
    search_web_sources,
    google_search,
    get_word_count,
    TOOLS_BY_NAME,
)
from app.ai.memory import memory  # CheckpointedMemory singleton
from app.ai.openrouter import ChatOpenRouter
from app.ai.rag import rag_chat, rag_chat_stream, get_rag_docs
from app.ai.intent import classify_intent
from app.services.key_pool import KeyPool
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
from app.services.key_pool import openrouter_key_pool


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

@dataclass(frozen=True)
class DocumentSearchPlan:
    document_query: str
    web_query: str | None = None
    web_unavailable: bool = False


_DOCUMENT_ONLY = re.compile(
    r"\b(?:only|solely|exclusively)\s+(?:use\s+|from\s+|on\s+|in\s+)?(?:the\s+|my\s+|uploaded\s+)*(?:pdfs?|documents?|files?)\b"
    r"|\b(?:pdfs?|documents?|files?)[ -]only\b"
    r"|\b(?:no|without|avoid|skip|do not|don't|never)\s+(?:using\s+|use\s+|searching\s+|search\s+|the\s+)*(?:web|internet|online|external)\b",
    re.I,
)
_EXTERNAL_REQUEST = re.compile(
    r"\b(?:search (?:the )?(?:web|internet)|(?:check|look up|verify) online|"
    r"web (?:search|results|sources)|external sources|current (?:guidance|guidelines|regulations|standards)|"
    r"(?:still|currently) (?:accurate|valid|up.to.date))\b", re.I,
)

_QUERY_REWRITE_PROMPT = ChatPromptTemplate.from_messages([
    ("system",
     "Plan retrieval for a user with uploaded PDFs. Resolve references using the conversation. "
     "Return only JSON with document_query (standalone PDF search terms) and web_query "
     "(a short public search query or null). Use web_query when external evidence is needed, "
     "including comparisons with public guidance, fact checking, or changes since publication. "
     "A date or the word 'current' within a question about what the PDF says does not itself "
     "require the web. Honor document-only requests. Keep private names, filenames, excerpts and "
     "internal identifiers out of the public query. If no useful public query is possible use null."),
    MessagesPlaceholder(variable_name="history"),
    ("human", "{question}"),
])


def _plan_document_search(question: str, history: list, provider: Optional[str] = None) -> DocumentSearchPlan:
    """Use the existing rewrite call to plan both searches."""
    only_pdf = _DOCUMENT_ONLY.search(question)
    try:
        chain = _QUERY_REWRITE_PROMPT | _get_chat_llm(provider=provider, temperature=0) | StrOutputParser()
        raw = chain.invoke({"history": history, "question": question}).strip()
        raw = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw, flags=re.I)
        plan = json.loads(raw)
        doc_query = plan["document_query"]
        web_query = plan["web_query"]
        if not isinstance(doc_query, str) or not doc_query.strip():
            raise ValueError("missing document query")
        if web_query is not None and not isinstance(web_query, str):
            raise ValueError("invalid web query")
        public_query = (web_query or "").strip()[:300] if not only_pdf else ""
        return DocumentSearchPlan(doc_query.strip(), public_query or None)
    except Exception as exc:
        logger.warning(f"Document search planner unavailable: {type(exc).__name__}")
        # Never substitute a private document question for a failed public-query rewrite.
        requested_web = not only_pdf and bool(_EXTERNAL_REQUEST.search(question))
        return DocumentSearchPlan(question, web_unavailable=bool(requested_web))


def _document_evidence(session_id: str, question: str, history: list, provider: Optional[str]):
    if not session_has_documents(session_id):
        return None
    plan = _plan_document_search(question, history, provider)
    docs = get_rag_docs(session_id, plan.document_query)
    sources = None
    if plan.web_query:
        sources = search_web_sources(plan.web_query)
    elif plan.web_unavailable:
        sources = []
    if not docs and sources is None and not _DOCUMENT_ONLY.search(question):
        return None  # Retain ordinary intent routing when retrieval returns nothing.
    return docs, sources


_NO_PASSAGES = "I couldn’t retrieve a passage from your PDFs for this question. Try naming a section or rephrasing the question."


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
    evidence = _document_evidence(session_id, user_message, trimmed_history, provider)
    if evidence is not None:
        docs, sources = evidence
        rag_response = rag_chat(session_id, user_message, trimmed_history, provider, docs=docs, web_sources=sources)
        answer = rag_response or _NO_PASSAGES
        memory.add_user_message(session_id, user_message)
        memory.add_ai_message(session_id, answer)
        return answer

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
    prior_history: list[BaseMessage] | None = None,
) -> AsyncGenerator[str, None]:
    """
    Async generator that streams chat responses chunk by chunk.
    Enforces the same multi-user memory checkpoints and intent routing,
    but does so using LangChain's async streaming APIs (astream).
    """
    logger.info(f"Chat stream request: session={session_id[:8]}..., message='{user_message[:50]}...'")

    # ── Step 1: Read and trim history (run in thread to keep loop free) ──
    full_history = prior_history if prior_history is not None else await asyncio.to_thread(memory.get_messages, session_id)
    trimmed_history = _trim_history(full_history, settings.history_window)

    # ── Step 2 & 3: Try RAG only if session has uploaded documents ─────
    evidence = await asyncio.to_thread(_document_evidence, session_id, user_message, trimmed_history, provider)

    # Save the user message to memory immediately (runs in thread)
    if prior_history is None:
        await asyncio.to_thread(memory.add_user_message, session_id, user_message)

    full_response = ""

    try:
        if evidence is not None:
            docs, sources = evidence
            if not docs and sources is None:
                full_response = _NO_PASSAGES
                yield full_response
            else:
                async for chunk in rag_chat_stream(
                    user_message, trimmed_history, docs, provider=provider, web_sources=sources,
                    require_complete=prior_history is not None,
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
            if prior_history is not None:
                chat_llm = chat_llm.bind(require_complete=True)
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
        if prior_history is not None:
            raise
        logger.error(f"Chat stream error: {e}")
        if not full_response:
            error_msg = "Sorry, I'm having trouble responding right now. Please try again."
            full_response = error_msg
            yield error_msg

    # Always save an AI response to memory to prevent history corruption
    # (consecutive human messages without an AI reply break message alternation)
    if full_response and prior_history is None:
        await asyncio.to_thread(memory.add_ai_message, session_id, full_response)
