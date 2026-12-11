"""
Pydantic schemas for the /chat endpoint.
"""

from typing import Optional
from uuid import UUID
from pydantic import BaseModel, Field, field_validator


class ChatRequest(BaseModel):
    """Request body for POST /chat"""
    session_id: str = Field(..., description="Unique conversation session identifier (must be a valid UUID)")
    message: str = Field(..., min_length=1, description="User message")
    previous_answer: str | None = Field(default=None, min_length=1)
    provider: Optional[str] = Field(
        default=None,
        description="LLM provider: 'openrouter'. Defaults to server config (LLM_PROVIDER).",
    )
    model: Optional[str] = Field(
        default=None,
        description="Legacy field accepted for compatibility. The server selects the chat model.",
    )

    @field_validator("session_id")
    @classmethod
    def validate_uuid(cls, v: str) -> str:
        """Ensure session_id is a valid UUID (required by langchain-postgres)."""
        if not v:
            raise ValueError("session_id cannot be empty")
        v = v.strip()
        try:
            UUID(v)
        except (ValueError, AttributeError):
            raise ValueError(
                f"session_id must be a valid UUID, got: '{v}'. "
                "Generate one with uuid.uuid4() or crypto.randomUUID()."
            )
        return v

    @field_validator("provider")
    @classmethod
    def validate_provider(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        v = v.strip().lower()
        if not v or v in ("default", "none"):
            return None
        if v not in ("openrouter", "groq"):
            raise ValueError(
                f"Unsupported provider: '{v}'. Supported providers: 'openrouter'"
            )
        # OpenRouter is the sole chat provider; legacy provider "groq"
        # is mapped to openrouter for backward compatibility.
        return "openrouter"

    @field_validator("model")
    @classmethod
    def validate_model(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        v = v.strip()
        if not v or v.lower() in ("default", "none"):
            return None
        return v


class FeedbackRequest(BaseModel):
    query: str = Field(min_length=1)
    response: str = Field(min_length=1)
    suggestion: str = Field(min_length=1, max_length=100)

    @field_validator("query", "response", "suggestion")
    @classmethod
    def require_text(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Text is required")
        return value


class ChatResponse(BaseModel):
    """Response body for POST /chat"""
    session_id: str
    response: str
    provider: Optional[str] = None
    model: Optional[str] = None
