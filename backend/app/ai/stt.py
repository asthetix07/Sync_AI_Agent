"""Transcribe the composer's mono PCM recording with Fish Audio on OpenRouter."""

import base64
import io
import wave

import httpx
from fastapi import HTTPException

from app.services.key_pool import openrouter_key_pool

MAX_FRAMES = 16000 * 120
MAX_WAV_BYTES = 44 + MAX_FRAMES * 2


async def transcribe_recording(audio: bytes) -> str:
    try:
        with wave.open(io.BytesIO(audio)) as wav:
            frames = wav.getnframes()
            if (wav.getnchannels(), wav.getsampwidth(), wav.getframerate()) != (1, 2, 16000):
                raise ValueError
            if not 0 < frames <= MAX_FRAMES or len(wav.readframes(frames)) != frames * 2:
                raise ValueError
    except (EOFError, ValueError, wave.Error) as exc:
        raise HTTPException(400, "Invalid recording. Please record again.") from exc

    if not openrouter_key_pool.count:
        raise HTTPException(503, "Voice transcription is unavailable.")
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(90, connect=10)) as client:
            response = await client.post(
                "https://openrouter.ai/api/v1/audio/transcriptions",
                headers={"Authorization": f"Bearer {openrouter_key_pool.get_key()}"},
                json={
                    "model": "fish-audio/transcribe-2-pro:free",
                    "input_audio": {"format": "wav", "data": base64.b64encode(audio).decode("ascii")},
                },
            )
    except httpx.TimeoutException as exc:
        raise HTTPException(504, "Transcription timed out.") from exc
    except httpx.RequestError as exc:
        raise HTTPException(502, "Could not reach the transcription provider.") from exc
    if response.status_code == 429:
        raise HTTPException(429, "Transcription is busy. Try again shortly.")
    if response.status_code in (401, 402, 403, 404, 503):
        raise HTTPException(503, "The transcription model is unavailable.")
    if response.is_error:
        raise HTTPException(502, "The provider could not transcribe this recording.")
    try:
        payload = response.json()
    except ValueError:
        payload = None
    if not isinstance(payload, dict) or not isinstance(payload.get("text"), str):
        raise HTTPException(502, "Invalid transcription response.")
    text = payload["text"].strip()
    if not text:
        raise HTTPException(422, "No speech was recognized. Try recording again.")
    return text
