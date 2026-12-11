"""Run with GREETINGS_TEST_DATABASE_URL to exercise real cross-connection coordination."""

import os
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4

import pytest
from sqlalchemy import create_engine, func, update
from sqlalchemy.orm import sessionmaker
from sqlalchemy.schema import CreateSchema, DropSchema

from app.db import session as db_session
from app.db.models import GreetingBatch
from app.db.repositories import greetings


@pytest.fixture
def isolated_store(monkeypatch):
    url = os.environ.get("GREETINGS_TEST_DATABASE_URL")
    if not url:
        pytest.skip("Set GREETINGS_TEST_DATABASE_URL to run the Postgres lease test")
    schema = "greeting_test_" + uuid4().hex
    engine = create_engine(url, execution_options={"schema_translate_map": {None: schema}})
    try:
        with engine.begin() as conn:
            conn.execute(CreateSchema(schema))
            GreetingBatch.__table__.create(conn)
        with monkeypatch.context() as patch:
            patch.setattr(db_session, "SessionLocal", sessionmaker(bind=engine))
            yield engine
    finally:
        with engine.begin() as conn:
            GreetingBatch.__table__.drop(conn, checkfirst=True)
            conn.execute(DropSchema(schema, if_exists=True))
        engine.dispose()


def test_single_winner_persistence_and_crash_recovery(isolated_store):
    def expire():
        with db_session.SessionLocal.begin() as db:
            db.execute(update(GreetingBatch).values(refresh_after=func.now()))

    barrier = Barrier(5)

    def compete(_):
        barrier.wait(timeout=10)
        return greetings.claim_refresh()

    with ThreadPoolExecutor(max_workers=5) as workers:
        tokens = [token for token in workers.map(compete, range(5)) if token is not None]
    assert len(tokens) == 1
    first = {"morning": ["Greetings from the shared batch"]}
    greetings.finish_refresh(tokens[0], first)
    isolated_store.dispose()  # Reconnect exactly as a freshly started worker would.
    batch, delay = greetings.read_batch()
    assert batch == first
    assert greetings.FRESH_SECONDS - 5 <= delay <= greetings.FRESH_SECONDS
    assert greetings.claim_refresh() is None

    expire()
    abandoned = greetings.claim_refresh()
    assert abandoned is not None
    assert greetings.read_batch()[0] == first
    expire()
    successor = greetings.claim_refresh()
    assert successor is not None and successor != abandoned
    greetings.finish_refresh(abandoned, {"night": ["Late obsolete result"]})
    assert greetings.read_batch()[0] == first
    assert greetings.claim_refresh() is None
    greetings.finish_refresh(successor, None)
    batch, delay = greetings.read_batch()
    assert batch == first
    assert greetings.RETRY_SECONDS - 5 <= delay <= greetings.RETRY_SECONDS
    assert greetings.claim_refresh() is None
    expire()
    retry = greetings.claim_refresh()
    second = {"evening": ["Welcome to the new batch"]}
    greetings.finish_refresh(retry, second)
    assert greetings.read_batch()[0] == second
