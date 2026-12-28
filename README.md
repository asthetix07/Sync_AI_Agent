<div align="center">
  <img width="150" height="150" alt="Sync AI Logo" src="https://github.com/user-attachments/assets/d5e0ba6c-efff-4b88-a18f-5b9a2bc4e405" />
  
  # Sync AI
  **Enterprise-Grade Conversational AI with Hybrid RAG & Contextual Intelligence**

  <p align="center">
    <a href="https://sync-ai.live">Website</a> •
    <a href="#-architecture--key-features">Architecture</a> •
    <a href="#-api-endpoints">API Reference</a> •
    <a href="#-getting-started">Getting Started</a> •
    <a href="#-tech-stack">Tech Stack</a>
  </p>
</div>

---

Sync AI is a full-stack, production-ready conversational AI assistant built for high concurrency, low latency, and factual reliability. It combines persistent conversation memory, automated PDF ingestion via hybrid Retrieval-Augmented Generation (RAG), context-aware web search routing, and dynamic multi-key API load balancing.

Architected with a modern **FastAPI** backend and a responsive **Next.js 16** frontend, Sync AI provides enterprise-grade security, user isolation, and real-time streaming completions.

---

## 🏗️ Architecture & Key Features

### 🧠 Intelligent Agent Pipeline
- **Smart Intent Classifier:** Employs a zero-LLM heuristic pre-filter (~60% of common queries) with an LLM fallback classifier (temperature=0) to intelligently decide when to answer directly versus trigger live web search.
- **Context-Aware Query Rewriting:** Rewrites multi-turn conversational queries into standalone, search-optimized retrieval prompts resolving pronouns and references.
- **Real-Time Web Search:** Grounded with the Serper Google Search API to deliver real-time news, live data, and citations without hallucinating knowledge boundaries.

### 📚 Hybrid RAG Pipeline
- **Multi-Modal Document Parsing:** PDF ingestion pipeline parsing documents into semantic chunks with overlapping context boundaries.
- **pgvector Vector Store:** High-dimension embeddings stored natively in PostgreSQL using the `pgvector` extension.
- **Hybrid Search Fusion:** Combines vector cosine similarity with PostgreSQL full-text search (BM25) fused via Reciprocal Rank Fusion (RRF) for superior recall and precision.
- **Document Chunk Tagging:** All chunks are tagged with `session_id` to guarantee strictly scoped per-session document retrieval.

### ⚡ High Concurrency & Resiliency
- **Dynamic Key Pools (`KeyPool`):** Thread-safe round-robin API key rotation across `OPENROUTER_API_KEYS`, `SERPER_API_KEYS`, and `GEMINI_API_KEYS` to eliminate rate-limit bottlenecks.
- **Checkpointed Memory Cache:** Dual-layer memory system featuring an in-process LRU cache (TTL-based) backed by write-through persistence to PostgreSQL. Active sessions retrieve history with 0 database reads.
- **Strict Role Alternation:** Automatically normalizes conversation history to enforce alternating user/AI message pairs required by modern LLM APIs.

### 🔒 Enterprise Security & User Isolation
- **Dual Authentication:** Supports secure `httpOnly` JWT cookies (`SameSite=Lax`) with silent token refresh, as well as `Authorization: Bearer <token>` header authentication.
- **Session Ownership Isolation:** Every conversation session and document is tied to the authenticated user's ID (`sub`). Cross-user session access is blocked with HTTP 403.
- **Hardened Middleware:** Built-in HSTS, X-Content-Type-Options (`nosniff`), X-Frame-Options (`DENY`), 10 MB payload limits (DoS defense), and distributed rate limiting via `slowapi` (with optional Redis backing).
- **Profile Customization & Notifications:** Cloudinary service for user avatar uploads and Resend integration for transactional welcome emails on first-time signup.

---

## 🛠️ Tech Stack

