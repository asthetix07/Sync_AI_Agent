"""
PostgreSQL session & ORM models for chat history, documents, and embeddings.

Uses DATABASE_URL (single PostgreSQL instance serves both vector data
via pgvector and chat history).

Schema (refactor v2):
  ┌─────────────┐     ┌──────────────┐     ┌─────────────────┐
  │   users     │     │ chat_sessions│     │   documents     │
  │  (openid)   │────<│ (user_id FK) │────<│ (session_id FK) │
  └─────────────┘     └──────────────┘     └─────────────────┘
                                              │
                                              │ 1:N
                                              ▼
                                      ┌──────────────┐
                                      │ document_chunks│
                                      │ (document_id FK)│
                                      └──────────────┘
                                              │
                                              │ 1:N
                                              ▼
                                      ┌──────────────┐
                                      │ embeddings   │
                                      │ (vector col) │
                                      └──────────────┘

User isolation: Every session is owned by a user. Each user can only
see/read/delete their own sessions.

Soft deletes: `deleted_at` nullable column on sessions and documents
instead of hard delete, with a background purge job.
"""

import uuid as uuid_module
from datetime import datetime, timezone

from sqlalchemy import (
    create_engine, Column, String, Text, DateTime, func,
    ForeignKey, Index, Boolean, Integer, JSON, BigInteger,
)
from sqlalchemy.dialects.postgresql import UUID as PG_UUID, JSONB
from sqlalchemy.orm import declarative_base, sessionmaker, relationship
from pgvector.sqlalchemy import Vector

from app.config import settings
from app.utils.logger import logger

# ── Engine & session factory ──────────────────────────────
# Unified DATABASE_URL replaces POSTGRE_URL + PG_URL.
_DATABASE_URL = settings.get_database_url()

engine = create_engine(
    _DATABASE_URL,
    pool_pre_ping=True,
    pool_size=10,
    max_overflow=20,
    pool_recycle=1800,    # recycle connections every 30 min (prevents stale)
    pool_timeout=30,      # fail fast if pool exhausted (instead of hanging)
)
SessionLocal = sessionmaker(bind=engine)
Base = declarative_base()


# ── ORM Models ────────────────────────────────────────────

class User(Base):
    """Google OAuth user profile data (replaces user_data_sync_ai)."""
    __tablename__ = "users"

    id = Column(PG_UUID(as_uuid=True), primary_key=True, default=uuid_module.uuid4)
    openid = Column(String, unique=True, index=True, nullable=False)  # Google sub claim
    email = Column(String, nullable=False, index=True)
    name = Column(String, nullable=True)
    profile_url = Column(Text, nullable=True)
    voice = Column(String, nullable=False, server_default="nadine", default="nadine")
    created_at = Column(DateTime, server_default=func.now())
    updated_at = Column(DateTime, server_default=func.now(), onupdate=func.now())


class ChatSession(Base):
    """
    Tracks unique chat sessions WITH user ownership.
    This is the user isolation layer — each session is tied to a user_id
    (stores the Google openid / JWT sub claim as a string).
    """
    __tablename__ = "chat_sessions"

    session_id = Column(PG_UUID(as_uuid=True), primary_key=True, default=uuid_module.uuid4)
    user_id = Column(String, index=True, nullable=False)  # Google openid / JWT sub
    title = Column(String, default="New Chat")
    deleted_at = Column(DateTime, nullable=True)  # soft delete
    created_at = Column(DateTime, server_default=func.now())
    updated_at = Column(DateTime, server_default=func.now(), onupdate=func.now())

    messages = relationship("Message", back_populates="session", cascade="all, delete-orphan")
    documents = relationship("Document", back_populates="session", cascade="all, delete-orphan")


class Message(Base):
    """Individual messages within a chat session."""
    __tablename__ = "messages"

    id = Column(PG_UUID(as_uuid=True), primary_key=True, default=uuid_module.uuid4)
    session_id = Column(PG_UUID(as_uuid=True), ForeignKey("chat_sessions.session_id", ondelete="CASCADE"), index=True, nullable=False)
    role = Column(String, nullable=False)           # "human" or "ai" or "tool"
    content = Column(Text, nullable=False)
    created_at = Column(DateTime, server_default=func.now())

    session = relationship("ChatSession", back_populates="messages")


