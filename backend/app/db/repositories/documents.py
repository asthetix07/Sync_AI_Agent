"""Document repository — persistence helpers for uploaded PDF metadata."""

import uuid as uuid_module

import app.db.session as db_session
from app.db.models import ChatSession, Document


def record_document(session_id: str, filename: str, chunk_count: int) -> Document:
    """Record an uploaded document in the documents table, ensuring session exists."""
    session_uuid = uuid_module.UUID(session_id)
    with db_session.SessionLocal() as db:
        existing = db.get(ChatSession, session_uuid)
        if existing is None:
            db.add(ChatSession(session_id=session_uuid, user_id="system"))
            db.flush()
        doc = Document(
            id=uuid_module.uuid4(),
            session_id=session_uuid,
            filename=filename,
            chunk_count=chunk_count,
        )
        db.add(doc)
        db.commit()
        return doc
