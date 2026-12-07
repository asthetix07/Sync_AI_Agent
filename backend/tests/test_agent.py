"""
Unit tests for the Core Agent (app/core/agent.py).
Tests provider-agnostic LLM selection, query rewriting, and chat pipeline
with mocked dependencies.
"""

from unittest.mock import patch
import uuid

from app.core.agent import (
    _get_chat_llm,
    _get_classifier_llm,
    _get_rag_llm,
    _plan_document_search,
    DocumentSearchPlan,
    _build_system_prompt,
    _trim_history,
)
from app.core.memory import memory
from app.config import settings


def test_get_chat_llm_openrouter_default(monkeypatch):
    """Default (and sole) chat provider should be OpenRouter."""
    import importlib
    import app.config
    importlib.reload(app.config)
    with patch("app.core.agent.openrouter_key_pool") as mock_pool:
        mock_pool.get_key.return_value = "test-openrouter-key"
        llm = _get_chat_llm()
        assert llm is not None
        assert llm.model == settings.openrouter_chat_model


def test_get_chat_llm_ignores_provider(monkeypatch):
    """provider argument is accepted but ignored — OpenRouter is sole provider."""
    with patch("app.core.agent.openrouter_key_pool") as mock_pool:
        mock_pool.get_key.return_value = "test-openrouter-key"
        llm = _get_chat_llm(provider="openrouter")
        assert llm is not None
        assert llm.model == settings.openrouter_chat_model


def test_get_classifier_llm_temperature_zero():
    """Classifier LLM should use temperature=0."""
    with patch("app.core.agent.openrouter_key_pool") as mock_pool:
        mock_pool.get_key.return_value = "test-openrouter-key"
        llm = _get_classifier_llm()
        assert llm.temperature == 0


def test_get_rag_llm_temperature_03():
    """RAG LLM should use temperature=0.3."""
    with patch("app.core.agent.openrouter_key_pool") as mock_pool:
        mock_pool.get_key.return_value = "test-openrouter-key"
        llm = _get_rag_llm()
        assert llm.temperature == 0.3


def test_build_system_prompt_contains_date():
    """System prompt should contain today's date."""
    prompt = _build_system_prompt()
    from datetime import datetime, timezone
    today = datetime.now(timezone.utc).strftime("%A, %B %d, %Y")
    assert today in prompt
    assert "Sync AI" in prompt


def test_trim_history_keeps_window():
    """_trim_history should keep only the last `window` message pairs."""
    from langchain_core.messages import HumanMessage, AIMessage

    messages = []
    for i in range(6):  # 3 pairs
        messages.append(HumanMessage(content=f"user {i}"))
        messages.append(AIMessage(content=f"ai {i}"))

    trimmed = _trim_history(messages, window=2)
    assert len(trimmed) == 4  # 2 pairs = 4 messages


def test_trim_history_drops_leading_ai():
    """_trim_history should drop leading AI messages (role alternation)."""
    from langchain_core.messages import HumanMessage, AIMessage

    messages = [
        AIMessage(content="leading ai"),
        HumanMessage(content="user 1"),
        AIMessage(content="ai 1"),
    ]

    trimmed = _trim_history(messages, window=5)
    assert len(trimmed) == 2
    assert isinstance(trimmed[0], HumanMessage)
    assert trimmed[0].content == "user 1"


def test_rewrite_query_falls_back_on_error():
    """A failed rewrite preserves the original PDF query."""
    with patch("app.core.agent._get_chat_llm", side_effect=Exception("LLM down")):
        result = _plan_document_search("what is the weather?", [])
        assert result == DocumentSearchPlan("what is the weather?")


def test_memory_add_and_get():
    """Memory should store and retrieve messages with UUID session IDs."""
    session_id = str(uuid.uuid4())
    # The `messages` table has a FK to `chat_sessions`, so register the
    # session first — exactly what the chat endpoint does before writing.
    from app.db.postgres import register_session_owner

    register_session_owner(session_id, "test-user-openid")
    memory.clear_session(session_id)

    memory.add_user_message(session_id, "hello")
    memory.add_ai_message(session_id, "hi there!")

    messages = memory.get_messages(session_id)
    assert len(messages) == 2
    assert messages[0].content == "hello"
    assert messages[1].content == "hi there!"

    memory.clear_session(session_id)
