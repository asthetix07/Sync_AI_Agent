"""SQLAlchemy engine, session factory, Base, and schema initialization."""

from sqlalchemy import bindparam, create_engine, text
from sqlalchemy.orm import declarative_base, sessionmaker

from app.config import settings
from app.utils.logger import logger

# Unified DATABASE_URL serves both vector data (pgvector) and relational tables.
_DATABASE_URL = settings.get_database_url()

engine = create_engine(
    _DATABASE_URL,
    pool_pre_ping=True,
    pool_size=10,
    max_overflow=20,
    pool_recycle=1800,  # recycle connections every 30 min (prevents stale)
    pool_timeout=30,    # fail fast if pool exhausted (instead of hanging)
)
SessionLocal = sessionmaker(bind=engine)
Base = declarative_base()


def get_db():
    """Yield a SQLAlchemy session, closing it after use (FastAPI dependency style)."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def create_tables():
    """Ensure all required database tables and indexes exist.

    Preserves existing session and chat history across server reloads.
    """
    # Ensure ORM models are imported and registered on Base.metadata before create_all().
    import app.db.models  # noqa: F401

    with engine.begin() as conn:
        # Serialize schema discovery and creation when several API workers start together.
        conn.execute(text("SELECT pg_advisory_xact_lock(hashtext('sync_ai.create_tables'))"))
        Base.metadata.create_all(bind=conn)

    # Add the voice preference to older user tables.
    with engine.connect() as conn:
        try:
            conn.execute(
                text("ALTER TABLE users ADD COLUMN IF NOT EXISTS voice VARCHAR NOT NULL DEFAULT :voice")
                .bindparams(bindparam("voice", settings.default_voice, literal_execute=True))
            )
            conn.commit()
        except Exception as e:
            logger.debug(f"Users voice column migration note: {e}")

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
