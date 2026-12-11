"""Generate the anonymous greeting batch and refresh it on the shared database schedule."""

import asyncio
import json
import re

from app.ai.openrouter import ChatOpenRouter
from app.db.repositories import greetings as store
from app.utils.logger import logger

PERIODS = ("morning", "afternoon", "evening", "night")
BATCH_SIZE = 6
PROMPT = """Greet one person who has just opened a chat. Write in warm, everyday English.
Return only a JSON object with keys morning, afternoon, evening, and night.
Each value is an array of eight distinct, single-line greetings for that time of day.
Write words you would actually say to someone arriving, with varied openings.
Use two to eight words, at most 60 characters. Avoid slogans, brand mentions,
descriptions of the time of day, productivity advice, and assumptions about the visitor.
Each must work alone and with a person's first name appended after a comma.
Use plain text with no names, placeholders, nicknames, questions, emoji, or markup.
Night is a late-night welcome, not a farewell."""


def parse_batch(content: str) -> dict[str, list[str]]:
    # Some models wrap JSON in a Markdown fence even when prompted for JSON only.
    text = content.strip().removeprefix("```json").removeprefix("```").removesuffix("```")
    raw = json.loads(text.strip())
    if not isinstance(raw, dict):
        raise ValueError("Expected greeting groups")
    batch = {}
    for period in PERIODS:
        lines = raw.get(period)
        if not isinstance(lines, list):
            raise ValueError("Missing greeting group")
        unique = {}
        for line in lines:
            if not isinstance(line, str):
                continue
            line = line.strip().rstrip(".!").strip()
            if len(line) <= 60 and 2 <= len(line.split()) <= 8 and re.fullmatch(
                r"[A-Za-z][A-Za-z ,’'–—\-]*[A-Za-z]", line
            ):
                unique.setdefault(line.casefold(), line)
        if len(unique) < BATCH_SIZE:
            raise ValueError("Incomplete greeting group")
        batch[period] = list(unique.values())[:BATCH_SIZE]
    return batch


async def generate_batch() -> dict[str, list[str]]:
    model = ChatOpenRouter(temperature=0.9, max_tokens=2200, request_timeout=30)
    result = await model.ainvoke(
        PROMPT, response_format={"type": "json_object"}, reasoning={"enabled": False}
    )
    return parse_batch(result.content)


async def refresh_if_due() -> int:
    token = await asyncio.to_thread(store.claim_refresh)
    if token is not None:
        try:
            # Finish within the lease even if the provider stalls.
            batch = await asyncio.wait_for(generate_batch(), timeout=45)
        except Exception as exc:
            logger.warning("Greeting generation failed (%s)", type(exc).__name__)
            batch = None
        await asyncio.to_thread(store.finish_refresh, token, batch)
    _, delay = await asyncio.to_thread(store.read_batch)
    return delay


async def refresh_daily() -> None:
    while True:
        try:
            delay = await refresh_if_due()
        except Exception as exc:
            logger.warning("Greeting cache unavailable (%s)", type(exc).__name__)
            delay = store.RETRY_SECONDS
        await asyncio.sleep(delay)
