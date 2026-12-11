"""
Pydantic schemas for TTS and voice preference endpoints.
"""

from typing import Optional
from pydantic import BaseModel, Field, field_validator

from app.config import settings


class TTSRequest(BaseModel):
    """Request body for POST /tts."""

    text: str = Field(..., min_length=1, max_length=20000, description="Text to synthesize")
    voice: Optional[str] = Field(
        default=None,
        description="Optional voice override; defaults to the user's saved voice preference.",
    )

    @field_validator("text")
    @classmethod
    def validate_text(cls, v: str) -> str:
        if not v or not v.strip():
            raise ValueError("text cannot be empty")
        return v

    @field_validator("voice")
    @classmethod
    def validate_voice(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        if not v.strip():
            return None
        return settings.validate_voice(v)


class VoicePreferenceRequest(BaseModel):
    """Request body for PATCH /auth/preferences."""

    voice: str = Field(..., min_length=1, description="Preferred TTS voice ID")

    @field_validator("voice")
    @classmethod
    def validate_voice(cls, v: str) -> str:
        return settings.validate_voice(v)