class Document(Base):
    """Ingested PDF metadata per session."""
    __tablename__ = "documents"

    id = Column(PG_UUID(as_uuid=True), primary_key=True, default=uuid_module.uuid4)
    session_id = Column(PG_UUID(as_uuid=True), ForeignKey("chat_sessions.session_id", ondelete="CASCADE"), index=True, nullable=False)
    filename = Column(String, nullable=False)
    chunk_count = Column(Integer, default=0)
    deleted_at = Column(DateTime, nullable=True)  # soft delete
    uploaded_at = Column(DateTime, server_default=func.now())

    session = relationship("ChatSession", back_populates="documents")
    chunks = relationship("DocumentChunk", back_populates="document", cascade="all, delete-orphan")


class DocumentChunk(Base):
    """Chunk metadata (pre-vector) — enables hybrid (BM25 + vector) search."""
    __tablename__ = "document_chunks"

    id = Column(PG_UUID(as_uuid=True), primary_key=True, default=uuid_module.uuid4)
    document_id = Column(PG_UUID(as_uuid=True), ForeignKey("documents.id", ondelete="CASCADE"), index=True, nullable=False)
    chunk_index = Column(Integer, nullable=False)
    content = Column(Text, nullable=False)
    # Full-text search vector for BM25 hybrid search
    content_tsv = Column("content_tsv", JSON, nullable=True)  # store precomputed ts_vector-ish metadata
    metadata_ = Column("metadata", JSON, nullable=True)  # arbitrary chunk metadata
    created_at = Column(DateTime, server_default=func.now())

    document = relationship("Document", back_populates="chunks")
    embedding = relationship("Embedding", back_populates="chunk", uselist=False, cascade="all, delete-orphan")


class Collection(Base):
    """Vector collection metadata — stores embedding model & dimension per collection."""
    __tablename__ = "collections"

    id = Column(PG_UUID(as_uuid=True), primary_key=True, default=uuid_module.uuid4)
    name = Column(String, unique=True, nullable=False)  # e.g. "documents"
    embedding_model = Column(String, nullable=False)
    embedding_dimension = Column(Integer, nullable=False)
    created_at = Column(DateTime, server_default=func.now())

    embeddings = relationship("Embedding", back_populates="collection", cascade="all, delete-orphan")


class Embedding(Base):
    """Vector store row — replaces langchain_pg_embedding."""
    __tablename__ = "embeddings"

    id = Column(PG_UUID(as_uuid=True), primary_key=True, default=uuid_module.uuid4)
    collection_id = Column(PG_UUID(as_uuid=True), ForeignKey("collections.id", ondelete="CASCADE"), index=True, nullable=False)
    document_chunk_id = Column(PG_UUID(as_uuid=True), ForeignKey("document_chunks.id", ondelete="SET NULL"), index=True, nullable=True)
    embedding = Column(Vector(settings.embedding_dimension), nullable=False)
    cmetadata = Column(JSONB, nullable=True)  # session_id, content, etc.
    created_at = Column(DateTime, server_default=func.now())

    collection = relationship("Collection", back_populates="embeddings")
    chunk = relationship("DocumentChunk", back_populates="embedding")


# ── Helper functions (updated for unified schema) ─────────

def get_db():
    """Yield a SQLAlchemy session, closing it after use (FastAPI dependency style)."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def upsert_user_data(
    *,
    openid: str,
    name: str | None,
    email: str,
    profile_url: str | None,
) -> dict[str, str | None | bool]:
    """Insert or update a Google OAuth user row.

    Returns a dict with user data plus `is_new_user` (True on first signup).
    """
    with SessionLocal() as db:
        user = db.query(User).filter(User.openid == openid).first()
        is_new_user = user is None

        if is_new_user:
            user = User(
                openid=openid,
                name=name,
                email=email,
                profile_url=profile_url,
                voice="nadine",
            )
            db.add(user)
        else:
            user.name = name
            user.email = email
            # Only update profile_url from Google if user has no custom Cloudinary avatar
            if profile_url and (not user.profile_url or "cloudinary.com" not in user.profile_url):
                user.profile_url = profile_url

        db.commit()
        db.refresh(user)
        return {
            "openid": user.openid,
            "name": user.name,
            "email": user.email,
            "profile_url": user.profile_url,
            "voice": user.voice or "nadine",
            "is_new_user": is_new_user,
        }


def get_user_by_openid(openid: str) -> dict | None:
    """Look up a user by their Google openid (sub claim).

    Returns a dict with user data, or None if not found.
    """
    with SessionLocal() as db:
        user = db.query(User).filter(User.openid == openid).first()
        if user is None:
            return None
        return {
            "openid": user.openid,
            "name": user.name,
            "email": user.email,
            "profile_url": user.profile_url,
            "voice": user.voice or "nadine",
        }


def get_user_voice(openid: str) -> str:
    """Return the user's saved TTS voice preference (defaults to 'nadine')."""
    with SessionLocal() as db:
        user = db.query(User).filter(User.openid == openid).first()
        if user and user.voice:
            return user.voice
        return "nadine"


