"""
Unit and integration tests for TTS generation (/tts, /tts/voices)
and global user voice preferences (/auth/preferences, /auth/me).
"""

import asyncio
import io
import wave
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from app.auth.dependencies import get_current_user
from app.ai.tts import clean_text_for_tts, pcm_to_wav, synthesize_speech
from app.config import settings
from app.main import app


def _override_user():
    return {
        "sub": "test-user-openid",
        "name": "Test User",
        "email": "test@example.com",
    }


def test_clean_text_for_tts_strips_markdown():
    """Markdown formatting and links should be cleaned for natural speech."""
    raw = "# Hello **World**\nCheck [this link](https://example.com) and `code`.\n```python\nprint(1)\n```"
    cleaned = clean_text_for_tts(raw)
    assert "**" not in cleaned
    assert "`" not in cleaned
    assert "https://example.com" not in cleaned
    assert "Hello World" in cleaned
    assert "this link" in cleaned


def test_pcm_to_wav_writes_valid_wav_header():
    """pcm_to_wav should produce a 16-bit mono WAV at the configured rate."""
    raw_pcm = b"\x00\x00" * 100
    wav_bytes = pcm_to_wav(raw_pcm)
    assert wav_bytes[:4] == b"RIFF"
    assert wav_bytes[8:12] == b"WAVE"

    with wave.open(io.BytesIO(wav_bytes), "rb") as wf:
        assert wf.getnchannels() == 1
        assert wf.getsampwidth() == 2
        assert wf.getframerate() == settings.tts_sample_rate
        assert wf.readframes(100) == raw_pcm


def test_synthesize_speech_sends_exact_openrouter_payload(monkeypatch):
    """Model, voice and WAV rate follow the configured speech model."""
    monkeypatch.setattr(settings, "openrouter_tts_model", "example/speech")
    monkeypatch.setattr(settings, "tts_voices", ("TestVoice",))
    monkeypatch.setattr(settings, "tts_sample_rate", 24000)
    captured = {}

    class _MockResponse:
        status_code = 200
        content = b"\x01\x00" * 50
        text = ""

    class _MockAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def post(self, url, headers=None, json=None):
            captured["url"] = url
            captured["headers"] = headers
            captured["json"] = json
            return _MockResponse()

    monkeypatch.setattr("app.ai.tts.httpx.AsyncClient", _MockAsyncClient)
    with patch("app.ai.tts._get_tts_key_pool") as mock_pool:
        mock_pool.return_value.count = 1
        mock_pool.return_value.get_key.return_value = "test-or-key"

        wav_bytes = asyncio.run(synthesize_speech("Hello! **Sync AI** test."))

    assert captured["url"] == "https://openrouter.ai/api/v1/audio/speech"
    assert captured["headers"]["Authorization"] == "Bearer test-or-key"
    assert captured["json"]["voice"] == "TestVoice"
    assert captured["json"]["response_format"] == "pcm"
    assert captured["json"]["model"] == "example/speech"
    assert "provider" not in captured["json"]
    assert captured["json"]["input"] == "Hello! Sync AI test."
    with wave.open(io.BytesIO(wav_bytes), "rb") as wav:
        assert wav.getframerate() == 24000


def test_list_voices_endpoint():
    """GET /tts/voices should expose the configured voice list and default."""
    with patch("app.main.create_tables", return_value=None):
        client = TestClient(app)
        resp = client.get("/tts/voices")
    assert resp.status_code == 200
    data = resp.json()
    assert data["default_voice"] == settings.default_voice
    ids = [v["id"] for v in data["voices"]]
    assert ids == list(settings.tts_voices)


from contextlib import contextmanager


@contextmanager
def _with_mock_user():
    prev = app.dependency_overrides.get(get_current_user)
    app.dependency_overrides[get_current_user] = _override_user
    try:
        yield
    finally:
        if prev is None:
            app.dependency_overrides.pop(get_current_user, None)
        else:
            app.dependency_overrides[get_current_user] = prev


def test_tts_endpoint_uses_saved_user_voice():
    """POST /tts without explicit voice should use the voice saved in DB for the user."""
    with _with_mock_user():
        with patch("app.main.create_tables", return_value=None):
            with patch("app.api.tts.get_user_voice", return_value="gareth") as mock_get_voice:
                with patch(
                    "app.api.tts.synthesize_speech",
                    new=AsyncMock(return_value=b"RIFFtestwav"),
                ) as mock_synth:
                    client = TestClient(app)
                    resp = client.post("/tts", json={"text": "Hello world"})

        assert resp.status_code == 200
        assert resp.headers["content-type"].startswith("audio/wav")
        assert resp.headers["x-voice-used"] == "gareth"
        assert resp.content == b"RIFFtestwav"
        mock_get_voice.assert_called_once_with("test-user-openid")
        mock_synth.assert_awaited_once_with(text="Hello world", voice="gareth")


def test_tts_endpoint_rejects_invalid_voice_override():
    """POST /tts should reject unsupported voice names with 422."""
    with _with_mock_user():
        with patch("app.main.create_tables", return_value=None):
            client = TestClient(app)
            resp = client.post("/tts", json={"text": "Hello", "voice": "not-a-voice"})
        assert resp.status_code == 422


def test_update_voice_preference_and_get_me(monkeypatch):
    """PATCH /auth/preferences should persist voice and GET /auth/me should return it."""
    monkeypatch.setattr(settings, "openrouter_chat_model", "example/chat")
    monkeypatch.setattr(settings, "tts_voices", ("sabrina", "bram"))
    with _with_mock_user():
        with patch("app.main.create_tables", return_value=None):
            with patch("app.api.auth.update_user_voice", return_value="sabrina") as mock_update:
                with patch("app.api.auth.get_user_profile_picture", return_value=None):
                    with patch("app.api.auth.get_user_voice", return_value="sabrina"):
                        client = TestClient(app)
                        patch_resp = client.patch("/auth/preferences", json={"voice": "Sabrina"})
                        me_resp = client.get("/auth/me")

        assert patch_resp.status_code == 200
        assert patch_resp.json() == {"status": "success", "voice": "sabrina"}
        mock_update.assert_called_once_with("test-user-openid", "sabrina")

        assert me_resp.status_code == 200
        assert me_resp.json()["voice"] == "sabrina"
        assert me_resp.json()["chat_model"] == "example/chat"
        assert me_resp.json()["tts_voices"] == ["sabrina", "bram"]


def test_update_voice_preference_rejects_invalid_voice():
    """PATCH /auth/preferences should reject unknown voices with 422."""
    with _with_mock_user():
        with patch("app.main.create_tables", return_value=None):
            client = TestClient(app)
            resp = client.patch("/auth/preferences", json={"voice": "invalid_voice"})
        assert resp.status_code == 422
