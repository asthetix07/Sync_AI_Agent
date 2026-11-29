"""
Text-to-Speech (TTS) service backed by OpenRouter's /api/v1/audio/speech endpoint
using HeyGen Voice Turbo (heygen/heygen-voice-1-turbo:free).

HeyGen streams raw 44.1 kHz, 16-bit signed little-endian mono PCM audio.
We wrap the raw PCM bytes in a standard RIFF/WAV header so browsers can play
the response natively via HTMLAudioElement without extra client decoding.
"""

import io
import re
import wave
from typing import Final

import httpx

from app.config import settings
from app.core.key_pool import KeyPool
from app.utils.logger import logger

OPENROUTER_TTS_URL: Final[str] = "https://openrouter.ai/api/v1/audio/speech"
DEFAULT_VOICE: Final[str] = "nadine"
MAX_TTS_CHARS: Final[int] = 5000

# Standard public voices supported by heygen/heygen-voice-1-turbo:free
SUPPORTED_VOICES: Final[tuple[str, ...]] = (
    "nadine",
    "tabitha",
    "bram",
    "gareth",
    "noelle",
    "meredith",
    "sabrina",
    "lucian",
    "weston",
    "vincent",
)

VOICE_OPTIONS: Final[list[dict[str, str]]] = [
    {"id": voice, "label": voice.capitalize()} for voice in SUPPORTED_VOICES
]

_tts_key_pool: KeyPool | None = None


def _get_tts_key_pool() -> KeyPool:
    global _tts_key_pool
    if _tts_key_pool is None:
        _tts_key_pool = KeyPool.from_csv(
            settings.get_openrouter_keys(), name="openrouter-tts"
        )
    return _tts_key_pool


class TTSServiceError(Exception):
    """Raised when the upstream TTS provider returns an error or fails."""

    def __init__(self, message: str, status_code: int = 502):
        super().__init__(message)
        self.status_code = status_code


def clean_text_for_tts(text: str) -> str:
    """Strip markdown formatting and clamp text to the TTS input limit."""
    cleaned = text.strip()
    if not cleaned:
        return ""

    # Replace fenced code blocks with a brief spoken placeholder
    cleaned = re.sub(r"```[\s\S]*?```", " code snippet ", cleaned)
    # Inline code
    cleaned = re.sub(r"`([^`]+)`", r"\1", cleaned)
    # Markdown links [label](url) -> label
    cleaned = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", cleaned)
    # Images ![alt](url) -> alt
    cleaned = re.sub(r"!\[([^\]]*)\]\([^)]+\)", r"\1", cleaned)
    # Headings and blockquotes
    cleaned = re.sub(r"(?m)^\s{0,3}#{1,6}\s+", "", cleaned)
    cleaned = re.sub(r"(?m)^\s*>\s?", "", cleaned)
    # Bold / italic / strikethrough markers
    cleaned = re.sub(r"(\*\*|__|\*|_|~~)", "", cleaned)
    # Collapse whitespace
    cleaned = re.sub(r"\s+", " ", cleaned).strip()

    if len(cleaned) > MAX_TTS_CHARS:
        cleaned = cleaned[: MAX_TTS_CHARS - 3].rstrip() + "..."
    return cleaned


def pcm_to_wav(
    pcm_bytes: bytes,
    sample_rate: int = 44100,
    channels: int = 1,
    sample_width: int = 2,
) -> bytes:
    """Wrap raw signed 16-bit little-endian PCM bytes in a WAV container."""
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wav_file:
        wav_file.setnchannels(channels)
        wav_file.setsampwidth(sample_width)
        wav_file.setframerate(sample_rate)
        wav_file.writeframes(pcm_bytes)
    return buf.getvalue()


async def synthesize_speech(text: str, voice: str = DEFAULT_VOICE) -> bytes:
    """Call OpenRouter's speech API and return browser-playable WAV bytes."""
    normalized_voice = (voice or DEFAULT_VOICE).strip().lower()
    if normalized_voice not in SUPPORTED_VOICES:
        raise ValueError(
            f"Unsupported voice '{voice}'. Must be one of: {', '.join(SUPPORTED_VOICES)}"
        )

    cleaned_text = clean_text_for_tts(text)
    if not cleaned_text:
        raise ValueError("Text for speech synthesis cannot be empty.")

    key_pool = _get_tts_key_pool()
    api_key = key_pool.get_key() if key_pool.count > 0 else settings.openrouter_api_key
    if not api_key:
        raise TTSServiceError("OpenRouter API key is not configured on the server.", status_code=500)

    payload = {
        "model": settings.openrouter_tts_model,
        "input": cleaned_text,
        "voice": normalized_voice,
        "response_format": "pcm",
        "provider": {
            "only": ["heygen"],
        },
    }

    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }

    timeout = httpx.Timeout(120.0, connect=15.0)
    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            resp = await client.post(OPENROUTER_TTS_URL, headers=headers, json=payload)
    except httpx.TimeoutException as exc:
        logger.warning(f"OpenRouter TTS request timed out: {exc}")
        raise TTSServiceError("Voice generation timed out. Please try again.", status_code=504) from exc
    except httpx.RequestError as exc:
        logger.error(f"OpenRouter TTS connection error: {exc}")
        raise TTSServiceError("Failed to connect to voice generation provider.", status_code=502) from exc

    if resp.status_code >= 400:
        err_preview = resp.text[:300]
        logger.warning(f"OpenRouter TTS error ({resp.status_code}): {err_preview}")
        raise TTSServiceError(
            f"Voice generation failed (upstream status {resp.status_code}).",
            status_code=502,
        )

    pcm_bytes = resp.content
    if not pcm_bytes:
        raise TTSServiceError("Voice provider returned empty audio.", status_code=502)

    return pcm_to_wav(pcm_bytes)
