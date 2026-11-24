"""
Abstract Vector Store Interface.
All vector store implementations must conform to this contract.

Search methods:
  - similarity_search: pure vector similarity (cosine via pgvector)
  - hybrid_search:    vector similarity + BM25 keyword search, fused with RRF
"""

from abc import ABC, abstractmethod
from typing import List
from langchain_core.documents import Document


class VectorStore(ABC):
    """Abstract base class for vector storage backends."""

    @abstractmethod
    def add_documents(self, documents: List[Document], session_id: str) -> None:
        """Store embedded documents, tagged with the given session_id."""
        pass

    @abstractmethod
    def similarity_search(self, query: str, session_id: str, k: int = 4) -> List[Document]:
        """Find the k most relevant documents for a query within a session (vector only)."""
        pass

    @abstractmethod
    def hybrid_search(
        self,
        query: str,
        session_id: str,
        k: int = 4,
        alpha: float = 0.5,
    ) -> List[Document]:
        """
        Hybrid search: combine vector similarity + BM25 keyword search.

        Args:
            query: The user's search query.
            session_id: Filter results to this session.
            k: Number of results to return.
            alpha: Fusion weight (0 = pure keyword, 1 = pure vector).
                   0.5 = equal blend (Reciprocal Rank Fusion).

        Returns:
            List of Documents ranked by fused relevance score.
        """
        pass

    @abstractmethod
    def delete_by_session(self, session_id: str) -> None:
        """Remove all documents belonging to a given session."""
        pass
