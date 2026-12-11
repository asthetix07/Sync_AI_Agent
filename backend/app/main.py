"""
FastAPI Application Entry Point.
Registers all routers, middleware, and startup/shutdown events.

Refactor v2 additions:
  - X-Request-ID middleware for distributed tracing
  - Enhanced /health with dependency checks (DB, vector store, LLM keys)
  - Request ID logged with every request
"""

import asyncio
import uuid
from time import time

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from contextlib import asynccontextmanager, suppress

from app.api import chat, greetings, upload, session, stt, tts
from app.ai.greetings import refresh_daily
from app.config import settings
from app.db.postgres import create_tables, engine
from app.utils.exceptions import global_exception_handler
from app.utils.logger import logger
from app.api import auth

# ── Rate Limiting ─────────────────────────────────────────
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from app.services.rate_limit import limiter


# ── Lifespan handler ──────────────────────────────────────

@asynccontextmanager
async def lifespan(app: FastAPI):
    """Startup and shutdown logic."""
    # ── STARTUP ───────────────────────────────────────────
    logger.info("Starting Sync AI API...")
    await asyncio.to_thread(create_tables)
    logger.info("Database tables verified/created")
    logger.info("Sync AI API is ready")
    refresh_task = asyncio.create_task(refresh_daily())
    try:
        yield
    finally:
        refresh_task.cancel()
        with suppress(asyncio.CancelledError):
            await refresh_task
    # ── SHUTDOWN ──────────────────────────────────────────
    logger.info("Shutting down Sync AI API...")
    try:
        engine.dispose()
        logger.info("✅ SQLAlchemy database engine disposed")
    except Exception as e:
        logger.warning(f"Error disposing SQLAlchemy engine: {e}")


# ── App instance ──────────────────────────────────────────
app = FastAPI(
    title="Sync AI API",
    description=(
        "Conversational AI chatbot with persistent memory, PDF ingestion, "
        "RAG (hybrid search), web search, and OpenRouter chat completions."
    ),
    version="2.0.0",
    lifespan=lifespan,
    docs_url="/docs" if not settings.cookie_secure else None,
    redoc_url="/redoc" if not settings.cookie_secure else None,
)

# ── Attach limiter to app state ──────────────────────────
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)


# ── Request ID Middleware ─────────────────────────────────
@app.middleware("http")
async def request_id_middleware(request: Request, call_next):
    """Add a unique X-Request-ID to every request and log it."""
    request_id = request.headers.get("x-request-id") or str(uuid.uuid4())
    request.state.request_id = request_id

    start = time()
    response = await call_next(request)
    duration_ms = int((time() - start) * 1000)

    response.headers["x-request-id"] = request_id

    logger.info(
        f"req_id={request_id} {request.method} {request.url.path} "
        f"{response.status_code} {duration_ms}ms"
    )
    return response


# ── Security Headers Middleware ──────────────────────────
class SecurityHeadersMiddleware:
    """ASGI middleware to add security response headers and remove server info."""
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def send_with_headers(message):
            if message["type"] == "http.response.start":
                headers = [
                    (k, v) for k, v in message.get("headers", [])
                    if k.lower() != b"server"
                ]
                extra = [
                    (b"x-content-type-options", b"nosniff"),
                    (b"x-frame-options", b"DENY"),
                    (b"strict-transport-security", b"max-age=31536000; includeSubDomains"),
                    (b"referrer-policy", b"strict-origin-when-cross-origin"),
                    (b"permissions-policy", b"camera=(), microphone=(), geolocation=()"),
                ]
                message["headers"] = headers + extra
            await send(message)

        await self.app(scope, receive, send_with_headers)


app.add_middleware(SecurityHeadersMiddleware)

# ── CORS Middleware ───────────────────────────────────────
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.backend_cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Request-ID"],
)


# ── Request Size Limiter (DoS protection) ────────────────
@app.middleware("http")
async def limit_request_size(request: Request, call_next):
    """Reject requests larger than 10 MB to prevent DoS via oversized payloads."""
    max_size = 10 * 1024 * 1024  # 10 MB
    if request.url.path == "/upload-pdf":
        max_size = upload.MAX_PDF_BYTES + 64 * 1024  # Allow multipart headers at the file limit.
    content_length = request.headers.get("content-length")
    if content_length and int(content_length) > max_size:
        return JSONResponse(
            status_code=413,
            content={"detail": "Request too large"},
        )
    return await call_next(request)


# ── Global exception handler ─────────────────────────────
from fastapi.exceptions import RequestValidationError
from fastapi.exception_handlers import request_validation_exception_handler

@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    """Log validation errors clearly to identify exactly which field failed."""
    logger.warning("Validation error on %s %s", request.method, request.url.path)
    return await request_validation_exception_handler(request, exc)

app.add_exception_handler(Exception, global_exception_handler)

# ── Register routers ─────────────────────────────────────
app.include_router(chat.router)
app.include_router(greetings.router)
app.include_router(upload.router)
app.include_router(session.router)
app.include_router(tts.router)
app.include_router(stt.router)
app.include_router(auth.router)


# ── Health check with dependency status ──────────────────
@app.get("/health", tags=["Health"])
async def health_check():
    """Health check endpoint with dependency status."""
    dependencies = {}

    # Check database connectivity
    try:
        from app.db.postgres import SessionLocal
        from sqlalchemy import text
        db = SessionLocal()
        db.execute(text("SELECT 1"))
        db.close()
        dependencies["database"] = "healthy"
    except Exception as e:
        dependencies["database"] = f"unhealthy: {str(e)[:100]}"

    # Check vector store (pgvector) connectivity
    try:
        from app.db.vector_store_factory import vector_store
        # Just verify the store was initialized
        dependencies["vector_store"] = f"healthy (dimension={vector_store.dimension})"
    except Exception as e:
        dependencies["vector_store"] = f"unhealthy: {str(e)[:100]}"

    # Check LLM key availability
    dependencies["llm_provider"] = settings.llm_provider
    dependencies["gemini_keys_configured"] = bool(settings.get_gemini_keys())
    dependencies["openrouter_keys_configured"] = bool(settings.get_openrouter_keys())
    dependencies["serper_keys_configured"] = bool(settings.get_serper_keys())

    all_healthy = all(
        v == "healthy" or v.startswith("healthy")
        for k, v in dependencies.items()
        if k in ("database", "vector_store")
    )

    return {
        "status": "healthy" if all_healthy else "degraded",
        "service": "sync-ai-api",
        "version": "2.0.0",
        "dependencies": dependencies,
    }
