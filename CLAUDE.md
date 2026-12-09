# Sync AI — CLAUDE.md

Project context for Claude Code and developers when working on this repository. Sync AI is a full-stack, enterprise-grade conversational AI assistant with persistent memory, PDF RAG ingestion (hybrid vector + BM25 search), context-aware web search routing, and OpenRouter chat completions.

## Repo layout

```
sync_ai/
  backend/            FastAPI + LangChain Python service (Python 3.11+)
    app/main.py          — app entry point, routers, middleware, /health, lifespan
    app/config.py        — Pydantic Settings (DATABASE_URL, API keys, models, security)
    app/api/             — chat.py, session.py, upload.py
    app/core/            — agent.py, rag.py, intent.py, key_pool.py, tools.py,
                         memory.py, rate_limit.py, dependencies.py, openrouter.py
    app/db/              — postgres.py (ORM models, session factory, CRUD),
                         vector_store.py, pgvector_store.py, vector_store_factory.py
    app/ingestion/       — loader.py, chunker.py, embedder.py (PDF ingestion pipeline)
    app/models/          — chat.py, upload.py (Pydantic request/response schemas)
    app/utils/           — logger.py, exceptions.py, email.py, cloudinary_service.py
    auth/                — oauth.py (Google OAuth, token refresh, profile pictures)
    tests/               — 10 pytest test suites (60 unit & integration tests)
    .env / env.example   — local configuration and tracked setup template
    pyproject.toml       — project config, ruff, mypy, pytest settings
    requirements.txt     — pinned Python dependencies
  Frontend/           Next.js 16 + TypeScript + Tailwind CSS 4 (Node 22.13+ (22.x) or 24+)
    src/app/            — App Router pages + API routes (auth, chat, layout)
    src/components/     — ChatView, ChatInput, Sidebar, SettingsModal, etc.
    src/lib/api.ts      — frontend API client
  CLAUDE.md           — this file (developer guide & conventions)
  README.md           — user-facing documentation & deployment guide
```

## How to run

### Backend (from `backend/`):
```bash
python -m venv .venv
.venv\Scripts\activate            # Windows (PowerShell)
# or source .venv/bin/activate    # Linux/macOS
pip install -r requirements.txt
cp env.example .env              # configure keys
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```
- **Interactive OpenAPI Docs:** http://localhost:8000/docs (disabled when `COOKIE_SECURE=true`)
- **Health Check:** http://localhost:8000/health (reports DB, vector store dimension, and key status)

### Frontend (from `Frontend/`):
```bash
npm ci
# Configure .env.local with BACKEND_BASE_URL and NEXT_PUBLIC_GOOGLE_CLIENT_ID
npm run dev                       # http://localhost:3000
```

### Running Tests:
```bash
# From backend directory:
pytest
# Or specific test file:
pytest tests/test_agent.py
```

## Environment Variables Reference

See `backend/app/config.py` (`Settings` class):

| Variable | Required | Description |
|---|---|---|
| `SECRET_KEY` | **Yes** | Secret string for signing JWT tokens |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | **Yes** | JWT expiration lifetime (e.g., `10080` for 7 days) |
| `ALGORITHM` | No | JWT signing algorithm (default: `HS256`) |
| `DATABASE_URL` | **Yes** | Unified PostgreSQL connection URI (`postgresql://...`) with pgvector |
| `OPENROUTER_API_KEY` / `OPENROUTER_API_KEYS` | **Yes** | OpenRouter key(s) (comma-separated enables round-robin rotation) |
| `OPENROUTER_CHAT_MODEL` | No | Chat model identifier (default: `nvidia/nemotron-3.5-super-vl:free`) |
| `GEMINI_API_KEY` / `GEMINI_API_KEYS` | **Yes** | Google Gemini key(s) used **exclusively for embeddings** |
| `EMBEDDING_MODEL` | No | Embedding model name (default: `gemini-embedding-2`) |
| `EMBEDDING_DIMENSION` | No | Embedding dimension fallback (default: `768`, auto-detected at runtime) |
| `SERPER_API_KEY` / `SERPER_API_KEYS` | No | Serper.dev Google Search API key(s) for real-time web search |
| `GOOGLE_CLIENT_ID` | **Yes** | Google OAuth Client ID for identity verification |
| `FRONTEND_ORIGIN` | No | Allowed frontend origin for CORS (default: `http://localhost:3000`) |
| `SYNC_AI_SYSTEM_PROMPT` | No | Custom assistant persona & instructions (supports `\n`) |
| `COOKIE_SECURE` | No | Set `True` in production for HTTPS-only cookies |
| `COOKIE_DOMAIN` | No | Scope cookies to production domain if needed |
| `REDIS_URL` | No | Optional Redis URI (`redis://localhost:6379`) for distributed rate limiting |
| `RESEND_API_KEY` | No | Resend API key for welcome and feedback emails |
| `CLOUDINARY_CLOUD_NAME`, `_API_KEY`, `_API_SECRET` | No | Cloudinary credentials for user profile picture uploads |