def update_user_voice(openid: str, voice: str) -> str:
    """Persist the user's preferred TTS voice in the users table."""
    with SessionLocal() as db:
        user = db.query(User).filter(User.openid == openid).first()
        if user is None:
            raise LookupError(f"User not found for openid '{openid}'")
        user.voice = voice
        db.commit()
        db.refresh(user)
        return user.voice


def register_session_owner(session_id: str, user_id: str) -> None:
    """
    Register a session as belonging to a user.
    Called on first message in a session to establish ownership.
    If the session already exists, this is a no-op (doesn't change owner).

    session_id is a UUID string; user_id is the Google openid (JWT sub).
    """
    session_uuid = uuid_module.UUID(session_id)

    with SessionLocal() as db:
        existing = db.get(ChatSession, session_uuid)
        if existing is None:
            session = ChatSession(session_id=session_uuid, user_id=user_id)
            db.add(session)
            db.commit()
            logger.info(f"Registered session {str(session_id)[:8]}... owned by user {user_id[:8]}...")
        elif existing.deleted_at is not None or existing.user_id not in (None, "", user_id):
            raise PermissionError("Session is unavailable")
        elif existing.user_id is None or existing.user_id == "":
            # Backfill: session exists but has no owner (legacy data)
            existing.user_id = user_id
            db.commit()
            logger.info(f"Backfilled owner for session {str(session_id)[:8]}... → user {user_id[:8]}...")


def get_pdf_passage(session_id: str, passage_id: uuid_module.UUID, user_id: str) -> dict | None:
    """Read the stored excerpt only within its owner's active session."""
    session_uuid = uuid_module.UUID(session_id)
    with SessionLocal() as db:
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


def record_document(session_id: str, filename: str, chunk_count: int) -> Document:
    """Record an uploaded document in the documents table, ensuring session exists."""
    session_uuid = uuid_module.UUID(session_id)
    with SessionLocal() as db:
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


def get_user_sessions(user_id: str) -> list[dict]:
    """
    Get all session_ids owned by a specific user, with message counts.
    user_id is the Google openid (JWT sub).
    """
    with SessionLocal() as db:
        from sqlalchemy import text
        result = db.execute(text(
            """
            SELECT cs.session_id, COUNT(m.id) as msg_count
            FROM chat_sessions cs
            LEFT JOIN messages m ON cs.session_id = m.session_id
            WHERE cs.user_id = :user_id AND cs.deleted_at IS NULL
            GROUP BY cs.session_id
            ORDER BY cs.updated_at DESC
            """
        ), {"user_id": user_id})
        return [
            {"session_id": str(row[0]), "message_count": row[1]}
            for row in result.fetchall()
        ]


def verify_session_owner(session_id: str, user_id: str) -> bool:
    """
    Check if a session belongs to a specific user.
    Returns True if the user owns the session.
    user_id is the Google openid (JWT sub).
    """
    try:
        session_uuid = uuid_module.UUID(session_id)
    except (ValueError, AttributeError):
        return False

    with SessionLocal() as db:
        session = db.get(ChatSession, session_uuid)
        if session is None:
            return False
        if session.deleted_at is not None:
            return False
        return session.user_id == user_id


def session_has_documents(session_id: str) -> bool:
    """Check if a session has any uploaded active documents or embeddings."""
    try:
        session_uuid = uuid_module.UUID(session_id)
    except (ValueError, AttributeError, TypeError):
        return False

    with SessionLocal() as db:
        doc = db.query(Document.id).filter(
            Document.session_id == session_uuid,
            Document.deleted_at.is_(None),
        ).first()
        if doc is not None:
            return True
        from sqlalchemy import text
        r = db.execute(
            text("SELECT 1 FROM embeddings WHERE cmetadata ->> 'session_id' = :sid LIMIT 1"),
            {"sid": session_id},
        ).fetchone()
        return r is not None


