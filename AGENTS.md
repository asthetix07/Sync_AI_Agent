# Sync AI — AGENTS.md

Project context for Codex and developers working on Sync AI. The assistant maintains conversation history and answers questions using uploaded PDFs, public web results, or both. Document answers cite the passages and web sources used.

## Repo layout

```
sync_ai/
  backend/            FastAPI + LangChain Python service (Python 3.11+)
    app/main.py          — app entry point, routers, middleware, /health, lifespan
    app/config.py        — Pydantic Settings (DATABASE_URL, API keys, models, security)
    app/api/             — auth.py, chat.py, session.py, upload.py, tts.py, stt.py
    app/ai/              — agent.py, rag.py, rerank.py, intent.py, openrouter.py,
                           memory.py, tools.py, tts.py, stt.py
    app/auth/            — security.py (JWT/cookies), dependencies.py (get_current_user)
    app/db/              — session.py (engine/SessionLocal/create_tables), models.py (ORM),
                           repositories/ (users.py, sessions.py, documents.py),
                           postgres.py (facade), vector_store.py, pgvector_store.py,
                           vector_store_factory.py
    app/ingestion/       — loader.py, chunker.py, embedder.py (PDF ingestion pipeline)
    app/models/          — chat.py, tts.py, upload.py (Pydantic request/response schemas)
    app/services/        — email/ (Resend client & logo), cloudinary/ (avatar uploads),
                           key_pool.py, rate_limit.py
    app/utils/           — logger.py, exceptions.py
    tests/               — backend unit and integration tests
    .env / env.example   — local configuration and tracked setup template
    pyproject.toml       — project config, ruff, mypy, pytest settings
    requirements.txt     — pinned Python dependencies
  Frontend/           Next.js 16 + TypeScript + Tailwind CSS 4 (Node 22.13+ (22.x) or 24+)
    src/app/            — App Router pages + API routes (auth, chat, layout)
    src/components/     — chat/ (ChatLayout, ChatView, ChatInput, HomeView, Sidebar),
                          modals/ (PdfCitationDialog, SettingsModal, SignupDialog),
                          providers/ (GoogleAuthProvider, ThemeProvider), ui/
    src/lib/seo.ts      — production origin, public pages, canonical URLs and sharing metadata
    src/hooks/          — useVoiceRecorder.ts
    src/lib/api/        — modular API client (client.ts, auth.ts, chat.ts, sessions.ts,
                          uploads.ts, audio.ts, index.ts)
  AGENTS.md           — this file (developer guide & conventions)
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
# Document retrieval, mixed answers, reranking fallback, and citation access:
pytest tests/test_document_answers.py tests/test_pdf_citations.py
```

From `Frontend/`, run `npm run build` followed by `node --test tests/seo.test.mjs` to check the production HTML, sitemap, crawler rules and Markdown routes. Add new indexable pages to `publicPages` in `src/lib/seo.ts` and export `publicMetadata(path)` from the page. Keep private routes out of the sitemap.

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
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | No | Configure both for Workers AI passage reranking. Omit either to rank locally. |
| `CLOUDFLARE_RERANK_MODEL` | No | Workers AI reranker (default `@cf/baai/bge-reranker-base`). |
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

### 1. Chat & Intent Pipeline (`backend/app/ai/agent.py`)
- **Memory Checkpoint:** Reads history from `CheckpointedMemory` (RAM LRU cache over PostgreSQL `messages` table; 0 DB calls when warm). Enforces strict human/AI alternation.
- **Document search planning.** `_document_evidence` checks `session_has_documents(session_id)` before planning retrieval. For sessions with PDFs, `_plan_document_search` uses the existing query-rewrite call to produce a standalone `document_query` and an optional public `web_query`. Explicit PDF-only requests suppress web search. The original user question goes to the answer model.
- **Retrieval and reranking.** `get_rag_docs` in `app/ai/rag.py` retrieves up to `3 * k` candidates from the current session using pgvector cosine similarity and PostgreSQL full-text search (`ts_rank_cd`) combined by reciprocal rank fusion. With the default `k=4`, `app/ai/rerank.py` considers up to 12 passages, removes blanks and duplicate text within a source, and asks Cloudflare Workers AI for the best four matches to the document query. It maps the returned zero-based context IDs back to the original passages so citation IDs survive reordering. On a timeout, rate limit, or invalid response, it ranks locally using retrieval order, query-term coverage, and adjacent term matches.
- **Combined PDF and web answers.** When the planner supplies a public query, `search_web_sources` in `app/ai/tools.py` fetches up to five organic Serper results. The answer model receives the selected PDF passages and web snippets together. If web search fails or yields no usable sources, the answer can still cite the PDF and includes a web-unavailable notice.
- **Ordinary chat routing (`backend/app/ai/intent.py`).** When the document path does not handle a turn:
  - *Heuristic pre-filter:* Evaluates keywords and temporal cues (resolves ~60% with 0 LLM calls).
  - *LLM classification:* When uncertain, invokes `ChatOpenRouter` (temperature=0) with recent context to output structured JSON intent.
  - *Web Search:* If search is needed, executes Google Search via Serper (`_execute_web_search`) and injects live news/snippets into context.
