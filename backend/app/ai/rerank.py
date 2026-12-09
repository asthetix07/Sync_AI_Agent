"""Rank retrieved passages with OpenRouter, with a local fallback."""

import math
import re
from collections import Counter

import httpx
from langchain_core.documents import Document
from pydantic import BaseModel, Field

from app.config import settings
from app.services.key_pool import openrouter_key_pool
from app.utils.logger import logger


_STOP = set("a an and are as at be by did do does for from how in is it of on or that the this to was what which with".split())


def _terms(text: str) -> list[str]:
    return [term for term in re.findall(r"\w+", text.casefold()) if term not in _STOP]


class _RankedPassage(BaseModel):
    index: int = Field(strict=True, ge=0)


class _RerankResponse(BaseModel):
    results: list[_RankedPassage]


def _openrouter_rerank(question: str, docs: list[Document], limit: int) -> list[Document]:
    response = httpx.post(
        "https://openrouter.ai/api/v1/rerank",
        headers={"Authorization": f"Bearer {openrouter_key_pool.get_key()}"},
        json={
            "model": settings.openrouter_rerank_model,
            "query": question,
            "documents": [doc.page_content for doc in docs],
            "top_n": limit,
        },
        timeout=httpx.Timeout(10.0, connect=3.0),
    )
    response.raise_for_status()
    ranked = _RerankResponse.model_validate_json(response.content)
    indices = [row.index for row in ranked.results]
    if len(indices) != limit or len(set(indices)) != limit or max(indices) >= len(docs):
        raise ValueError("Invalid passage indices in OpenRouter rerank response")
    return [docs[i] for i in indices]


def rerank_passages(question: str, candidates: list[Document], k: int) -> list[Document]:
    if k <= 0:
        return []
    docs = []
    seen = set()
    for doc in candidates:
        normalized = " ".join(doc.page_content.casefold().split())
        filename = str(doc.metadata.get("filename") or "")
        key = (filename or doc.metadata.get("source"), normalized)
        if not normalized or key in seen:
            continue
        seen.add(key)
        docs.append(doc)
    if len(docs) < 2:
        return docs
    limit = min(k, len(docs))
    try:
        return _openrouter_rerank(question, docs, limit)
    except (httpx.HTTPError, ValueError) as exc:
        reason = exc.response.status_code if isinstance(exc, httpx.HTTPStatusError) else type(exc).__name__
        logger.warning(f"OpenRouter reranking unavailable ({reason}); using local ranking")
        return _local_rerank(question, docs, limit)


def _local_rerank(question: str, docs: list[Document], k: int) -> list[Document]:
    """Balance retrieval order with rare query terms and adjacent term matches."""
    passages = []
    frequencies = Counter()
    for doc in docs:
        filename = str(doc.metadata.get("filename") or "")
        terms = _terms(filename + " " + doc.page_content)
        vocabulary = set(terms)
        frequencies.update(vocabulary)
        passages.append((doc, vocabulary, set(zip(terms, terms[1:]))))

    query = _terms(question)
    weights = {t: 1 + math.log((1 + len(passages)) / (1 + frequencies[t])) for t in query}
    total_weight = sum(weights.values()) or 1
    pairs = set(zip(query, query[1:]))
    ranked = []
    for rank, (doc, vocabulary, neighbors) in enumerate(passages):
        coverage = sum(w for t, w in weights.items() if t in vocabulary) / total_weight
        adjacency = len(pairs & neighbors) / max(1, len(pairs))
        score = 0.45 / math.sqrt(rank + 1) + 0.40 * coverage + 0.15 * adjacency
        ranked.append((score, doc))
    ranked.sort(key=lambda item: item[0], reverse=True)
    return [doc for _, doc in ranked[:k]]
