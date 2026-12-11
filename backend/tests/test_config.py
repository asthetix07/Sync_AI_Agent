"""
Unit tests for application configuration (app/config.py).
Tests settings validation, key retrieval, and database URL resolution.
"""

import os
from app.config import Settings, get_settings


def test_settings_loads_from_env(monkeypatch):
    """Settings should load required fields from environment."""
    monkeypatch.setenv("SECRET_KEY", "test-secret-key")
    monkeypatch.setenv("ACCESS_TOKEN_EXPIRE_MINUTES", "10080")
    monkeypatch.setenv("DATABASE_URL", "postgresql://postgres:password@localhost:5432/test")
    monkeypatch.setenv("GEMINI_API_KEY", "test-gemini-key")
    monkeypatch.setenv("GROQ_API_KEY", "test-groq-key")
    monkeypatch.setenv("GROQ_STT_MODEL", "alternate-transcriber")

    s = Settings()
    assert s.secret_key == "test-secret-key"
    assert s.access_token_expire_minutes == 10080
    assert s.llm_provider == "openrouter"
    assert s.gemini_api_key == "test-gemini-key"
    assert s.groq_api_key == "test-groq-key"
    assert s.groq_stt_model == "alternate-transcriber"


def test_llm_provider_validation(monkeypatch):
    """LLM_PROVIDER must be 'openrouter' (sole chat provider)."""
    monkeypatch.setenv("SECRET_KEY", "test-secret-key")
    monkeypatch.setenv("ACCESS_TOKEN_EXPIRE_MINUTES", "10080")
    monkeypatch.setenv("DATABASE_URL", "postgresql://localhost/test")
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setenv("OPENROUTER_API_KEY", "test-openrouter-key")
    monkeypatch.setenv("LLM_PROVIDER", "openrouter")

    s = Settings()
    assert s.llm_provider == "openrouter"


def test_llm_provider_invalid(monkeypatch):
    """Invalid LLM_PROVIDER should raise ValueError."""
    monkeypatch.setenv("SECRET_KEY", "test-secret-key")
    monkeypatch.setenv("ACCESS_TOKEN_EXPIRE_MINUTES", "10080")
    monkeypatch.setenv("DATABASE_URL", "postgresql://localhost/test")
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setenv("LLM_PROVIDER", "invalid")

    try:
        Settings()
        assert False, "Should have raised ValueError"
    except ValueError:
        pass


def test_get_gemini_keys_fallback(monkeypatch):
    """get_gemini_keys should fall back to single key when no comma-separated list."""
    monkeypatch.setenv("SECRET_KEY", "test-secret-key")
    monkeypatch.setenv("ACCESS_TOKEN_EXPIRE_MINUTES", "10080")
    monkeypatch.setenv("DATABASE_URL", "postgresql://localhost/test")
    monkeypatch.setenv("GEMINI_API_KEY", "single-key")
    monkeypatch.setenv("GEMINI_API_KEYS", "")

    s = Settings()
    assert s.get_gemini_keys() == "single-key"


def test_get_gemini_keys_rotation(monkeypatch):
    """get_gemini_keys should return comma-separated list when provided."""
    monkeypatch.setenv("SECRET_KEY", "test-secret-key")
    monkeypatch.setenv("ACCESS_TOKEN_EXPIRE_MINUTES", "10080")
    monkeypatch.setenv("DATABASE_URL", "postgresql://localhost/test")
    monkeypatch.setenv("GEMINI_API_KEY", "key1")
    monkeypatch.setenv("GEMINI_API_KEYS", "key1,key2,key3")

    s = Settings()
    assert s.get_gemini_keys() == "key1,key2,key3"


def test_get_openrouter_keys(monkeypatch):
    """get_openrouter_keys should return comma-separated OpenRouter keys."""
    monkeypatch.setenv("SECRET_KEY", "test-secret-key")
    monkeypatch.setenv("ACCESS_TOKEN_EXPIRE_MINUTES", "10080")
    monkeypatch.setenv("DATABASE_URL", "postgresql://localhost/test")
    monkeypatch.setenv("OPENROUTER_API_KEY", "or-key")
    monkeypatch.setenv("OPENROUTER_API_KEYS", "or-key1,or-key2")

    s = Settings()
    assert s.get_openrouter_keys() == "or-key1,or-key2"


def test_get_database_url_priority(monkeypatch):
    """get_database_url should prefer DATABASE_URL over POSTGRE_URL/PG_URL."""
    monkeypatch.setenv("SECRET_KEY", "test-secret-key")
    monkeypatch.setenv("ACCESS_TOKEN_EXPIRE_MINUTES", "10080")
    monkeypatch.setenv("DATABASE_URL", "postgresql://primary/test")
    monkeypatch.setenv("POSTGRE_URL", "postgresql://secondary/test")
    monkeypatch.setenv("PG_URL", "postgresql://tertiary/test")
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")

    s = Settings()
    assert s.get_database_url() == "postgresql://primary/test"


def test_get_database_url_fallback_postgre(monkeypatch):
    """get_database_url should fall back to POSTGRE_URL when DATABASE_URL unset."""
    monkeypatch.setenv("SECRET_KEY", "test-secret-key")
    monkeypatch.setenv("ACCESS_TOKEN_EXPIRE_MINUTES", "10080")
    monkeypatch.setenv("POSTGRE_URL", "postgresql://secondary/test")
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    # Remove DATABASE_URL
    monkeypatch.delenv("DATABASE_URL", raising=False)

    s = Settings(_env_file=None)
    assert s.get_database_url() == "postgresql://secondary/test"


def test_get_database_url_no_url_raises(monkeypatch):
    """get_database_url should raise ValueError when no URL configured."""
    monkeypatch.setenv("SECRET_KEY", "test-secret-key")
    monkeypatch.setenv("ACCESS_TOKEN_EXPIRE_MINUTES", "10080")
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("POSTGRE_URL", raising=False)
    monkeypatch.delenv("PG_URL", raising=False)

    # Construct Settings without reading .env file to isolate the test
    s = Settings(_env_file=None)
    try:
        s.get_database_url()
        assert False, "Should have raised ValueError"
    except ValueError:
        pass


def test_get_settings_cached():
    """get_settings should return a cached singleton."""
    s1 = get_settings()
    s2 = get_settings()
    assert s1 is s2