def delete_session_all_tables(session_id: str) -> dict[str, int]:
    """
    Comprehensive deletion: remove ALL data for a session from every active table.

    Cleans up:
      1. chat_sessions          — ownership record (soft delete)
      2. messages                — ORM message rows
      3. documents              — soft delete
      4. embeddings             — vector embeddings for this session
      5. document_chunks        — PDF chunk metadata
    """
    from sqlalchemy import text

    session_uuid = uuid_module.UUID(session_id)
    deleted: dict[str, int] = {}

    with SessionLocal() as db:
        # 1. Soft-delete chat_sessions
        r = db.execute(
            text("UPDATE chat_sessions SET deleted_at = :now WHERE session_id = :sid AND deleted_at IS NULL"),
            {"sid": str(session_uuid), "now": datetime.now(timezone.utc)},
        )
        deleted["chat_sessions"] = r.rowcount

        # 2. messages (hard delete)
        r = db.execute(
            text("DELETE FROM messages WHERE session_id = :sid"),
            {"sid": str(session_uuid)},
        )
        deleted["messages"] = r.rowcount

        # 3. documents (soft delete)
        r = db.execute(
            text("UPDATE documents SET deleted_at = :now WHERE session_id = :sid AND deleted_at IS NULL"),
            {"sid": str(session_uuid), "now": datetime.now(timezone.utc)},
        )
        deleted["documents"] = r.rowcount

        # 4. embeddings for this session (hard delete)
        r = db.execute(
            text("DELETE FROM embeddings WHERE cmetadata ->> 'session_id' = :sid"),
            {"sid": str(session_uuid)},
        )
        deleted["embeddings"] = r.rowcount

        # 5. document_chunks
        r = db.execute(
            text("DELETE FROM document_chunks dc USING documents d WHERE dc.document_id = d.id AND d.session_id = :sid"),
            {"sid": str(session_uuid)},
        )
        deleted["document_chunks"] = r.rowcount

        db.commit()

    return deleted


# ── Table creation helper ─────────────────────────────────
def create_tables():
    """
    Ensure all required database tables and indexes exist.
    Preserves existing session and chat history across server reloads.
    """
    from sqlalchemy import text

    # Create all tables from models if they do not exist
    Base.metadata.create_all(bind=engine)

    # Ensure existing users tables get the voice column with default 'nadine'
    with engine.connect() as conn:
        try:
            conn.execute(
                text("ALTER TABLE users ADD COLUMN IF NOT EXISTS voice VARCHAR NOT NULL DEFAULT 'nadine'")
            )
            conn.commit()
        except Exception as e:
            logger.debug(f"Users voice column migration note: {e}")

    # Create indexes
    _indexes = [
        "CREATE INDEX IF NOT EXISTS ix_embeddings_collection_id ON embeddings (collection_id)",
        "CREATE INDEX IF NOT EXISTS ix_embeddings_cmetadata_gin ON embeddings USING gin (cmetadata)",
        "CREATE INDEX IF NOT EXISTS ix_chat_sessions_user_id_created_at ON chat_sessions (user_id, created_at)",
        "CREATE INDEX IF NOT EXISTS ix_messages_session_id_created_at ON messages (session_id, created_at)",
        "CREATE INDEX IF NOT EXISTS ix_document_chunks_document_id_chunk_index ON document_chunks (document_id, chunk_index)",
    ]
    with engine.connect() as conn:
        for idx_sql in _indexes:
            try:
                conn.execute(text(idx_sql))
            except Exception as e:
                logger.debug(f"Index creation note: {e}")
        conn.commit()

    logger.info("Database tables verified/created")


# ── Legacy compatibility aliases ──────────────────────────
# These keep existing imports working during the transition period.

def delete_session_record(session_id: str) -> None:
    """Legacy wrapper — deletes the ChatSession ownership record."""
    from sqlalchemy import text
    try:
        session_uuid = uuid_module.UUID(session_id)
    except (ValueError, AttributeError):
        return
    with SessionLocal() as db:
        db.execute(
            text("DELETE FROM chat_sessions WHERE session_id = :sid"),
            {"sid": str(session_uuid)},
        )
        db.commit()


def save_user_profile_picture(
    *,
    openid: str,
    profile_url: str,
    public_id: str | None = None,
) -> dict[str, str | None]:
    """Upsert profile picture (legacy wrapper — uses new users table)."""
    with SessionLocal() as db:
        user = db.query(User).filter(User.openid == openid).first()
        if user is None:
            user = User(openid=openid, email="", name=None, profile_url=profile_url)
            db.add(user)
            db.flush()
        else:
            user.profile_url = profile_url
        db.commit()
        return {
            "openid": user.openid,
            "profile_url": user.profile_url,
            "public_id": public_id,
        }


def get_user_profile_picture(openid: str) -> str | None:
    """Fetch custom profile picture URL for a user."""
    with SessionLocal() as db:
        user = db.query(User).filter(User.openid == openid).first()
        if user and user.profile_url:
            return user.profile_url
        return None