## Key Architecture & Core Subsystems

### 1. Chat & Intent Pipeline (`backend/app/core/agent.py`)
- **Memory Checkpoint:** Reads history from `CheckpointedMemory` (RAM LRU cache over PostgreSQL `messages` table; 0 DB calls when warm). Enforces strict human/AI alternation.
- **RAG Check:** If the session has uploaded documents (`session_has_documents`), rewrites query into a standalone retrieval question using conversational context and queries vector storage.
- **Hybrid Retrieval (`backend/app/core/rag.py`):** Combines cosine vector similarity + PostgreSQL full-text search (BM25) fused with Reciprocal Rank Fusion (RRF).
- **Smart Intent Classifier (`backend/app/core/intent.py`):**
  - *Heuristic pre-filter:* Evaluates keywords and temporal cues (resolves ~60% with 0 LLM calls).
  - *LLM classification:* When uncertain, invokes `ChatOpenRouter` (temperature=0) with recent context to output structured JSON intent.
  - *Web Search:* If search is needed, executes Google Search via Serper (`_execute_web_search`) and injects live news/snippets into context.
- **Streaming Response:** Generates response via `ChatOpenRouter.astream()` and streams SSE text chunks to the client (`POST /chat`). Writes both user and AI messages to memory.

### 2. Provider Separation & Key Rotation
- **Chat / RAG Provider:** OpenRouter is the sole chat completions provider (`app.core.openrouter.ChatOpenRouter`).
- **Embeddings Provider:** Gemini is used **strictly for vector embeddings** via the REST batch API in `app.db.pgvector_store.PgVectorStore`.
- **Key Pools:** `KeyPool` in `app.core.key_pool` provides thread-safe round-robin rotation across multiple API keys under concurrent load for OpenRouter, Serper, and Gemini.

### 3. Database & User Isolation (`backend/app/db/postgres.py`)
- **Single PostgreSQL Connection:** Unified under `DATABASE_URL`.
- **Table Schema:**
  - `users`: Google openid (`sub`), email, name, profile_url.
  - `chat_sessions`: `session_id` (UUID), `user_id` (Google `sub`), `deleted_at` (soft deletes).
  - `messages`: Individual chat turns tied to `chat_sessions.session_id`.
  - `documents` & `document_chunks`: Ingested document records and chunk metadata.
  - `collections` & `embeddings`: Native pgvector storage tagged with `cmetadata->>'session_id'`.
- **Ownership Verification:** All session read/delete routes enforce user isolation (`verify_session_owner`). Non-existing session IDs in writes auto-create session headers to prevent foreign key errors.

### 4. Authentication & Security
- **Dual Authentication (`backend/app/core/dependencies.py`):** Checks `access_token` httpOnly cookie first, with fallback to `Authorization: Bearer <token>` header.
- **Token Lifecycle:** Short-lived access token + long-lived (30d) refresh token via `POST /auth/refresh`.
- **Welcome Email:** Sent via Resend on initial signup only (`is_new_user == True`).
- **Profile Picture Uploads:** Managed via Cloudinary in `auth/oauth.py` and `app/utils/cloudinary_service.py`.
- **Security Middleware:** Security headers (HSTS, nosniff, frame-options DENY), 10 MB payload limiter, slowapi rate limiting.

## Conventions / Rules for Editing

- **Module Responsibilities:** Route handlers in `app/api/` or `auth/`, business logic in `app/core/`, database models and persistence in `app/db/`.
- **Imports:** Avoid dead imports; use `logger` from `app.utils.logger`.
- **Non-blocking Execution:** Run synchronous database/IO operations in worker threads via `asyncio.to_thread(...)`.
- **Database Safety:** `create_tables()` uses `Base.metadata.create_all()` and safe `CREATE INDEX IF NOT EXISTS` queries. It preserves live data across server reloads.
- **Validation:** Validate all session IDs as valid UUIDs before database queries (`UUID(session_id)`).
- **Timeouts:** Always specify explicit network timeouts on external HTTP client calls (e.g. `httpx.Timeout(120.0, connect=15.0)`).
