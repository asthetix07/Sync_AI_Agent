"""
Integration tests for session management endpoints.
Tests /sessions (list, get, delete) with mocked authentication.
"""

import uuid
from unittest.mock import patch, MagicMock
from fastapi.testclient import TestClient
from app.main import app
from app.auth.dependencies import get_current_user

app.dependency_overrides[get_current_user] = lambda: {
    "sub": "test-user-openid",
    "name": "Test User",
    "email": "test@example.com",
}

client = TestClient(app)

TEST_SESSION = str(uuid.uuid4())


@patch("app.api.session.get_user_sessions")
def test_list_sessions(mock_get_sessions):
    """Verify GET /sessions returns user's sessions."""
    mock_get_sessions.return_value = [
        {"session_id": TEST_SESSION, "message_count": 5}
    ]

    response = client.get("/sessions")
    assert response.status_code == 200
    data = response.json()
    assert len(data) == 1
    assert data[0]["session_id"] == TEST_SESSION
    assert data[0]["message_count"] == 5


@patch("app.api.session.verify_session_owner")
@patch("app.api.session.get_session_history")
def test_get_session_history(mock_get_history, mock_verify):
    """Verify GET /sessions/{id} returns chat history."""
    mock_verify.return_value = True
    mock_history = MagicMock()
    mock_history.messages = [
        MagicMock(type="human", content="Hello"),
        MagicMock(type="ai", content="Hi there!"),
    ]
    mock_get_history.return_value = mock_history

    response = client.get(f"/sessions/{TEST_SESSION}")
    assert response.status_code == 200
    data = response.json()
    assert data["session_id"] == TEST_SESSION
    assert len(data["messages"]) == 2


@patch("app.api.session.verify_session_owner")
@patch("app.api.session.memory")
@patch("app.api.session.delete_session_all_tables")
def test_delete_session(mock_delete, mock_memory, mock_verify):
    """Verify DELETE /sessions/{id} cleans up all data."""
    mock_verify.return_value = True
    mock_memory.clear_session = MagicMock()
    mock_delete.return_value = {
        "chat_sessions": 1,
        "messages": 5,
        "documents": 0,
        "document_chunks": 0,
        "langchain_chat_history": 5,
        "langchain_pg_embedding": 0,
    }

    response = client.delete(f"/sessions/{TEST_SESSION}")
    assert response.status_code == 200
    data = response.json()
    assert "detail" in data
    assert "deleted_rows" in data


def test_get_session_invalid_uuid():
    """Verify GET /sessions/{id} rejects non-UUID with 422."""
    response = client.get("/sessions/not-a-uuid")
    assert response.status_code == 422
