"""
Unit tests for RAG Chain (app/core/rag.py).
Tests RAG document retrieval, prompt formatting, and chain invocation
with mocked vector store and LLM.
"""

from unittest.mock import MagicMock, patch
import uuid

from app.core.rag import (
    format_docs,
    citation_footer,
    get_rag_docs,
    rag_chat,
    _build_rag_system_prompt,
)
from app.core.memory import memory
from langchain_core.documents import Document


def test_format_docs_joins_chunks():
    """format_docs should join document contents with separators."""
    docs = [
        Document(page_content="Chunk 1 content", metadata={"session_id": "s1"}),
        Document(page_content="Chunk 2 content", metadata={"session_id": "s1"}),
    ]
    result = format_docs(docs)
    assert "Chunk 1 content" in result
    assert "Chunk 2 content" in result
    assert "---" in result


def test_build_rag_system_prompt_contains_identity():
    """RAG system prompt should include Sync AI identity."""
    prompt = _build_rag_system_prompt()
    assert "Sync AI" in prompt or "assistant" in prompt.lower()
    assert "context" in prompt.lower()


def test_citation_points_to_the_selected_occurrence_of_repeated_text():
    ids = [str(uuid.uuid4()), str(uuid.uuid4())]
    docs = [Document(page_content="Same wording", metadata={"passage_id": id_}) for id_ in ids]
    assert "[S2]\nSame wording" in format_docs(docs)
    answer = "The second policy repeats this rule [S2]."
    assert citation_footer(docs, answer) == f"\n\n[S2]: #pdf-source-{ids[1]}"
    fallback = citation_footer(docs, "Neither passage gives a deadline.")
    assert "Retrieved passages: [S1] · [S2]" in fallback
    assert all(id_ in fallback for id_ in ids)


def test_get_rag_docs_returns_empty_on_failure():
    """get_rag_docs should return empty list when vector store fails."""
    session_id = str(uuid.uuid4())

    with patch("app.core.rag.vector_store") as mock_store:
        mock_store.hybrid_search.side_effect = Exception("DB down")
        result = get_rag_docs(session_id, "test query")
        assert result == []


def test_get_rag_docs_returns_docs():
    """get_rag_docs should return documents from vector store."""
    session_id = str(uuid.uuid4())
    expected = [Document(page_content="test content", metadata={"session_id": session_id})]

    with patch("app.core.rag.vector_store") as mock_store:
        mock_store.hybrid_search.return_value = expected
        result = get_rag_docs(session_id, "test query")
        assert len(result) == 1
        assert result[0].page_content == "test content"


def test_rag_chat_returns_none_when_no_docs():
    """rag_chat should return None when no documents are found."""
    session_id = str(uuid.uuid4())

    with patch("app.core.rag.get_rag_docs", return_value=[]):
        result = rag_chat(session_id, "test question", [])
        assert result is None


def test_rag_chat_invokes_chain_with_context():
    """rag_chat should invoke the chain with context, question, history."""
    session_id = str(uuid.uuid4())
    docs = [Document(page_content="The answer is 42", metadata={"session_id": session_id})]

    with patch("app.core.rag.get_rag_docs", return_value=docs):
        with patch("app.core.rag._get_rag_llm") as mock_llm_constructor:
            mock_llm = MagicMock()
            mock_llm_constructor.return_value = mock_llm

            # Mock the chain: RAG_PROMPT | rag_llm | StrOutputParser()
            mock_parser = MagicMock()
            mock_parser.invoke.return_value = "The answer is 42."

            with patch("app.core.rag.RAG_PROMPT") as mock_prompt:
                mock_prompt_or = MagicMock()
                mock_prompt.__or__ = MagicMock(return_value=mock_prompt_or)
                mock_prompt_or_or = MagicMock()
                mock_prompt_or.__or__ = MagicMock(return_value=mock_prompt_or_or)
                mock_prompt_or_or.invoke.return_value = "The answer is 42."

                result = rag_chat(session_id, "what is the answer?", [])
                assert result == "The answer is 42."


def test_memory_for_rag_session():
    """Memory should work correctly for RAG sessions with UUID session IDs."""
    session_id = str(uuid.uuid4())
    memory.clear_session(session_id)

    memory.add_user_message(session_id, "what does the document say?")
    memory.add_ai_message(session_id, "It says the answer is 42.")

    messages = memory.get_messages(session_id)
    assert len(messages) == 2

    memory.clear_session(session_id)