- **Streaming Response:** Generates response via `ChatOpenRouter.astream()` and streams SSE text chunks to the client (`POST /chat`). Writes both user and AI messages to memory.

#### Citation rendering and storage

`app/ai/rag.py` labels the final PDF passages `[S1]`, `[S2]`, etc., and web snippets `[W1]`, `[W2]`, etc. These labels are local to each answer. The backend appends Markdown reference definitions to the saved answer, so links still resolve when chat history reloads. If the model omits inline citations, the footer lists the retrieved sources.

In `ChatView.tsx`, clicking a PDF citation opens `PdfCitationDialog.tsx`. The dialog uses the frontend session proxy to call `GET /sessions/{session_id}/citations/{passage_id}`. The backend looks up the original embedding row within the signed-in user's active session and returns the stored excerpt, filename, and one-based page number when available. Legacy passages without a filename display as **Uploaded PDF**. Web citations open the URL returned by Serper.

### 2. Provider Separation & Key Rotation
- **Chat / RAG Provider:** OpenRouter is the sole chat completions provider (`app.ai.openrouter.ChatOpenRouter`).
- **Embeddings Provider:** Gemini is used **strictly for vector embeddings** via the REST batch API in `app.db.pgvector_store.PgVectorStore`.
- **Key Pools:** `KeyPool` in `app.services.key_pool` provides thread-safe round-robin rotation across multiple API keys under concurrent load for OpenRouter, Serper, and Gemini.

### 3. Database & User Isolation (`backend/app/db/`)
- **Single PostgreSQL Connection:** Unified under `DATABASE_URL` in `app/db/session.py`, with ORM models in `app/db/models.py` and domain CRUD in `app/db/repositories/` (`users.py`, `sessions.py`, `documents.py`). `app/db/postgres.py` re-exports these as a unified facade.
- **Table Schema:**
  - `users`: Google openid (`sub`), email, name, profile_url, voice.
  - `chat_sessions`: `session_id` (UUID), `user_id` (Google `sub`), `deleted_at` (soft deletes).
  - `messages`: Individual chat turns tied to `chat_sessions.session_id`.
  - `documents` & `document_chunks`: Ingested document records and chunk metadata.
  - `collections` & `embeddings`: Native pgvector storage tagged with `cmetadata->>'session_id'`.
- **Ownership verification.** Session history and deletion use `verify_session_owner`. Citation lookup enforces ownership in the passage query. Chat and upload writes register new session headers and reject sessions owned by another user or marked deleted.

### 4. Authentication & Security
- **Dual Authentication (`backend/app/auth/dependencies.py`):** Checks `access_token` httpOnly cookie first, with fallback to `Authorization: Bearer <token>` header.
- **Token Lifecycle:** Short-lived access token + long-lived (30d) refresh token via `POST /auth/refresh`.
- **Welcome & Feedback Emails:** Sent via Resend (`app/services/email/client.py`). Welcome email fires on initial signup only (`is_new_user == True`).
- **Profile Picture Uploads:** Managed via Cloudinary in `app/api/auth.py` and `app/services/cloudinary/client.py`.
- **Security Middleware:** Security headers (HSTS, nosniff, frame-options DENY), 10 MB payload limiter, slowapi rate limiting (`app/services/rate_limit.py`).

## Git and pull requests

- Never push directly to `master` or merge a pull request without the user's explicit permission for that specific action. This includes enabling auto-merge.
- When asked to create a PR, push the changes to a separate branch, open the PR against the requested base branch, and leave it open for review. Naming `master` as the target does not authorize a direct push or a merge.
- If the request is ambiguous, ask for clarification and wait for approval before updating `master` or merging.

## Conventions / Rules for Editing

- **Module Responsibilities:** Route handlers in `app/api/`, AI orchestration & RAG/audio logic in `app/ai/`, auth/JWT helpers in `app/auth/`, database session/models/repositories in `app/db/`, external integrations & infra in `app/services/`, pure utilities in `app/utils/`.
- **Imports:** Avoid dead imports; use `logger` from `app.utils.logger`.
- **Non-blocking Execution:** Run synchronous database/IO operations in worker threads via `asyncio.to_thread(...)`.
- **Database Safety:** `create_tables()` uses `Base.metadata.create_all()` and safe `CREATE INDEX IF NOT EXISTS` queries. It preserves live data across server reloads.
- **Validation:** Validate all session IDs as valid UUIDs before database queries (`UUID(session_id)`).
- **Timeouts:** Always specify explicit network timeouts on external HTTP client calls (e.g. `httpx.Timeout(120.0, connect=15.0)`).
