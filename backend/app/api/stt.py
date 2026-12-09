from fastapi import APIRouter, Depends, HTTPException, Request

from app.auth.dependencies import get_current_user
from app.services.rate_limit import limiter
from app.ai.stt import MAX_WAV_BYTES, transcribe_recording

router = APIRouter(tags=["Speech to text"])


@router.post("/transcriptions")
@limiter.limit("20/minute")
async def transcribe(request: Request, user: dict = Depends(get_current_user)):
    if request.headers.get("content-type") != "audio/wav":
        raise HTTPException(415, "A WAV recording is required.")
    audio = bytearray()
    async for chunk in request.stream():
        if len(audio) + len(chunk) > MAX_WAV_BYTES:
            raise HTTPException(413, "Recording exceeds the two-minute limit.")
        audio.extend(chunk)
    return {"text": await transcribe_recording(bytes(audio))}
