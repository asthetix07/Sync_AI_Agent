"""Session repository — ownership checks, session listing/deletion, and citation lookups."""

import uuid as uuid_module
from datetime import datetime, timezone

from sqlalchemy import text

import app.db.session as db_session
from app.db.models import ChatSession, Document, Embedding
from app.utils.logger import logger


def register_session_owner(session_id: str, user_id: str) -> datetime | None:
    """Register a session as belonging to a user, rejecting deleted or foreign sessions."""
    session_uuid = uuid_module.UUID(session_id)

    with db_session.SessionLocal() as db:
        existing = db.get(ChatSession, session_uuid)
        if existing is None:
            session = ChatSession(session_id=session_uuid, user_id=user_id)
            db.add(session)
            existing = session
            db.commit()
            logger.info(f"Registered session {str(session_id)[:8]}... owned by user {user_id[:8]}...")
        elif existing.deleted_at is not None or existing.user_id not in (None, "", user_id):
            raise PermissionError("Session is unavailable")
        elif existing.user_id is None or existing.user_id == "":
            # Backfill: session exists but has no owner (legacy data)
            existing.user_id = user_id
            db.commit()
            logger.info(f"Backfilled owner for session {str(session_id)[:8]}... → user {user_id[:8]}...")

        return existing.updated_at


def get_pdf_passage(session_id: str, passage_id: uuid_module.UUID, user_id: str) -> dict | None:
    """Read the stored excerpt only within its owner's active session."""
    session_uuid = uuid_module.UUID(session_id)
    with db_session.SessionLocal() as db:
        metadata = (
            db.query(Embedding.cmetadata)
            .filter(
                Embedding.id == passage_id,
                Embedding.cmetadata["session_id"].astext == session_id,
                db.query(ChatSession.session_id).filter(
                    ChatSession.session_id == session_uuid,
                    ChatSession.user_id == user_id,
                    ChatSession.deleted_at.is_(None),
                ).exists(),
            )
            .scalar()
        )
    if not metadata:
        return None
    page = metadata.get("page")
    return {
        "filename": metadata.get("filename") or "Uploaded PDF",
        "page": page + 1 if type(page) is int and page >= 0 else None,
        "excerpt": metadata.get("content", ""),
    }


def get_user_sessions(user_id: str) -> list[dict]:
    """Get all active session_ids owned by a specific user, with message counts."""
    with db_session.SessionLocal() as db:
        result = db.execute(
            text(
                """
                SELECT cs.session_id, COUNT(m.id) as msg_count
                FROM chat_sessions cs
                LEFT JOIN messages m ON cs.session_id = m.session_id
                WHERE cs.user_id = :user_id AND cs.deleted_at IS NULL
                GROUP BY cs.session_id
                ORDER BY cs.updated_at DESC
                """
            ),
            {"user_id": user_id},
        )
        return [
            {"session_id": str(row[0]), "message_count": row[1]}
            for row in result.fetchall()
        ]


def verify_session_owner(session_id: str, user_id: str) -> bool:
    """Return True if the active session belongs to the given user."""
    try:
        session_uuid = uuid_module.UUID(session_id)
    except (ValueError, AttributeError):
        return False

    with db_session.SessionLocal() as db:
        session = db.get(ChatSession, session_uuid)
        if session is None or session.deleted_at is not None:
            return False
        return session.user_id == user_id


def session_has_documents(session_id: str) -> bool:
    """Check if a session has any uploaded active documents or embeddings."""
    try:
        session_uuid = uuid_module.UUID(session_id)
    except (ValueError, AttributeError, TypeError):
        return False

    with db_session.SessionLocal() as db:
        doc = db.query(Document.id).filter(
            Document.session_id == session_uuid,
            Document.deleted_at.is_(None),
        ).first()
        if doc is not None:
            return True
        r = db.execute(
            text("SELECT 1 FROM embeddings WHERE cmetadata ->> 'session_id' = :sid LIMIT 1"),
            {"sid": session_id},
        ).fetchone()
        return r is not None


def delete_session_all_tables(session_id: str) -> dict[str, int]:
    """Soft-delete session/documents and purge messages, chunks, and embeddings."""
    session_uuid = uuid_module.UUID(session_id)
    deleted: dict[str, int] = {}

    with db_session.SessionLocal() as db:
        r = db.execute(
            text("UPDATE chat_sessions SET deleted_at = :now WHERE session_id = :sid AND deleted_at IS NULL"),
            {"sid": str(session_uuid), "now": datetime.now(timezone.utc)},
        )
        deleted["chat_sessions"] = r.rowcount

        r = db.execute(
            text("DELETE FROM messages WHERE session_id = :sid"),
            {"sid": str(session_uuid)},
        )
        deleted["messages"] = r.rowcount

        r = db.execute(
            text("UPDATE documents SET deleted_at = :now WHERE session_id = :sid AND deleted_at IS NULL"),
            {"sid": str(session_uuid), "now": datetime.now(timezone.utc)},
        )
        deleted["documents"] = r.rowcount

        r = db.execute(
            text("DELETE FROM embeddings WHERE cmetadata ->> 'session_id' = :sid"),
            {"sid": str(session_uuid)},
        )
        deleted["embeddings"] = r.rowcount

        r = db.execute(
            text("DELETE FROM document_chunks dc USING documents d WHERE dc.document_id = d.id AND d.session_id = :sid"),
            {"sid": str(session_uuid)},
        )
        deleted["document_chunks"] = r.rowcount

        db.commit()

    return deleted


def delete_session_record(session_id: str) -> None:
    """Legacy wrapper — hard-deletes the ChatSession ownership record."""
    try:
        session_uuid = uuid_module.UUID(session_id)
    except (ValueError, AttributeError):
        return
    with db_session.SessionLocal() as db:
        db.execute(
            text("DELETE FROM chat_sessions WHERE session_id = :sid"),
            {"sid": str(session_uuid)},
        )
        db.commit()
