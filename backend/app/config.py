"""
Application settings — loaded from .env at startup.
Uses pydantic-settings for validation and type coercion.

Multi-user support:
  - API keys can be comma-separated for rotation across concurrent users.
  - e.g., GEMINI_API_KEYS="key1,key2,key3"
  - If only one key is provided, rotation is a no-op (backward compatible).

Configuration unification (refactor):
  - DATABASE_URL replaces POSTGRE_URL + PG_URL (single PostgreSQL instance).
  - LLM_PROVIDER selects "openrouter" (default: openrouter).
  - EMBEDDING_DIMENSION derived from the embedding model (no more hardcoded 768).
"""

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from functools import lru_cache
from pathlib import Path
from typing import List


BACKEND_ENV_FILE = Path(__file__).resolve().parents[1] / ".env"


class Settings(BaseSettings):
    # ── Security / JWT ────────────────────────────────────
    secret_key: str = Field(min_length=1)  # REQUIRED — used for JWT signing, must be in .env
    algorithm: str = "HS256"
    access_token_expire_minutes: int  # Set in .env — e.g. 10080 for 7 days

    # ── CORS ──────────────────────────────────────────────
    backend_cors_origins: List[str] = [
        "http://localhost:3000",
    ]

    # ── LLM Provider Selection ────────────────────────────
    # "openrouter" (default) serves all chat/RAG completions via OpenRouter.
    # Gemini is used ONLY for embeddings (via pgvector_store batchEmbedContents).
    llm_provider: str = "openrouter"

    # ── Model selection (optional uppercase environment overrides) ──
    # Chat, intent classification, query rewriting and RAG share the chat model.
    openrouter_chat_model: str = "nvidia/nemotron-3.5-super-vl:free"
    cloudflare_rerank_model: str = "@cf/baai/bge-reranker-base"
    openrouter_tts_model: str = "heygen/heygen-voice-1-turbo:free"
    groq_stt_model: str = "whisper-large-v3-turbo"
    embedding_model: str = "gemini-embedding-2"

    # Speech model's mono 16-bit PCM output rate and voice IDs (default first).
    tts_sample_rate: int = Field(default=44100, gt=0)
    tts_voices: tuple[str, ...] = Field(default=(
        "nadine", "tabitha", "bram", "gareth", "noelle",
        "meredith", "sabrina", "lucian", "weston", "vincent",
    ), min_length=1)

    @property
    def default_voice(self) -> str:
        return self.tts_voices[0]

    def resolve_voice(self, saved: str | None) -> str:
        if saved and saved in self.tts_voices:
            return saved
        return self.default_voice

    def validate_voice(self, value: str) -> str:
        for voice in self.tts_voices:
            if voice.casefold() == value.strip().casefold():
                return voice
        raise ValueError(f"Unsupported voice '{value}'. Allowed voices: {', '.join(self.tts_voices)}")

    # ── OpenRouter (sole chat/RAG provider) — supports multiple keys ──
    openrouter_api_key: str = ""  # primary key (backward compat)
    openrouter_api_keys: str = ""  # comma-separated for rotation

    # Cloudflare Workers AI (optional PDF passage reranking)
    cloudflare_account_id: str = ""
    cloudflare_api_token: str = Field(default="", repr=False)

    # ── Groq (voice transcription) ─────────────────────────
    groq_api_key: str = ""

    # ── Gemini (embeddings only) — supports multiple keys ──
    # Kept strictly for pgvector embedding generation; not used for chat.
    gemini_api_key: str  # primary key (backward compat)
    gemini_api_keys: str = ""  # comma-separated for rotation

    # ── Web Search (Serper) — supports multiple keys ─────
    serper_api_key: str = ""  # primary key (backward compat)
    serper_api_keys: str = ""  # comma-separated for rotation

    # ── PostgreSQL — unified connection string ────────────
    # Single PostgreSQL instance serves both vector data (pgvector)
    # and chat history. Replaces POSTGRE_URL + PG_URL.
    database_url: str = ""  # connection string for the unified PostgreSQL DB

    # Backward-compatible aliases (deprecated — use DATABASE_URL)
    postgre_url: str = ""
    pg_url: str = ""

    # ── Google OAuth ──────────────────────────────────────
    google_client_id: str = ""
    frontend_origin: str = "http://localhost:3000"

    # ── Vector DB backend ─────────────────────────────────
    vector_store_backend: str = "pgvector"

    # ── Embedding configuration ───────────────────────────
    # Dimension is derived from the model at runtime; this is a fallback
    # only used if the model's actual output dimension cannot be detected.
    embedding_dimension: int = 768

    # ── History window (number of recent message pairs) ───
    history_window: int = 3

    # ── Sync AI identity system prompt ────────────────────
    sync_ai_system_prompt: str = ""

    @field_validator("sync_ai_system_prompt", mode="before")
    @classmethod
    def _decode_newlines(cls, v: str) -> str:
        """python-dotenv reads .env values as raw strings, so literal
        \\n sequences need to be converted to real newlines."""
        if isinstance(v, str):
            return v.replace("\\n", "\n")
        return v

    @field_validator("backend_cors_origins", mode="before")
    @classmethod
    def _parse_cors_origins(cls, v):
        """Accept a JSON array string or a Python list."""
        if isinstance(v, str):
            import json
            try:
                return json.loads(v)
            except json.JSONDecodeError:
                # Fallback: comma-separated string
                return [origin.strip() for origin in v.split(",")]
        return v

    @field_validator("llm_provider")
    @classmethod
    def _validate_llm_provider(cls, v: str) -> str:
        """Ensure LLM provider is a supported value."""
        allowed = {"openrouter"}
        if v.lower() not in allowed:
            raise ValueError(f"LLM_PROVIDER must be one of {allowed}, got '{v}'")
        return v.lower()

    # ── Memory cache (in-process LRU) ────────────────────
    memory_cache_ttl: int = 300          # seconds before a cached session expires
    memory_cache_max_sessions: int = 100 # max sessions held in-memory

    # ── Cookie & Proxy settings ──────────────────────────
    cookie_secure: bool = False     # Set True in production (HTTPS only)
    cookie_domain: str = ""         # Set to your domain in production
    trust_proxy_headers: bool = False  # Only trust X-Forwarded-For behind a trusted proxy

    # ── Redis (Rate limiting / Caching) ──────────────────
    redis_url: str = ""             # Redis connection URI (e.g., redis://localhost:6379)

    # ── Resend (transactional emails) ────────────────────
    resend_api_key: str = ""        # Resend API key for sending emails

    # ── Cloudinary (Profile Picture Uploads) ─────────────
    cloudinary_cloud_name: str = ""
    cloudinary_api_key: str = ""
    cloudinary_api_secret: str = ""
    cloudinary_url: str = ""

    # ── Helper: get effective key list for rotation ──────

    def get_gemini_keys(self) -> str:
        """Return comma-separated keys, falling back to single key.

        Gemini keys are used for embeddings only (pgvector_store).
        """
        return self.gemini_api_keys if self.gemini_api_keys else self.gemini_api_key

    def get_openrouter_keys(self) -> str:
        """Return comma-separated OpenRouter keys, falling back to single key."""
        return self.openrouter_api_keys if self.openrouter_api_keys else self.openrouter_api_key

    def get_serper_keys(self) -> str:
        """Return comma-separated keys, falling back to single key."""
        return self.serper_api_keys if self.serper_api_keys else self.serper_api_key

    def get_database_url(self) -> str:
        """Return the unified DATABASE_URL, falling back to POSTGRE_URL/PG_URL."""
        for url in (self.database_url, self.postgre_url, self.pg_url):
            if url and url.strip():
                return url.strip()
        raise ValueError(
            "No database URL configured. Set DATABASE_URL (or POSTGRE_URL/PG_URL) in .env"
        )

    model_config = SettingsConfigDict(
        env_file=str(BACKEND_ENV_FILE),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )


@lru_cache()
def get_settings() -> Settings:
    """Cached settings singleton — parsed once, reused everywhere."""
    return Settings()


settings = get_settings()
