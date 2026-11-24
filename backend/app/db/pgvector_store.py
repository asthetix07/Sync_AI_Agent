"""
pgvector implementation of the VectorStore interface.
Uses the Gemini batchEmbedContents REST API for embedding calls
with key rotation across GEMINI_API_KEYS.

Stores vectors directly into the refactored 'collections' and
'embeddings' PostgreSQL tables (no external LangChain tables).
"""

import httpx
import uuid as uuid_module
from typing import List, Optional

from langchain_core.documents import Document
from sqlalchemy import text as sql_text

from app.db.vector_store import VectorStore
from app.db.postgres import SessionLocal, Collection, Embedding
from app.core.key_pool import KeyPool
from app.config import settings
from app.utils.logger import logger

# ── Batch size for the Gemini batchEmbedContents API ──────────────────
_EMBED_BATCH_SIZE = 100

_BATCH_EMBED_URL = (
    "https://generativelanguage.googleapis.com/v1beta"
    "/models/{model}:batchEmbedContents"
)

# Detected at runtime; falls back to settings.embedding_dimension (768)
_DETECTED_DIMENSION: Optional[int] = None


# ── Gemini embedding key pool (rotates across GEMINI_API_KEYS) ────────
_gemini_key_pool = KeyPool.from_csv(settings.get_gemini_keys(), name="gemini_embed")


def _detect_embedding_dimension() -> int:
    """
    Detect the actual output dimension of the configured embedding model
    by making a single batchEmbedContents call.

    Falls back to settings.embedding_dimension if detection fails.
    Result is cached in _DETECTED_DIMENSION.
    """
    global _DETECTED_DIMENSION
    if _DETECTED_DIMENSION is not None:
        return _DETECTED_DIMENSION

    model_name = settings.embedding_model
    url = _BATCH_EMBED_URL.format(model=model_name)
    api_key = _gemini_key_pool.get_key()

    body = {
        "requests": [
            {
                "model": f"models/{model_name}",
                "content": {"parts": [{"text": "dimension probe"}]},
                "taskType": "RETRIEVAL_DOCUMENT",
                "outputDimensionality": settings.embedding_dimension,
            }
        ]
    }

    try:
        resp = httpx.post(url, params={"key": api_key}, json=body, timeout=30.0)
        resp.raise_for_status()
        data = resp.json()
        values = data["embeddings"][0]["values"]
        _DETECTED_DIMENSION = len(values)
        logger.info(
            f"Detected embedding dimension: {_DETECTED_DIMENSION} "
            f"(model={model_name})"
        )
        return _DETECTED_DIMENSION
    except Exception as e:
        logger.warning(
            f"Could not detect embedding dimension ({e}) — "
            f"using config fallback: {settings.embedding_dimension}"
        )
        _DETECTED_DIMENSION = settings.embedding_dimension
        return _DETECTED_DIMENSION


