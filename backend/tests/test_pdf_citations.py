import json
from unittest.mock import patch
from uuid import uuid4

from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker

from app.db import postgres, session as db_session


def test_passage_lookup_restricts_owner_session_and_soft_deletion(monkeypatch):
    engine = create_engine("sqlite://")
    monkeypatch.setattr(db_session, "SessionLocal", sessionmaker(bind=engine))
    session_id, other_session, passage_id = uuid4(), uuid4(), uuid4()
    with engine.begin() as conn:
        conn.execute(text("CREATE TABLE chat_sessions (session_id TEXT, user_id TEXT, deleted_at TEXT)"))
        conn.execute(text("CREATE TABLE embeddings (id TEXT, cmetadata JSON)"))
        for sid in (session_id, other_session):
            conn.execute(text("INSERT INTO chat_sessions VALUES (:id, 'owner', NULL)"), {"id": sid.hex})
        metadata = {"session_id": str(session_id), "content": "Exact excerpt", "page": 0,
                    "source": "/tmp/legacy-upload.pdf"}
        conn.execute(text("INSERT INTO embeddings VALUES (:id, :data)"),
                     {"id": passage_id.hex, "data": json.dumps(metadata)})

    assert postgres.get_pdf_passage(str(session_id), passage_id, "owner") == {
        "filename": "Uploaded PDF", "page": 1, "excerpt": "Exact excerpt",
    }
    assert postgres.get_pdf_passage(str(session_id), passage_id, "other") is None
    assert postgres.get_pdf_passage(str(other_session), passage_id, "owner") is None
    with engine.begin() as conn:
        conn.execute(text("UPDATE chat_sessions SET deleted_at = CURRENT_TIMESTAMP"))
    assert postgres.get_pdf_passage(str(session_id), passage_id, "owner") is None


def test_streamed_citation_survives_history_and_resolves_via_api(monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from langchain_core.documents import Document
    from langchain_core.language_models.fake_chat_models import FakeListChatModel
    from langchain_core.messages import AIMessage
    from app.api import chat, session
    from app.ai import agent, rag
    from app.auth.dependencies import get_current_user

    app = FastAPI()
    app.include_router(chat.router)
    app.include_router(session.router)
    app.dependency_overrides[get_current_user] = lambda: {"sub": "reader"}
    client = TestClient(app)
    sid, pid = str(uuid4()), uuid4()
    doc = Document(page_content="Deadline: Friday.", metadata={"passage_id": str(pid)})
    monkeypatch.setattr(chat.limiter, "enabled", False)
    monkeypatch.setattr(chat, "register_session_owner", lambda *_: None)
    monkeypatch.setattr(agent, "session_has_documents", lambda _: True)
    monkeypatch.setattr(agent, "_plan_document_search", lambda *args: agent.DocumentSearchPlan("deadline"))
    monkeypatch.setattr(agent, "get_rag_docs", lambda *args: [doc])
    monkeypatch.setattr(rag, "_get_rag_llm", lambda **kwargs: FakeListChatModel(responses=["Friday [S1]."]))
    with patch.object(agent, "memory") as memory:
        memory.get_messages.return_value = []
        response = client.post("/chat", json={"session_id": sid, "message": "When?"})
        assert response.status_code == 200
        assert response.text == f"Friday [S1].\n\n[S1]: #pdf-source-{pid}"
        memory.add_ai_message.assert_called_once_with(sid, response.text)
        with patch.object(session, "verify_session_owner", return_value=True), patch.object(session, "get_session_history") as history:
            history.return_value.messages = [AIMessage(content=response.text)]
            assert client.get(f"/sessions/{sid}").json()["messages"][0]["content"] == response.text
    passage = {"page": 2, "filename": "Policy.pdf", "excerpt": doc.page_content}
    with patch.object(session, "get_pdf_passage", return_value=passage) as lookup:
        assert client.get(f"/sessions/{sid}/citations/{pid}").json() == passage
        lookup.assert_called_once_with(sid, pid, "reader")
