"""
Text-to-Speech API routes — POST /tts and GET /tts/voices.
"""

import asyncio

from fastapi import APIRouter, Depends, HTTPException, Request, Response

from app.auth.dependencies import get_current_user
from app.services.rate_limit import limiter
from app.ai.tts import TTSServiceError, synthesize_speech
from app.config import settings
from app.db.postgres import get_user_voice
from app.models.tts import TTSRequest
from app.utils.logger import logger

router = APIRouter(tags=["TTS"])


@router.get("/tts/voices")
async def list_voices():
    """Return the configured speech model's voices."""
    return {
        "default_voice": settings.default_voice,
        "voices": [{"id": voice, "label": voice.capitalize()} for voice in settings.tts_voices],
    }


@router.post("/tts")
@limiter.limit("20/minute")
async def generate_speech(
    request: Request,
    body: TTSRequest,
    user: dict = Depends(get_current_user),
):
    """Synthesize speech audio (WAV) using the user's saved voice preference."""
    openid = user.get("sub")
    if not openid:
        raise HTTPException(status_code=401, detail="Authentication required")

    selected_voice = body.voice
    if not selected_voice:
        selected_voice = await asyncio.to_thread(get_user_voice, openid)

    logger.info(
        f"POST /tts — user={openid[:8]}..., voice={selected_voice}, chars={len(body.text)}"
    )

    try:
        wav_bytes = await synthesize_speech(text=body.text, voice=selected_voice)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except TTSServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    return Response(
        content=wav_bytes,
        media_type="audio/wav",
        headers={
            "X-Voice-Used": selected_voice,
            "Cache-Control": "no-store",
        },
    )
