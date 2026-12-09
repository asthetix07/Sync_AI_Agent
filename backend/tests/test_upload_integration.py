"""
Integration tests for the /upload-pdf endpoint.
Tests PDF upload and ingestion pipeline with mocked dependencies.
"""

import uuid
from unittest.mock import patch, MagicMock
from fastapi.testclient import TestClient
from app.main import app
from app.auth.dependencies import get_current_user

app.dependency_overrides[get_current_user] = lambda: {
    "sub": "test-user-openid",
    "name": "Test User",
    "email": "test@example.com",
}

client = TestClient(app)

TEST_SESSION = str(uuid.uuid4())


@patch("app.api.upload.register_session_owner")
@patch("app.api.upload.load_pdf")
@patch("app.api.upload.chunk_documents")
@patch("app.api.upload.embed_and_store")
def test_upload_pdf_success(
    mock_embed,
    mock_chunk,
    mock_load,
    mock_register,
):
    """Verify POST /upload-pdf processes a PDF successfully."""
    mock_register.return_value = None
    mock_load.return_value = [MagicMock()]
    mock_chunk.return_value = [MagicMock(), MagicMock()]
    mock_embed.return_value = 2

    # Create a fake PDF file
    files = {"file": ("test.pdf", b"%PDF-1.4 fake content", "application/pdf")}
    data = {"session_id": TEST_SESSION}

    with patch("app.db.postgres.record_document") as record:
        response = client.post("/upload-pdf", data=data, files=files)
    record.assert_called_once_with(session_id=TEST_SESSION, filename="test.pdf", chunk_count=2)
    assert response.status_code == 200
    result = response.json()
    assert result["session_id"] == TEST_SESSION
    assert result["filename"] == "test.pdf"
    assert result["chunks_stored"] == 2


def test_upload_pdf_rejects_non_pdf():
    """Verify POST /upload-pdf rejects non-PDF files."""
    files = {"file": ("test.txt", b"not a pdf", "text/plain")}
    data = {"session_id": TEST_SESSION}

    response = client.post("/upload-pdf", data=data, files=files)
    assert response.status_code == 400


@patch("app.api.upload.register_session_owner")
@patch("app.api.upload.load_pdf")
@patch("app.api.upload.chunk_documents")
@patch("app.api.upload.embed_and_store")
def test_upload_pdf_empty_file(
    mock_embed, mock_chunk, mock_load, mock_register,
):
    """Verify POST /upload-pdf rejects empty files."""
    mock_register.return_value = None
    mock_load.return_value = []

    files = {"file": ("test.pdf", b"", "application/pdf")}
    data = {"session_id": TEST_SESSION}

    response = client.post("/upload-pdf", data=data, files=files)
    assert response.status_code == 400


def test_pdf_size_boundary_includes_multipart_overhead(monkeypatch):
    from app.api import upload

    monkeypatch.setattr(upload.limiter, "enabled", False)
    with (patch.object(upload, "register_session_owner") as owner,
          patch.object(upload, "load_pdf", return_value=[]),
          patch.object(upload, "chunk_documents", return_value=[]),
          patch.object(upload, "embed_and_store", return_value=0),
          patch("app.db.postgres.record_document")):
        for size, status in ((upload.MAX_PDF_BYTES, 200), (upload.MAX_PDF_BYTES + 1, 413)):
            files = {"file": ("boundary.pdf", b"x" * size, "application/pdf")}
            assert client.post("/upload-pdf", data={"session_id": TEST_SESSION}, files=files).status_code == status
        owner.assert_called_once()