| Component | Technology | Description |
|---|---|---|
| **Backend Framework** | [FastAPI](https://fastapi.tiangolo.com/) (Python 3.11+) | Asynchronous, high-throughput REST API with automatic OpenAPI documentation. |
| **LLM Inference** | [OpenRouter](https://openrouter.ai/) | High-performance model completions (default: `nvidia/nemotron-3.5-super-vl:free`). |
| **PDF reranking** | [Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai/models/bge-reranker-base/) | Ranks retrieved passages against the current search query using `@cf/baai/bge-reranker-base`. |
| **Embeddings** | [Google Gemini](https://ai.google.dev/) | High-accuracy embedding generation (`gemini-embedding-2`). |
| **Vector DB & History** | [PostgreSQL](https://www.postgresql.org/) + [pgvector](https://github.com/pgvector/pgvector) | Unified relational database for vector storage, chat history, and user profiles. |
| **Agent Orchestration** | [LangChain](https://www.langchain.com/) | Prompt templating, tool binding, and streaming output parsers. |
| **Web Grounding** | [Serper.dev](https://serper.dev/) | Real-time Google News and organic search integration. |
| **Image & Email Services** | [Cloudinary](https://cloudinary.com/) & [Resend](https://resend.com/) | Profile picture storage/transformations and transactional emails. |
| **Frontend Framework** | [Next.js 16](https://nextjs.org/) + [Tailwind CSS 4](https://tailwindcss.com/) | Modern React App Router with TypeScript and Server-Sent Events (SSE). |

---

## 📡 API Endpoints

### Chat & Retrieval
| Method | Endpoint | Description | Rate Limit |
|---|---|---|---|
| `POST` | `/chat` | Send a message; streams SSE text chunks (supports RAG and web search). | `20/min` |
| `POST` | `/feedback` | Email a signed-in user’s selected question, answer, and suggestion. | `5/min` |
| `POST` | `/upload-pdf` | Upload a PDF file to embed and store chunks into pgvector. | `5/min` |

### Session Management
| Method | Endpoint | Description | Rate Limit |
|---|---|---|---|
| `GET` | `/sessions` | List all active conversation sessions and message counts for the current user. | `30/min` |
| `GET` | `/sessions/{session_id}` | Retrieve full message history for a specific conversation session. | `30/min` |
| `DELETE` | `/sessions/{session_id}` | Soft-delete session and cascade-remove all vector embeddings and chunks. | `10/min` |

### Authentication & User Profile
| Method | Endpoint | Description | Rate Limit |
|---|---|---|---|
| `POST` | `/auth/google` | Verify Google ID token, upsert user record, set JWT cookies, and send welcome email. | `10/min` |
| `POST` | `/auth/refresh` | Mint a new access token using the long-lived refresh token cookie. | `60/min` |
| `POST` | `/auth/logout` | Clear authentication cookies to securely sign out. | `10/min` |
| `GET` | `/auth/me` | Retrieve profile metadata for the authenticated user. | `120/min` |
| `POST` | `/auth/profile-picture` | Upload custom user avatar to Cloudinary and update access token. | `10/min` |

### System & Health
| Method | Endpoint | Description | Rate Limit |
|---|---|---|---|
| `GET` | `/health` | Check connectivity of PostgreSQL, pgvector dimension, and API key pools. | None |
| `GET` | `/greetings` | Return the shared anonymous greeting batch and its remaining cache lifetime. | None |

PostgreSQL keeps one row in `greeting_batch`. While the API is running, one worker refreshes it every 24 hours. If generation fails, the previous batch stays available and the worker retries after five minutes. Each browser tracks its own rotation and adds the signed-in user's first name when displaying a greeting.

---

## 🚀 Getting Started

### Prerequisites
- **Python 3.11+**
- **Node.js 22.13+ (22.x) or 24+** & **npm**
- **PostgreSQL 14+** with `pgvector` enabled:
  ```sql
  CREATE EXTENSION IF NOT EXISTS vector;
  ```

---

### 📥 1. Backend Setup

1. **Navigate to backend:**
   ```bash
   cd backend
   ```

2. **Create and activate a virtual environment for your shell.**

   Windows PowerShell:
   ```powershell
   python -m venv .venv
   .\.venv\Scripts\Activate.ps1
   ```

   Linux or macOS:
   ```bash
   python3 -m venv .venv
   source .venv/bin/activate
   ```

3. **Install dependencies:**
   On Linux, install PostgreSQL development headers and a C compiler if your platform builds the pinned PostgreSQL driver from source.
   ```bash
   python -m pip install -r requirements.txt
   ```

4. **Configure environment variables:**
   ```bash
   cp env.example .env
   ```
   Generate a signing secret with `python -c "import secrets; print(secrets.token_urlsafe(48))"`. Set it as `SECRET_KEY` in your local file. Create the database in `DATABASE_URL` and enable the vector extension in that database. Fill in the following settings:
   - `SECRET_KEY`, `ACCESS_TOKEN_EXPIRE_MINUTES`
   - `DATABASE_URL` (e.g., `postgresql://postgres:password@localhost:5432/sync_ai`)
   - `OPENROUTER_API_KEY` (or comma-separated `OPENROUTER_API_KEYS` for rotation)
   - `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` (optional, [Workers AI setup](https://developers.cloudflare.com/workers-ai/get-started/rest-api/)). When configured, Sync AI sends the PDF search query and up to 12 candidate passages to Cloudflare by default. If credentials are missing or the request fails, Sync AI ranks passages locally. Set `CLOUDFLARE_RERANK_MODEL` to override the default.
   - `GROQ_API_KEY` (optional, enables voice transcription)
   - `GEMINI_API_KEY` (or comma-separated `GEMINI_API_KEYS` for embeddings)
   - `SERPER_API_KEY` (for Google search grounding)
   - `GOOGLE_CLIENT_ID`
   - *(Optional)* `REDIS_URL`, `RESEND_API_KEY`, `CLOUDINARY_*`

   The **Model selection** section in [backend/app/config.py](backend/app/config.py) controls chat (including intent, query rewriting and PDF answers), reranking, speech synthesis, transcription and embeddings. Edit the corresponding model ID and restart the backend. An uppercase setting in the environment or `backend/.env` overrides the Python default.

   When switching speech models, set `tts_voices` and `tts_sample_rate` to match the model's voices and mono 16-bit PCM output. The first voice is the default. When switching embedding models, re-embed existing PDFs so stored passages and search queries use the same model.

   For a fresh local PostgreSQL instance with pgvector installed, run the following once using a role with permission to create the database and extension. The database name and role match the template. Use that role’s password in `DATABASE_URL`.
   ```bash
   createdb -h localhost -U postgres sync_ai
   psql -h localhost -U postgres -d sync_ai -v ON_ERROR_STOP=1 -c "CREATE EXTENSION IF NOT EXISTS vector"
   ```

   To enable welcome and feedback emails, configure `RESEND_API_KEY` for the verified sender domain `sync-ai.live`. For local sign-in, add `http://localhost:3000` to the Google OAuth client’s authorized JavaScript origins.

5. **Run the API server:**
   - **Development mode (auto-reload):**
     ```bash
     uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
     ```
   - **Production mode with four Uvicorn workers:**
     ```bash
     uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 4
     ```

6. **Verify the server:**
   - Interactive Docs: [http://localhost:8000/docs](http://localhost:8000/docs) (available when `COOKIE_SECURE=false`)
   - Health Status: [http://localhost:8000/health](http://localhost:8000/health)

7. **Run backend tests:**
   From `backend/` with the virtual environment active, point `DATABASE_URL` at a disposable database with the vector extension enabled. Initialize the same tables used at API startup, then run the suite:
   ```bash
   python -c "from app.db.session import create_tables; create_tables()"
   python -m pytest
   ```

---

### 💻 2. Frontend Setup

1. **Leave the backend running and open a second terminal at the repository root:**
   ```bash
   cd Frontend
   ```

2. **Install dependencies:**
   ```bash
   npm ci
   ```

3. **Configure environment variables:**
   Copy `env.example` to `.env.local` and enter the same Google client ID as the backend:
   ```bash
   cp env.example .env.local
   ```
   ```env
   BACKEND_BASE_URL=http://localhost:8000
   NEXT_PUBLIC_GOOGLE_CLIENT_ID=your-google-client-id.apps.googleusercontent.com
   ```

4. **Start the Next.js development server:**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## 🔒 Production Deployment Checklist

- [ ] **HTTPS Enforced:** Set `COOKIE_SECURE=true` in `.env` to enable secure-only cookies.
- [ ] Leave `COOKIE_DOMAIN` unset for host-only cookies. Set `COOKIE_DOMAIN=sync-ai.live` only if authentication must span subdomains.
- [ ] Set `FRONTEND_ORIGIN=https://sync-ai.live` and `BACKEND_CORS_ORIGINS=["https://sync-ai.live"]` in the backend environment.
- [ ] In Google Auth Platform → Branding, add `sync-ai.live` to authorized domains. Set the homepage to `https://sync-ai.live/`, the privacy policy to `https://sync-ai.live/privacypolicy`, and the terms to `https://sync-ai.live/termsofservice`. Complete any requested verification and publish the changes.
- [ ] In Google Auth Platform → Clients, add `https://sync-ai.live` to the web client’s authorized JavaScript origins. The sign-in button uses a JavaScript callback and needs no redirect URI.
- [ ] **API Key Rotation:** Provide comma-separated keys for `OPENROUTER_API_KEYS` and `GEMINI_API_KEYS` to prevent rate limiting.
- [ ] **Distributed Rate Limiting:** Configure `REDIS_URL` to share rate-limit buckets across multiple Uvicorn worker processes.
- [ ] **Database Connection Pool:** Tune `pool_size` (default: 10) and `max_overflow` (default: 20) in `app/db/session.py` according to database server capacity.

---

## 🔗 Connect
[![Portfolio](https://img.shields.io/badge/Portfolio-000?style=for-the-badge&logo=ko-fi&logoColor=white)](https://akash.doodle-ai.me/)
[![LinkedIn](https://img.shields.io/badge/LinkedIn-0A66C2?style=for-the-badge&logo=linkedin&logoColor=white)](https://www.linkedin.com/in/asthetix07/)
[![Twitter](https://img.shields.io/badge/Twitter-1DA1F2?style=for-the-badge&logo=twitter&logoColor=white)](https://x.com/asthetix__07/)
