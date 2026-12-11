"""Short Postgres transactions for the shared greeting batch and its refresh lease."""

from datetime import timedelta
from math import ceil
from uuid import UUID, uuid4

from sqlalchemy import extract, func, select, update
from sqlalchemy.dialects.postgresql import insert

from app.db import session as db_session
from app.db.models import GreetingBatch

FRESH_SECONDS = 24 * 60 * 60
RETRY_SECONDS = 5 * 60
LEASE_SECONDS = 90


def read_batch() -> tuple[dict[str, list[str]] | None, int]:
    with db_session.SessionLocal() as db:
        row = db.execute(
            select(GreetingBatch.greetings, extract("epoch", GreetingBatch.refresh_after - func.now()))
            .where(GreetingBatch.id == 1)
        ).one_or_none()
    if row is None:
        return None, 1
    return row[0], max(1, min(FRESH_SECONDS, ceil(row[1])))


def claim_refresh() -> UUID | None:
    """Create the singleton or replace an expired lease, using the database clock."""
    token = uuid4()
    lease = {"refresh_token": token, "refresh_after": func.now() + timedelta(seconds=LEASE_SECONDS)}
    stmt = insert(GreetingBatch).values(id=1, **lease)
    stmt = stmt.on_conflict_do_update(
        index_elements=[GreetingBatch.id], set_=lease,
        where=GreetingBatch.refresh_after <= func.now(),
    ).returning(GreetingBatch.refresh_token)
    with db_session.SessionLocal.begin() as db:
        return db.execute(stmt).scalar_one_or_none()


def finish_refresh(token: UUID, batch: dict[str, list[str]] | None) -> None:
    """A failed refresh retains the previous batch. A superseded worker cannot publish."""
    delay = RETRY_SECONDS if batch is None else FRESH_SECONDS
    stmt = update(GreetingBatch).where(GreetingBatch.id == 1, GreetingBatch.refresh_token == token)
    if batch is not None:
        stmt = stmt.values(greetings=batch)
    with db_session.SessionLocal.begin() as db:
        db.execute(stmt.values(refresh_token=None, refresh_after=func.now() + timedelta(seconds=delay)))
