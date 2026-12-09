"""
Conversation memory with in-process LRU checkpointing — THREAD-SAFE.

Persistence uses the refactored `messages` SQLAlchemy table
(backend/app/db/postgres.py) instead of the legacy LangChain
`langchain_chat_history` table. The `messages` table was introduced as part
of the schema v2 refactor specifically to replace `langchain_chat_history`,
so the old LangChain table is no longer required by the app.

Architecture:
  ┌───────────────────────────────────────────────────────────┐
  │  _SessionCache (per-session checkpoint)                   │
  │  ├─ messages: list[BaseMessage]   ← cached in RAM         │
  │  ├─ last_access: float           ← for TTL eviction       │
  └───────────────────────────────────────────────────────────┘

  ┌───────────────────────────────────────────────────────────┐
  │  CheckpointedMemory (global singleton — thread-safe)      │
  │  ├─ _cache: OrderedDict[session_id → _SessionCache]      │
  │  ├─ _lock: threading.Lock                                 │
  │  ├─ Reads: served from cache (0 DB calls if warm)        │
  │  └─ Writes: append to cache + write-through to DB (messages table)
  └───────────────────────────────────────────────────────────┘

Multi-user safety:
  - All cache operations are protected by a threading.Lock
  - Each user's session is independently cached
  - DB remains the durable source of truth
  - The session must already exist in `chat_sessions` (registered via
    register_session_owner) before messages are written, since `messages`
    has a foreign key to `chat_sessions.session_id`.
"""

import time
import threading
from collections import OrderedDict
from dataclasses import dataclass, field
from typing import List
from uuid import UUID
from datetime import datetime, timezone

from sqlalchemy.orm import Query
from langchain_core.messages import BaseMessage, HumanMessage, AIMessage

from app.db.postgres import SessionLocal, ChatSession
from app.db.postgres import Message as _ORMMessage
from app.config import settings
from app.utils.logger import logger


# ── Role mapping between ORM rows and LangChain messages ─────────


def _orm_role_to_message(role: str, content: str, message_id: UUID) -> BaseMessage:
    """Convert a stored role string back into a LangChain message."""
    if role == "ai":
        return AIMessage(content=content, id=str(message_id))
    # "human" (and any legacy role) -> HumanMessage
    return HumanMessage(content=content, id=str(message_id))


def _message_to_orm_role(message: BaseMessage) -> str:
    """Convert a LangChain message into its stored role string."""
    if isinstance(message, AIMessage):
        return "ai"
    return "human"


# ── Lightweight history object (duck-typed like BaseChatMessageHistory) ─


class _SimpleHistory:
    """Backward-compatible history handle exposing a `.messages` list."""

    def __init__(self, messages: List[BaseMessage]):
        self.messages = list(messages)


# ── DB helpers (messages table) ──────────────────────────────────


def _parse_uuid(session_id: str):
    try:
        return UUID(session_id)
    except (ValueError, AttributeError, TypeError):
        return None


def _load_messages(session_id: str) -> List[BaseMessage]:
    """Read all messages for a session from the `messages` table, oldest first."""
    session_uuid = _parse_uuid(session_id)
    if session_uuid is None:
        return []
    with SessionLocal() as db:
        rows: Query = (
            db.query(_ORMMessage)
            .filter(_ORMMessage.session_id == session_uuid)
            .order_by(_ORMMessage.created_at.asc(), _ORMMessage.id.asc())
        )
        return [_orm_role_to_message(r.role, r.content, r.id) for r in rows.all()]


def _append_message(session_id: str, role: str, content: str) -> None:
    """Insert one message row into the `messages` table (write-through)."""
    session_uuid = _parse_uuid(session_id)
    if session_uuid is None:
        return
    with SessionLocal() as db:
        session_record = db.get(ChatSession, session_uuid, with_for_update=True)
        if session_record is None:
            db.add(ChatSession(session_id=session_uuid, user_id="system"))
            db.flush()
        db.add(_ORMMessage(session_id=session_uuid, role=role, content=content))
        db.commit()


def _delete_messages(session_id: str) -> None:
    """Delete all message rows for a session from the `messages` table."""
    session_uuid = _parse_uuid(session_id)
    if session_uuid is None:
        return
    with SessionLocal() as db:
        db.query(_ORMMessage).filter(
            _ORMMessage.session_id == session_uuid
        ).delete()
        db.commit()


# ── Per-session cache entry ──────────────────────────────────────


@dataclass
class _SessionCache:
    """Holds cached messages for one session."""
    messages: List[BaseMessage] = field(default_factory=list)
    last_access: float = field(default_factory=time.time)
    revision: datetime | None = None
    _loaded: bool = False

    def load_if_needed(self, session_id: str) -> List[BaseMessage]:
        """Load messages from the `messages` table on first access (cold cache)."""
        if not self._loaded:
            self.messages = _load_messages(session_id)
            self._loaded = True
            self.last_access = time.time()
            logger.info(
                f"Cold cache: loaded {len(self.messages)} messages from DB"
            )
        return self.messages

    def is_expired(self, ttl: int) -> bool:
        """Check if this cache entry has exceeded its TTL."""
        return (time.time() - self.last_access) > ttl


# ── CheckpointedMemory ───────────────────────────────────────────


