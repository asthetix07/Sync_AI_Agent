"""
Chat API route — POST /chat
Thin route handler — delegates all business logic to the agent.
Now properly async to support concurrent users.
Registers session ownership for user isolation.
Passes provider/model selection from the request to the agent.
"""

import asyncio

import httpx

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse, JSONResponse, PlainTextResponse
from app.config import settings
from app.services.email import send_feedback_email
from app.models.chat import ChatRequest, FeedbackRequest
from app.ai.agent import chat_stream
from app.ai.memory import get_session_history, memory
from app.auth.dependencies import get_current_user
from app.services.rate_limit import limiter
from app.db.postgres import register_session_owner
from app.utils.logger import logger

router = APIRouter(tags=["Chat"])


@router.post("/feedback")
@limiter.limit("5/minute")
async def submit_feedback(request: Request, body: FeedbackRequest, user: dict = Depends(get_current_user)):
    if not settings.resend_api_key:
        raise HTTPException(503, "Feedback email is unavailable.")
    try:
        await send_feedback_email(user["sub"], user.get("name") or "Sync AI user",
                                  body.query, body.response, body.suggestion)
    except httpx.HTTPError:
        raise HTTPException(502, "Feedback email could not be sent.") from None
    return {"status": "success"}


@router.post("/chat")
@limiter.limit("20/minute")
async def chat_endpoint(
    request: Request,
    body: ChatRequest,
    user: dict = Depends(get_current_user),
):
    """
    Send a message to the chatbot.
    Requires authentication via httpOnly cookie.
    - Registers session ownership on first message (user isolation).
    - If the session has uploaded PDFs, RAG is attempted first (hybrid search).
    - Otherwise, the agent uses smart intent routing (web search vs direct).
    - Streams response chunks to the caller using a StreamingResponse.
    - Provider/model can be overridden per-request (openrouter).
    """
    user_id = user.get("sub", "unknown")
    provider = body.provider or None
    logger.info(
        f"POST /chat — session={body.session_id[:8]}..., "
        f"user={user_id[:8]}..., provider={provider or 'default'}"
    )

    # Register this session as belonging to this user (idempotent)
    try:
        revision = await asyncio.to_thread(register_session_owner, body.session_id, user_id)
        if revision is not None:
            await asyncio.to_thread(memory.observe_revision, body.session_id, revision)
    except PermissionError:
        raise HTTPException(status_code=403, detail="You do not have access to this session")
    except Exception as e:
        logger.error(f"Failed to register session owner: {e}")
        return JSONResponse(
            status_code=500,
            content={"detail": "Failed to initialize chat session."},
        )

    if body.previous_answer is not None:
        history = (await asyncio.to_thread(get_session_history, body.session_id)).messages
        if (len(history) < 2 or history[-2].type != "human" or history[-1].type != "ai"
                or history[-2].content != body.message or history[-1].content != body.previous_answer):
            raise HTTPException(409, "The conversation changed. Reload it before regenerating.")
        try:
            replacement = "".join([chunk async for chunk in chat_stream(
                body.session_id, body.message, provider, prior_history=history[:-2]
            )])
        except (httpx.HTTPError, RuntimeError) as exc:
            raise HTTPException(502, "Could not regenerate this reply.") from exc
        if not replacement.strip():
            raise HTTPException(502, "The model returned an empty response.")
        if await request.is_disconnected():
            raise HTTPException(409, "Regeneration cancelled.")
        if not await asyncio.to_thread(memory.replace_reply, body.session_id, history[-1], replacement):
            raise HTTPException(409, "The conversation changed. Reload it before regenerating.")
        return PlainTextResponse(replacement)

    # Returns a stream of text chunks
    return StreamingResponse(
        chat_stream(
            session_id=body.session_id,
            user_message=body.message,
            provider=provider,
        ),
        media_type="text/event-stream",
    )