class PgVectorStore(VectorStore):
    """pgvector-backed vector store using native 'collections' and
    'embeddings' tables with key-rotated Gemini embeddings and hybrid search.
    """

    def __init__(self):
        dimension = _detect_embedding_dimension()
        self.dimension = dimension
        self._collection_id: Optional[str] = None
        logger.info(
            f"PgVectorStore initialized (collection='documents', dimension={dimension})"
        )

    def _get_or_create_collection_id(self) -> str:
        """Ensure the 'documents' collection exists in the collections table."""
        if self._collection_id:
            return self._collection_id

        with SessionLocal() as db:
            coll = db.query(Collection).filter(Collection.name == "documents").first()
            if not coll:
                coll = Collection(
                    id=uuid_module.uuid4(),
                    name="documents",
                    embedding_model=settings.embedding_model,
                    embedding_dimension=self.dimension,
                )
                db.add(coll)
                db.commit()
                db.refresh(coll)
            self._collection_id = str(coll.id)
            return self._collection_id

    # ── Batch embedding via REST API with key rotation ────────────────

    def _batch_embed(self, texts: List[str]) -> List[List[float]]:
        """Embed texts via the Gemini batchEmbedContents REST API with key rotation."""
        all_embeddings: List[List[float]] = []
        model_name = settings.embedding_model
        url = _BATCH_EMBED_URL.format(model=model_name)

        for start in range(0, len(texts), _EMBED_BATCH_SIZE):
            batch = texts[start : start + _EMBED_BATCH_SIZE]
            api_key = _gemini_key_pool.get_key()

            body = {
                "requests": [
                    {
                        "model": f"models/{model_name}",
                        "content": {"parts": [{"text": t}]},
                        "taskType": "RETRIEVAL_DOCUMENT",
                        "outputDimensionality": self.dimension,
                    }
                    for t in batch
                ]
            }

            resp = httpx.post(url, params={"key": api_key}, json=body, timeout=120.0)
            resp.raise_for_status()
            data = resp.json()

            for emb in data["embeddings"]:
                all_embeddings.append(emb["values"])

        return all_embeddings

    # ── Document ingestion ────────────────────────────────────────────

    def add_documents(self, documents: List[Document], session_id: str) -> None:
        """Store document chunks and their vectors into the 'embeddings' table."""
        if not documents:
            return

        for doc in documents:
            doc.metadata["session_id"] = session_id
            doc.metadata["content"] = doc.page_content

        texts = [doc.page_content for doc in documents]
        embeddings = self._batch_embed(texts)

        coll_id = uuid_module.UUID(self._get_or_create_collection_id())

        with SessionLocal() as db:
            for emb, doc in zip(embeddings, documents):
                row = Embedding(
                    id=uuid_module.uuid4(),
                    collection_id=coll_id,
                    document_chunk_id=None,
                    embedding=emb,
                    cmetadata=doc.metadata,
                )
                db.add(row)
            db.commit()

        logger.info(f"Stored {len(documents)} chunks in embeddings table for session {session_id[:8]}...")

    # ── Similarity search ─────────────────────────────────────────────

    def similarity_search(self, query: str, session_id: str, k: int = 4) -> List[Document]:
        """Retrieve top-k similar documents filtered to the given session."""
        query_embedding = self._batch_embed([query])[0]
        embedding_str = "[" + ",".join(str(x) for x in query_embedding) + "]"
        coll_id = self._get_or_create_collection_id()

        sql = """
            SELECT cmetadata ->> 'content' AS content, cmetadata
            FROM embeddings
            WHERE collection_id = :coll_id
              AND cmetadata ->> 'session_id' = :session_id
            ORDER BY embedding <=> :embedding::vector
            LIMIT :k
        """
        with SessionLocal() as db:
            rows = db.execute(sql_text(sql), {
                "coll_id": coll_id,
                "session_id": session_id,
                "embedding": embedding_str,
                "k": k,
            }).fetchall()

            results = []
            for row in rows:
                content = row[0] or ""
                metadata = row[1] or {}
                results.append(Document(page_content=content, metadata=metadata))

            logger.info(
                f"Similarity search returned {len(results)} results "
                f"for session {session_id[:8]}..."
            )
            return results

    # ── Hybrid search: vector + BM25 + RRF ────────────────────────────

    def hybrid_search(
        self,
        query: str,
        session_id: str,
        k: int = 4,
        alpha: float = 0.5,
    ) -> List[Document]:
        """Hybrid search combining pgvector cosine similarity + PostgreSQL full-text search."""
        query_embedding = self._batch_embed([query])[0]
        embedding_str = "[" + ",".join(str(x) for x in query_embedding) + "]"
        coll_uuid = self._get_or_create_collection_id()

        RRF_K = 60
        sql = """
            WITH vector_ranked AS (
                SELECT
                    cmetadata ->> 'session_id' AS session_id,
                    (cmetadata ->> 'content') AS content,
                    cmetadata,
                    ROW_NUMBER() OVER (ORDER BY embedding <=> %(embedding)s::vector) AS vec_rank
                FROM embeddings
                WHERE collection_id = %(coll_uuid)s
                  AND cmetadata ->> 'session_id' = %(session_id)s
            ),
            keyword_ranked AS (
                SELECT
                    cmetadata ->> 'session_id' AS session_id,
                    (cmetadata ->> 'content') AS content,
                    cmetadata,
                    ROW_NUMBER() OVER (
                        ORDER BY ts_rank_cd(
                            to_tsvector('english', COALESCE(cmetadata ->> 'content', '')),
                            plainto_tsquery('english', %(query)s)
                        ) DESC
                    ) AS kw_rank
                FROM embeddings
                WHERE collection_id = %(coll_uuid)s
                  AND cmetadata ->> 'session_id' = %(session_id)s
                  AND to_tsvector('english', COALESCE(cmetadata ->> 'content', '')) @@ plainto_tsquery('english', %(query)s)
            ),
            fused AS (
                SELECT
                    COALESCE(v.session_id, kw.session_id) AS session_id,
                    COALESCE(v.content, kw.content) AS content,
                    COALESCE(v.cmetadata, kw.cmetadata) AS cmetadata,
                    %(alpha)s * (1.0 / (%(rrf_k)s + v.vec_rank)) +
                    (1 - %(alpha)s) * (1.0 / (%(rrf_k)s + kw.kw_rank)) AS rrf_score
                FROM vector_ranked v
                FULL OUTER JOIN keyword_ranked kw
                    ON v.session_id = kw.session_id AND v.content = kw.content
            )
            SELECT content, cmetadata
            FROM fused
            ORDER BY rrf_score DESC
            LIMIT %(k)s
        """

        try:
            with SessionLocal() as db:
                rows = db.execute(
                    sql_text(sql),
                    {
                        "embedding": embedding_str,
                        "coll_uuid": coll_uuid,
                        "session_id": session_id,
                        "query": query,
                        "alpha": alpha,
                        "rrf_k": RRF_K,
                        "k": k,
                    },
                ).fetchall()

                results = []
                for row in rows:
                    content = row[0] or ""
                    metadata = row[1] if row[1] else {}
                    metadata["session_id"] = session_id
                    results.append(Document(page_content=content, metadata=metadata))

                logger.info(
                    f"Hybrid search returned {len(results)} results "
                    f"for session {session_id[:8]}... (alpha={alpha})"
                )
                return results

        except Exception as e:
            logger.warning(f"Hybrid search failed ({e}) — falling back to similarity search")
            return self.similarity_search(query, session_id, k)

    def delete_by_session(self, session_id: str) -> None:
        """Delete all documents belonging to a session."""
        with SessionLocal() as db:
            db.execute(
                sql_text("DELETE FROM embeddings WHERE cmetadata ->> 'session_id' = :session_id"),
                {"session_id": session_id},
            )
            db.commit()
        logger.info(f"Deleted all vectors for session {session_id[:8]}...")
