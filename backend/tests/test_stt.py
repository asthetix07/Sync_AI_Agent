import io
import wave
from unittest.mock import AsyncMock, patch

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.ai.stt import MAX_WAV_BYTES
from app.api.stt import router
from app.auth.dependencies import get_current_user
from app.config import settings
from app.services.rate_limit import limiter


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(limiter, "enabled", False)
    app = FastAPI()
    app.include_router(router)
    return TestClient(app)


def recording():
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wav:
        wav.setparams((1, 2, 16000, 0, "NONE", ""))
        wav.writeframes(b"\x10\x00" * 1600)
    return buffer.getvalue()


def post(client, audio):
    return client.post("/transcriptions", content=audio, headers={"Content-Type": "audio/wav"})


def test_requires_login(client):
    assert post(client, recording()).status_code == 401


def test_rejects_bad_recordings_before_provider_call(client):
    client.app.dependency_overrides[get_current_user] = lambda: {"sub": "reader"}
    with patch("httpx.AsyncClient.post", new_callable=AsyncMock) as provider:
        assert post(client, recording()[:-1]).status_code == 400
        assert post(client, bytes(MAX_WAV_BYTES + 1)).status_code == 413
        provider.assert_not_awaited()


def test_transcription_requires_groq_key(client, monkeypatch):
    client.app.dependency_overrides[get_current_user] = lambda: {"sub": "reader"}
    monkeypatch.setattr(settings, "groq_api_key", "")
    with patch("httpx.AsyncClient.post", new_callable=AsyncMock) as provider:
        response = post(client, recording())

    assert response.status_code == 503
    provider.assert_not_awaited()


@pytest.mark.parametrize("status,payload,expected", [
    (200, {"text": "  What time is it?  "}, 200),
    (200, {"text": " "}, 422),
    (200, {}, 502),
    (404, {}, 503),
    (429, {}, 429),
])
def test_transcribe(client, monkeypatch, status, payload, expected):
    client.app.dependency_overrides[get_current_user] = lambda: {"sub": "reader"}
    monkeypatch.setattr(settings, "groq_api_key", "test-key")
    monkeypatch.setattr(settings, "groq_stt_model", "alternate-transcriber")
    audio = recording()
    with patch("httpx.AsyncClient.post", new_callable=AsyncMock) as provider:
        provider.return_value = httpx.Response(status, json=payload)
        response = post(client, audio)
    assert response.status_code == expected
    if expected == 200:
        assert response.json() == {"text": "What time is it?"}
    provider.assert_awaited_once_with(
        "https://api.groq.com/openai/v1/audio/transcriptions",
        headers={"Authorization": "Bearer test-key"},
        data={"model": "alternate-transcriber", "response_format": "json"},
        files={"file": ("recording.wav", audio, "audio/wav")},
    )
