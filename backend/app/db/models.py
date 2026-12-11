"""SQLAlchemy ORM models for users, chat sessions, messages, documents, and vector embeddings.

Schema:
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
"""

import uuid as uuid_module

from pgvector.sqlalchemy import Vector
from sqlalchemy import CheckConstraint, Column, DateTime, ForeignKey, Integer, JSON, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB, UUID as PG_UUID
from sqlalchemy.orm import relationship

from app.config import settings
from app.db.session import Base


class GreetingBatch(Base):
    """One anonymous batch shared by all workers, with a renewable refresh deadline."""

    __tablename__ = "greeting_batch"
    __table_args__ = (CheckConstraint("id = 1", name="greeting_batch_singleton"),)

    id = Column(Integer, primary_key=True, autoincrement=False)
    greetings = Column(JSONB(none_as_null=True), nullable=True)
    refresh_after = Column(DateTime(timezone=True), nullable=False)
    refresh_token = Column(PG_UUID(as_uuid=True), nullable=True)


class User(Base):
    """Google OAuth user profile data."""

    __tablename__ = "users"

    id = Column(PG_UUID(as_uuid=True), primary_key=True, default=uuid_module.uuid4)
    openid = Column(String, unique=True, index=True, nullable=False)  # Google sub claim
    email = Column(String, nullable=False, index=True)
    name = Column(String, nullable=True)
    profile_url = Column(Text, nullable=True)
    voice = Column(String, nullable=False, server_default=settings.default_voice, default=settings.default_voice)
    created_at = Column(DateTime, server_default=func.now())
    updated_at = Column(DateTime, server_default=func.now(), onupdate=func.now())


class ChatSession(Base):
    """Tracks unique chat sessions with user ownership (user_id = Google openid / JWT sub)."""

    __tablename__ = "chat_sessions"

    session_id = Column(PG_UUID(as_uuid=True), primary_key=True, default=uuid_module.uuid4)
    user_id = Column(String, index=True, nullable=False)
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
    session_id = Column(
        PG_UUID(as_uuid=True),
        ForeignKey("chat_sessions.session_id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    role = Column(String, nullable=False)  # "human" or "ai" or "tool"
    content = Column(Text, nullable=False)
    created_at = Column(DateTime, server_default=func.now())

    session = relationship("ChatSession", back_populates="messages")


class Document(Base):
    """Ingested PDF metadata per session."""

    __tablename__ = "documents"

    id = Column(PG_UUID(as_uuid=True), primary_key=True, default=uuid_module.uuid4)
    session_id = Column(
        PG_UUID(as_uuid=True),
        ForeignKey("chat_sessions.session_id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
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
    document_id = Column(
        PG_UUID(as_uuid=True),
        ForeignKey("documents.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    chunk_index = Column(Integer, nullable=False)
    content = Column(Text, nullable=False)
    content_tsv = Column("content_tsv", JSON, nullable=True)
    metadata_ = Column("metadata", JSON, nullable=True)
    created_at = Column(DateTime, server_default=func.now())

    document = relationship("Document", back_populates="chunks")
    embedding = relationship("Embedding", back_populates="chunk", uselist=False, cascade="all, delete-orphan")


class Collection(Base):
    """Vector collection metadata — stores embedding model & dimension per collection."""

    __tablename__ = "collections"

    id = Column(PG_UUID(as_uuid=True), primary_key=True, default=uuid_module.uuid4)
    name = Column(String, unique=True, nullable=False)
    embedding_model = Column(String, nullable=False)
    embedding_dimension = Column(Integer, nullable=False)
    created_at = Column(DateTime, server_default=func.now())

    embeddings = relationship("Embedding", back_populates="collection", cascade="all, delete-orphan")


class Embedding(Base):
    """Vector store row storing pgvector embeddings and chunk metadata."""

    __tablename__ = "embeddings"

    id = Column(PG_UUID(as_uuid=True), primary_key=True, default=uuid_module.uuid4)
    collection_id = Column(
        PG_UUID(as_uuid=True),
        ForeignKey("collections.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    document_chunk_id = Column(
        PG_UUID(as_uuid=True),
        ForeignKey("document_chunks.id", ondelete="SET NULL"),
        index=True,
        nullable=True,
    )
    embedding = Column(Vector(settings.embedding_dimension), nullable=False)
    cmetadata = Column(JSONB, nullable=True)  # session_id, content, etc.
    created_at = Column(DateTime, server_default=func.now())

    collection = relationship("Collection", back_populates="embeddings")
    chunk = relationship("DocumentChunk", back_populates="embedding")
