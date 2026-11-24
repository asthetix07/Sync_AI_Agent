"""
PDF Loader — reads PDF bytes into LangChain Documents.
"""

import os
import tempfile
from typing import List
from langchain_community.document_loaders import PyPDFLoader
from langchain_core.documents import Document
from app.utils.logger import logger


def load_pdf(file_bytes: bytes) -> List[Document]:
    """
    Write PDF bytes to a temp file, load with PyPDFLoader, then clean up.
    Returns a list of LangChain Document objects (one per page).
    """
    with tempfile.NamedTemporaryFile(suffix=".pdf", delete=False) as f:
        f.write(file_bytes)
        temp_path = f.name

    try:
        loader = PyPDFLoader(temp_path)
        documents = loader.load()
        logger.info(f"Loaded PDF: {len(documents)} pages")
        return documents
    finally:
        if os.path.exists(temp_path):
            try:
                os.unlink(temp_path)  # always clean up the temp file
            except Exception as e:
                logger.warning(f"Failed to remove temp file {temp_path}: {e}")