class CheckpointedMemory:
    """
    In-process LRU memory cache over the `messages` table.
    Thread-safe for concurrent multi-user access.

    - Reads are served from an OrderedDict cache (O(1) lookup).
    - Writes go to both cache and DB (write-through).
    - Stale sessions are evicted by TTL or LRU overflow.
    - DB is always the source of truth for disaster recovery.
    - All operations are protected by a threading.Lock.
    """

    def __init__(
        self,
        max_sessions: int = settings.memory_cache_max_sessions,
        ttl_seconds: int = settings.memory_cache_ttl,
    ):
        self._cache: OrderedDict[str, _SessionCache] = OrderedDict()
        self._max_sessions = max_sessions
        self._ttl = ttl_seconds
        self._lock = threading.Lock()
        logger.info(
            f"CheckpointedMemory initialized "
            f"(max_sessions={max_sessions}, ttl={ttl_seconds}s, thread_safe=True)"
        )

    def _evict_if_needed(self) -> None:
        """Remove oldest sessions when cache is full. Must be called under lock."""
        while len(self._cache) > self._max_sessions:
            evicted_id, _ = self._cache.popitem(last=False)
            logger.info(f"LRU evicted session {evicted_id[:8]}...")

    def _get_or_create(self, session_id: str) -> _SessionCache:
        """Get a cached session or create a new one. Must be called under lock."""
        if session_id in self._cache:
            entry = self._cache[session_id]
            # Check TTL — if expired, reload from DB
            if entry.is_expired(self._ttl):
                logger.info(f"TTL expired for session {session_id[:8]}... — reloading")
                entry._loaded = False
                entry.load_if_needed(session_id)
            # Move to end of OrderedDict (most recently used)
            self._cache.move_to_end(session_id)
            entry.last_access = time.time()
            return entry

        # Cache miss: create new entry (loaded lazily on first read/write)
        logger.info(f"Cache miss for session {session_id[:8]}... — loading from DB")
        entry = _SessionCache()
        self._cache[session_id] = entry
        self._evict_if_needed()
        return entry

    def get_messages(self, session_id: str) -> List[BaseMessage]:
        """
        Get all messages for a session (from cache if warm).
        This is the hot path — avoids DB reads in active conversations.
        Thread-safe.
        """
        with self._lock:
            entry = self._get_or_create(session_id)
            return list(entry.load_if_needed(session_id))  # return a copy

    def observe_revision(self, session_id: str, revision: datetime) -> None:
        """Discard a warm checkpoint after another worker replaced a reply."""
        with self._lock:
            entry = self._get_or_create(session_id)
            if entry.revision != revision:
                entry._loaded = False
                entry.revision = revision

    def replace_reply(self, session_id: str, answer: AIMessage, replacement: str) -> bool:
        """Commit only if the selected reply is still the last saved turn."""
        with self._lock, SessionLocal() as db:
            session = db.get(ChatSession, UUID(session_id), with_for_update=True)
            if session is None or session.deleted_at is not None:
                return False
            last = (db.query(_ORMMessage).filter_by(session_id=session.session_id)
                    .order_by(_ORMMessage.created_at.desc(), _ORMMessage.id.desc()).first())
            if last is None or str(last.id) != answer.id or last.content != answer.content:
                return False
            last.content = replacement
            session.updated_at = datetime.now(timezone.utc).replace(tzinfo=None)
            db.commit()
            self._cache.pop(session_id, None)
            return True

    def add_user_message(self, session_id: str, content: str) -> None:
        """Write-through: append to cache + persist to DB. Thread-safe."""
        with self._lock:
            entry = self._get_or_create(session_id)
            entry.load_if_needed(session_id)
            _append_message(session_id, "human", content)
            entry.messages.append(HumanMessage(content=content))
            entry.last_access = time.time()

    def add_ai_message(self, session_id: str, content: str) -> None:
        """Write-through: append to cache + persist to DB. Thread-safe."""
        with self._lock:
            entry = self._get_or_create(session_id)
            entry.load_if_needed(session_id)
            _append_message(session_id, "ai", content)
            entry.messages.append(AIMessage(content=content))
            entry.last_access = time.time()

    def clear_session(self, session_id: str) -> None:
        """Clear a session from both cache and DB. Thread-safe."""
        with self._lock:
            if session_id in self._cache:
                self._cache.pop(session_id)
                logger.info(f"Cleared session {session_id[:8]}... from cache")
            _delete_messages(session_id)
            logger.info(f"Cleared session {session_id[:8]}... from DB")

    def get_pg_history(self, session_id: str) -> _SimpleHistory:
        """
        Backward-compatible accessor — returns a history object whose
        `.messages` property reflects the current `messages` table rows.
        Used by session.py for direct operations. Thread-safe.
        """
        with self._lock:
            entry = self._get_or_create(session_id)
            messages = list(entry.load_if_needed(session_id))
        return _SimpleHistory(messages)


# ── Module-level singleton ───────────────────────────────────────
memory = CheckpointedMemory()


def get_session_history(session_id: str) -> _SimpleHistory:
    """
    Backward-compatible accessor — returns a history object for a session.
    Used by session.py and anywhere that needs the `.messages` interface.
    """
    return _SimpleHistory(_load_messages(session_id))
