"""
RAG Chain — Retrieval-Augmented Generation.
When a user has uploaded PDFs, this module retrieves relevant chunks
from the vector store using HYBRID search (vector + BM25 + RRF) and
injects them into the LLM prompt as context.

Generation is served via OpenRouter (sole chat/RAG provider). The Sync AI
identity is included in the RAG system prompt (previously excluded).

Uses OpenRouter for generation with API key rotation for concurrent users.
Embeddings are Gemini-only (handled by vector store).
"""

from langchain_core.prompts import ChatPromptTemplate, MessagesPlaceholder
from langchain_core.output_parsers import StrOutputParser
from langchain_core.documents import Document
from typing import List, Optional

from app.db.vector_store_factory import vector_store
from app.core.key_pool import KeyPool
from app.core.openrouter import ChatOpenRouter
from app.config import settings
from app.utils.logger import logger


# ── API Key Pool for RAG LLM (OpenRouter) ─────────────────────────────
_openrouter_key_pool = KeyPool.from_csv(settings.get_openrouter_keys(), name="openrouter_rag")


def _get_rag_llm(provider: Optional[str] = None, temperature: float = 0.3):
    """Get a RAG-generation LLM instance (OpenRouter) with rotated API key."""
    api_key = _openrouter_key_pool.get_key()
    return ChatOpenRouter(
        model=settings.openrouter_chat_model,
        api_key=api_key,
        temperature=temperature,
    )


# ── RAG Prompt Template ───────────────────────────────────────────────
# The Sync AI identity IS now injected into the RAG path so that RAG
# responses carry the same assistant identity as direct chat.
RAG_PROMPT = ChatPromptTemplate.from_messages([
    (
        "system",
        "{system_prompt}\n\n"
        "Context:\n{context}",
    ),
    MessagesPlaceholder(variable_name="history"),
    ("human", "{question}"),
])


def format_docs(docs: List[Document]) -> str:
    """Join retrieved chunks into a single context string."""
    return "\n\n---\n\n".join(doc.page_content for doc in docs)


def get_rag_docs(
    session_id: str,
    question: str,
    use_hybrid: bool = True,
    k: int = 4,
) -> List[Document]:
    """
    Retrieve relevant chunks from vector DB.

    Args:
        session_id: Filter results to this session.
        question: The user's question (already rewritten for retrieval).
        use_hybrid: If True, use hybrid search (vector + BM25 + RRF).
                    If False, use pure vector similarity search.
        k: Number of results to return.

    Returns:
        List of Documents, or empty list on failure.
    """
    try:
        if use_hybrid:
            return vector_store.hybrid_search(
                query=question,
                session_id=session_id,
                k=k,
                alpha=0.5,
            )
        else:
            return vector_store.similarity_search(
                query=question,
                session_id=session_id,
                k=k,
            )
    except Exception as e:
        logger.error(f"RAG document retrieval failed: {e}")
        return []


def _build_rag_system_prompt() -> str:
    """Build the RAG system prompt including Sync AI identity."""
    identity = settings.sync_ai_system_prompt or "Sync AI assistant"
    return (
        f"{identity}\n\n"
        "You are answering based on the user's uploaded document context. "
        "Use ONLY the context below to answer the question. "
        "If the answer isn't in the context, say so clearly — do not guess or fabricate."
    )


def rag_chat(
    session_id: str,
    question: str,
    history: list,
    provider: Optional[str] = None,
) -> Optional[str]:
    """
    Attempt to answer a question using uploaded PDF context (synchronous).

    Uses hybrid search by default for better retrieval quality.
    """
    docs = get_rag_docs(session_id, question, use_hybrid=True, k=4)

    # Step 2: if no docs found, signal caller to use plain chat
    if not docs:
        logger.info(f"No RAG documents found for session {session_id[:8]}... — falling back")
        return None

    context = format_docs(docs)
    logger.info(
        f"RAG: found {len(docs)} chunks, context length={len(context)} chars"
    )

    # Step 3: run through RAG chain (LLM with key rotation)
    rag_llm = _get_rag_llm(provider=provider)
    system_prompt = _build_rag_system_prompt()

    chain = RAG_PROMPT | rag_llm | StrOutputParser()
    return chain.invoke({
        "system_prompt": system_prompt,
        "context": context,
        "question": question,
        "history": history,
    })


from typing import AsyncGenerator  # noqa: E402


async def rag_chat_stream(
    question: str,
    history: list,
    docs: List[Document],
    provider: Optional[str] = None,
) -> AsyncGenerator[str, None]:
    """
    Stream RAG response chunks asynchronously using astream().
    """
    context = format_docs(docs)
    logger.info(
        f"RAG Stream: found {len(docs)} chunks, context length={len(context)} chars"
    )

    system_prompt = _build_rag_system_prompt()
    rag_llm = _get_rag_llm(provider=provider)

    chain = RAG_PROMPT | rag_llm | StrOutputParser()

    async for chunk in chain.astream({
        "system_prompt": system_prompt,
        "context": context,
        "question": question,
        "history": history,
    }):
        yield chunk
