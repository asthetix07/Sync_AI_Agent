"""
Upload API route — POST /upload-pdf
Handles PDF file upload and triggers the ingestion pipeline.
Registers session ownership for user isolation.
"""

import asyncio
from pathlib import PureWindowsPath
from uuid import UUID

from fastapi import APIRouter, UploadFile, File, Form, HTTPException, Depends, Request
from app.models.upload import UploadResponse
from app.ingestion.loader import load_pdf
from app.ingestion.chunker import chunk_documents
from app.ingestion.embedder import embed_and_store
from app.auth.dependencies import get_current_user
from app.services.rate_limit import limiter
from app.db.postgres import register_session_owner
from app.utils.logger import logger

MAX_PDF_BYTES = 10 * 1024 * 1024

router = APIRouter(tags=["Upload"])


@router.post("/upload-pdf", response_model=UploadResponse)
@limiter.limit("5/minute")
async def upload_pdf(
    request: Request,
    session_id: str = Form(..., description="Chat session this PDF belongs to"),
    file: UploadFile = File(..., description="PDF file to process"),
    user: dict = Depends(get_current_user),
):
    """
    Upload a PDF, split it into chunks, embed, and store in the vector DB.
    Requires authentication via httpOnly cookie.
    The chunks are tagged with the session_id for per-session retrieval.
    """
    # Validate file type
    filename = PureWindowsPath(file.filename or "").name
    if not filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDF files are accepted.")

    user_id = user.get("sub", "unknown")
    logger.info(f"POST /upload-pdf — session={session_id[:8]}..., file={file.filename}, user={user_id[:8]}...")

    if file.size is not None and file.size > MAX_PDF_BYTES:
        raise HTTPException(413, "Choose a PDF of 10 MB or less.")

    # Register session ownership (idempotent)
    try:
        UUID(session_id)
    except ValueError:
        raise HTTPException(status_code=422, detail="Invalid session ID")
    try:
        await asyncio.to_thread(register_session_owner, session_id, user_id)
    except PermissionError:
        raise HTTPException(status_code=403, detail="You do not have access to this session")

    file_bytes = await file.read(MAX_PDF_BYTES + 1)
    if len(file_bytes) > MAX_PDF_BYTES:
        raise HTTPException(413, "Choose a PDF of 10 MB or less.")

    if len(file_bytes) == 0:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")

    # Pipeline: load → chunk → embed → store
    documents = await asyncio.to_thread(load_pdf, file_bytes)
    for page in documents:
        page.metadata["filename"] = filename
        page.metadata["source"] = filename
    chunks = await asyncio.to_thread(chunk_documents, documents)
    count = await asyncio.to_thread(embed_and_store, chunks, session_id)

    # Record document in documents table
    from app.db.postgres import record_document
    await asyncio.to_thread(record_document, session_id=session_id, filename=filename, chunk_count=count)

    logger.info(f"PDF processed: {file.filename} → {count} chunks stored")

    return UploadResponse(
        session_id=session_id,
        filename=filename,
        chunks_stored=count,
    )
