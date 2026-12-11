import asyncio

from fastapi import APIRouter, HTTPException
from sqlalchemy.exc import SQLAlchemyError

from app.db.repositories.greetings import RETRY_SECONDS, read_batch
from app.utils.logger import logger

router = APIRouter(tags=["Greetings"])


@router.get("/greetings")
async def get_greetings():
    try:
        batch, max_age = await asyncio.to_thread(read_batch)
    except SQLAlchemyError as exc:
        logger.warning("Greeting lookup failed (%s)", type(exc).__name__)
        batch, max_age = None, RETRY_SECONDS
    if batch is None:
        raise HTTPException(503, "Greetings temporarily unavailable", headers={"Retry-After": str(max_age)})
    return {"greetings": batch, "maxAgeSeconds": max_age}
