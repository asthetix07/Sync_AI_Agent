"""Database facade re-exporting session management, ORM models, and domain repositories.

For new code, prefer importing directly from:
  - ``app.db.session`` (``engine``, ``SessionLocal``, ``Base``, ``get_db``, ``create_tables``)
  - ``app.db.models`` (``User``, ``ChatSession``, ``Message``, ``Document``, ``DocumentChunk``, ``Collection``, ``Embedding``)
  - ``app.db.repositories`` (user, session, and document persistence helpers)
"""

from app.db.models import (
    ChatSession,
    Collection,
    Document,
    DocumentChunk,
    Embedding,
    Message,
    User,
)
from app.db.repositories import (
    delete_session_all_tables,
    delete_session_record,
    get_pdf_passage,
    get_user_by_openid,
    get_user_profile_picture,
    get_user_sessions,
    get_user_voice,
    record_document,
    register_session_owner,
    save_user_profile_picture,
    session_has_documents,
    update_user_voice,
    upsert_user_data,
    verify_session_owner,
)
from app.db.session import Base, SessionLocal, create_tables, engine, get_db

__all__ = [
    "Base",
    "ChatSession",
    "Collection",
    "Document",
    "DocumentChunk",
    "Embedding",
    "Message",
    "SessionLocal",
    "User",
    "create_tables",
    "delete_session_all_tables",
    "delete_session_record",
    "engine",
    "get_db",
    "get_pdf_passage",
    "get_user_by_openid",
    "get_user_profile_picture",
    "get_user_sessions",
    "get_user_voice",
    "record_document",
    "register_session_owner",
    "save_user_profile_picture",
    "session_has_documents",
    "update_user_voice",
    "upsert_user_data",
    "verify_session_owner",
]
