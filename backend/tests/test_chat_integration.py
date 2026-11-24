"""
Integration tests for the /chat endpoint.
Tests the full chat pipeline with mocked authentication and vector store.
"""

import uuid
from unittest.mock import patch, MagicMock
from fastapi.testclient import TestClient
from app.main import app
from app.core.dependencies import get_current_user


class _MockChunk:
    """Mock LangChain chunk with .content attribute."""
    def __init__(self, content):
        self.content = content


async def _async_iter(items):
    for item in items:
        yield _MockChunk(item)

# Mock authentication for all integration tests
app.dependency_overrides[get_current_user] = lambda: {
    "sub": "test-user-openid",
    "name": "Test User",
    "email": "test@example.com",
}

# Mock DB calls to avoid real PostgreSQL connection during tests
patch("app.main.create_tables", return_value=None).start()
patch("app.api.chat.register_session_owner", return_value=None).start()

client = TestClient(app)

TEST_SESSION = str(uuid.uuid4())


def test_health_check():
    """Verify the health check endpoint returns healthy status."""
    response = client.get("/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] in ("healthy", "degraded")
    assert "dependencies" in data


def test_chat_returns_response():
    """Verify the chat endpoint returns a valid response stream."""
    with patch("app.core.agent.memory") as mock_memory:
        mock_memory.get_messages.return_value = []
        mock_memory.add_user_message = MagicMock()
        mock_memory.add_ai_message = MagicMock()

        with patch("app.core.agent._rewrite_query_for_retrieval", return_value="hello"):
            with patch("app.core.rag.get_rag_docs", return_value=[]):
                with patch("app.core.agent._get_classifier_llm") as mock_cls:
                    mock_cls.return_value.invoke.return_value = MagicMock(
                        content='{"intent": "direct_answer", "rewritten_query": "", "confidence": 0.9}'
                    )
                    with patch("app.core.agent._get_chat_llm") as mock_chat:
                        mock_instance = MagicMock()
                        mock_instance.astream.return_value = _async_iter(["Hello! ", "I'm ", "Sync AI."])
                        mock_chat.return_value = mock_instance

                        response = client.post("/chat", json={
                            "session_id": TEST_SESSION,
                            "message": "Hello, who are you?",
                        })
                        assert response.status_code == 200
                        text = response.text
                        assert len(text) > 0


def test_chat_rejects_empty_message():
    """Verify the chat endpoint rejects empty messages with 422."""
    response = client.post("/chat", json={
        "session_id": TEST_SESSION,
        "message": "",
    })
    assert response.status_code == 422


def test_chat_rejects_invalid_session_id():
    """Verify the chat endpoint rejects non-UUID session IDs with 422."""
    response = client.post("/chat", json={
        "session_id": "not-a-valid-uuid",
        "message": "Hello",
    })
    assert response.status_code == 422


def test_chat_with_provider_override():
    """Verify the chat endpoint accepts provider override."""
    with patch("app.core.agent.memory") as mock_memory:
        mock_memory.get_messages.return_value = []
        mock_memory.add_user_message = MagicMock()
        mock_memory.add_ai_message = MagicMock()

        with patch("app.core.agent._rewrite_query_for_retrieval", return_value="test"):
            with patch("app.core.rag.get_rag_docs", return_value=[]):
                with patch("app.core.agent._get_classifier_llm") as mock_cls:
                    mock_cls.return_value.invoke.return_value = MagicMock(
                        content='{"intent": "direct_answer", "rewritten_query": "", "confidence": 0.9}'
                    )
                    with patch("app.core.agent._get_chat_llm") as mock_chat:
                        mock_instance = MagicMock()
                        mock_instance.astream.return_value = _async_iter(["Response ", "from ", "Groq"])
                        mock_chat.return_value = mock_instance

                        response = client.post("/chat", json={
                            "session_id": TEST_SESSION,
                            "message": "Test",
                            "provider": "openrouter",
                        })
                        assert response.status_code == 200


def test_chat_with_invalid_provider():
    """Verify the chat endpoint rejects invalid provider values."""
    response = client.post("/chat", json={
        "session_id": TEST_SESSION,
        "message": "Hello",
        "provider": "invalid-provider",
    })
    assert response.status_code == 422
