"""Exercise reply replacement against durable rows and verify the outgoing feedback message."""

from datetime import datetime, timedelta
from uuid import UUID, uuid4
from unittest.mock import AsyncMock

import httpx
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.api import chat, session
from app.ai import agent, memory as chat_memory
from app.auth.dependencies import get_current_user
from app.db import postgres, session as db_session
from app.services.email import client as email


def client_for_user(monkeypatch):
    app = FastAPI()
    app.include_router(chat.router)
    app.include_router(session.router)
    app.dependency_overrides[get_current_user] = lambda: {"sub": "reader", "name": "Alex"}
    monkeypatch.setattr(chat.limiter, "enabled", False)
    return TestClient(app)


def test_regenerate_replaces_only_latest_answer_and_rejects_stale_turn(monkeypatch, tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path / 'chat.db'}")
    for table in (postgres.ChatSession.__table__, postgres.Message.__table__):
        table.create(engine)
    factory = sessionmaker(bind=engine)
    monkeypatch.setattr(db_session, "SessionLocal", factory)
    monkeypatch.setattr(postgres, "SessionLocal", factory)
    monkeypatch.setattr(chat_memory, "SessionLocal", factory)
    client = client_for_user(monkeypatch)
    sid = str(uuid4())
    postgres.register_session_owner(sid, "reader")
    with factory.begin() as db:
        for i, (role, content) in enumerate([
            ("human", "First"), ("ai", "Earlier answer"), ("human", "Question"), ("ai", "Old answer"),
        ]):
            db.add(postgres.Message(session_id=UUID(sid), role=role, content=content,
                                    created_at=datetime(2026, 1, 1) + timedelta(seconds=i)))

    def evidence(session_id, question, history, provider):
        assert [m.content for m in history] == ["First", "Earlier answer"]
        assert question == "Question"
        return ([], [])

    async def generate(*args, **kwargs):
        yield "New "
        yield "answer [S1]"

    monkeypatch.setattr(agent, "_document_evidence", evidence)
    monkeypatch.setattr(agent, "rag_chat_stream", generate)
    payload = {"session_id": sid, "message": "Question", "previous_answer": "Old answer"}
    response = client.post("/chat", json=payload)
    assert response.status_code == 200
    assert response.text == "New answer [S1]"
    assert client.post("/chat", json=payload).status_code == 409
    assert [m["content"] for m in client.get(f"/sessions/{sid}").json()["messages"]] == [
        "First", "Earlier answer", "Question", "New answer [S1]",
    ]

    async def empty(*args, **kwargs):
        yield ""

    monkeypatch.setattr(agent, "rag_chat_stream", empty)
    payload["previous_answer"] = response.text
    assert client.post("/chat", json=payload).status_code == 502
    assert chat_memory.get_session_history(sid).messages[-1].content == response.text
    engine.dispose()


def test_feedback_mail_and_provider_failure(monkeypatch):
    client = client_for_user(monkeypatch)
    monkeypatch.setattr(chat.settings, "resend_api_key", "test")
    monkeypatch.setattr(email, "get_settings", lambda: chat.settings)
    post = AsyncMock(return_value=httpx.Response(200, request=httpx.Request("POST", "https://example.test")))
    monkeypatch.setattr(httpx.AsyncClient, "post", post)
    payload = {"query": "<script>question</script>", "response": "Answer & context", "suggestion": "Add sources"}
    assert client.post("/feedback", json=payload).json() == {"status": "success"}
    params = post.await_args.kwargs["json"]
    assert params["from"] == "Sync AI <suggestion@sync-ai.live>"
    assert params["to"] == ["am7348654@gmail.com"]
    assert params["subject"] == "Alex has suggested some improvements"
    assert "&lt;script&gt;question&lt;/script&gt;" in params["html"]
    assert "Answer &amp; context" in params["html"] and "Add sources" in params["html"]
    assert client.post("/feedback", json={**payload, "suggestion": " "}).status_code == 422
    post.side_effect = httpx.ReadTimeout("timeout")
    assert client.post("/feedback", json=payload).status_code == 502
    client.app.dependency_overrides.clear()
    assert client.post("/feedback", json=payload).status_code == 401


def test_incomplete_provider_stream_cannot_replace_a_saved_reply(monkeypatch):
    import asyncio
    import pytest
    from langchain_core.messages import HumanMessage
    from app.ai.openrouter import ChatOpenRouter

    # The connection closes cleanly after a token but before the SSE completion marker.
    transport = httpx.MockTransport(lambda request: httpx.Response(
        200, text='data: {"choices":[{"delta":{"content":"partial"}}]}\n\n'
    ))
    client = httpx.AsyncClient(transport=transport)
    monkeypatch.setattr(httpx, "AsyncClient", lambda **kwargs: client)

    async def consume():
        model = ChatOpenRouter(api_key="test")
        return [chunk async for chunk in model.astream([HumanMessage(content="Question")], require_complete=True)]

    with pytest.raises(RuntimeError, match="before completion"):
        asyncio.run(consume())
