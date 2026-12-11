import asyncio
import json
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.ai import greetings
from app.api import greetings as api


def sample():
    return {
        period: [f"Welcome this {period} {word}" for word in ("one", "two", "three", "four", "five", "six")]
        for period in greetings.PERIODS
    }


def test_parse_batch_filters_invalid_and_duplicate_lines():
    expected = sample()
    raw = sample()
    raw["morning"][:0] = ["{name}", "Hi\nthere", "What now?", raw["morning"][0].upper() + "!"]
    parsed = greetings.parse_batch("```json\n" + json.dumps(raw) + "\n```")
    assert [s.lower() for s in parsed["morning"]] == [s.lower() for s in expected["morning"]]
    raw["night"] = ["Hello night"] * 6
    with pytest.raises(ValueError):
        greetings.parse_batch(json.dumps(raw))


@pytest.mark.parametrize("owns_lease,failed", [(False, False), (True, False), (True, True)])
def test_scheduler_only_generates_with_a_lease(monkeypatch, owns_lease, failed):
    token = uuid4() if owns_lease else None
    model = AsyncMock(return_value=sample(), side_effect=TimeoutError if failed else None)
    finish = Mock()
    monkeypatch.setattr(greetings.store, "claim_refresh", lambda: token)
    monkeypatch.setattr(greetings.store, "finish_refresh", finish)
    monkeypatch.setattr(greetings.store, "read_batch", lambda: (sample(), 123))
    monkeypatch.setattr(greetings, "generate_batch", model)
    assert asyncio.run(greetings.refresh_if_due()) == 123
    if owns_lease:
        model.assert_awaited_once()
        finish.assert_called_once_with(token, None if failed else sample())
    else:
        model.assert_not_awaited()
        finish.assert_not_called()


@pytest.mark.parametrize("available", [True, False])
def test_anonymous_endpoint_reads_shared_batch(monkeypatch, available):
    monkeypatch.setattr(api, "read_batch", lambda: (sample() if available else None, 90))
    app = FastAPI()
    app.include_router(api.router)
    with TestClient(app) as client:
        for _ in range(2):
            response = client.get("/greetings")
            if available:
                assert response.status_code == 200
                assert response.json()["greetings"] == sample()
            else:
                assert response.status_code == 503
                assert int(response.headers["Retry-After"]) > 0
