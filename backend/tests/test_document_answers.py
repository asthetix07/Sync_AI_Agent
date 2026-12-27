import asyncio
import json
from unittest.mock import MagicMock
from uuid import uuid4

import httpx
import pytest
from langchain_core.documents import Document
from langchain_core.language_models.fake_chat_models import FakeListChatModel

from app.ai import agent, rag, rerank, tools


@pytest.fixture
def cloudflare_post(monkeypatch):
    monkeypatch.setattr(rerank.settings, "cloudflare_account_id", "test-account")
    monkeypatch.setattr(rerank.settings, "cloudflare_api_token", "test-token")
    monkeypatch.setattr(rerank.settings, "cloudflare_rerank_model", "@cf/baai/bge-reranker-base")
    post = MagicMock()
    monkeypatch.setattr(httpx, "post", post)
    return post


def test_rate_limited_reranker_falls_back_and_preserves_passage_id(monkeypatch, cloudflare_post):
    cloudflare_post.return_value = httpx.Response(429, request=httpx.Request("POST", "https://api.cloudflare.com"))
    passages = [Document(page_content=f"Holiday policy section {i}") for i in range(10)]
    match = Document(page_content="Carryover deadline is March 15.", metadata={"passage_id": str(uuid4())})
    store = MagicMock()
    store.hybrid_search.return_value = [*passages, match, match]
    monkeypatch.setattr(rag, "vector_store", store)
    result = rag.get_rag_docs("session", "carryover deadline")
    cloudflare_post.assert_called_once()
    store.hybrid_search.assert_called_once_with(query="carryover deadline", session_id="session", k=12, alpha=0.5)
    assert result[0] is match
    assert result.count(match) == 1
    assert len(result) == 4


def test_cloudflare_rank_order_resolves_to_original_passages(cloudflare_post):
    docs = [Document(page_content=text, metadata={"passage_id": str(uuid4())}) for text in ("First", "Second", "Third")]
    url = "https://api.cloudflare.com/client/v4/accounts/test-account/ai/run/@cf/baai/bge-reranker-base"
    cloudflare_post.return_value = httpx.Response(
        200, request=httpx.Request("POST", url),
        json={"success": True, "result": {"response": [{"id": 2, "score": 0.9}, {"id": 0, "score": 0.2}]}},
    )
    ranked = rerank.rerank_passages("deadline", [docs[0], *docs], 2)
    cloudflare_post.assert_called_once_with(
        url, headers={"Authorization": "Bearer test-token"},
        json={"query": "deadline", "contexts": [{"text": doc.page_content} for doc in docs], "top_k": 2},
        timeout=httpx.Timeout(10.0, connect=3.0),
    )
    assert ranked[0] is docs[2] and ranked[1] is docs[0]


@pytest.mark.parametrize("indices", [[2, 2], [1, 9], [-1, 0], [0], [True, 1]])
def test_invalid_remote_indices_fall_back_to_local_order(cloudflare_post, indices):
    docs = [Document(page_content=text) for text in ("one", "two", "three")]
    cloudflare_post.return_value = httpx.Response(
        200, request=httpx.Request("POST", "https://api.cloudflare.com"),
        json={"success": True, "result": {"response": [{"id": i, "score": 0.5} for i in indices]}},
    )
    assert rerank.rerank_passages("unrelated", docs, 2) == docs[:2]


@pytest.mark.parametrize("setting", ["cloudflare_account_id", "cloudflare_api_token"])
def test_missing_cloudflare_credentials_skip_request(monkeypatch, cloudflare_post, setting):
    monkeypatch.setattr(rerank.settings, setting, "")
    docs = [Document(page_content=text) for text in ("unrelated", "carryover deadline")]
    assert rerank.rerank_passages("carryover deadline", docs, 1) == [docs[1]]
    cloudflare_post.assert_not_called()


def test_cloudflare_unsuccessful_response_uses_local_ranking(cloudflare_post):
    docs = [Document(page_content=text) for text in ("unrelated", "carryover deadline")]
    cloudflare_post.return_value = httpx.Response(
        200, request=httpx.Request("POST", "https://api.cloudflare.com"),
        json={"success": False, "result": {"response": [{"id": 0, "score": 0.9}]}},
    )
    assert rerank.rerank_passages("carryover deadline", docs, 1) == [docs[1]]


@pytest.mark.parametrize("question", [
    "Use only the uploaded PDF. What is the current price?",
    "Compare the terms without searching the web.",
    "PDF-only summary please.",
])
def test_pdf_only_overrides_web_query(monkeypatch, question):
    response = json.dumps({"document_query": "terms and pricing", "web_query": "public price"})
    monkeypatch.setattr(agent, "_get_chat_llm", lambda **kw: FakeListChatModel(responses=[response]))
    assert agent._plan_document_search(question, []).web_query is None


def test_invalid_plan_keeps_the_private_question_out_of_web_search(monkeypatch):
    question = "Verify online whether our private draft is still valid."
    monkeypatch.setattr(agent, "_get_chat_llm", lambda **kw: FakeListChatModel(responses=["not JSON"]))
    plan = agent._plan_document_search(question, [])
    assert plan == agent.DocumentSearchPlan(question, web_unavailable=True)


@pytest.mark.parametrize("streaming", [False, True])
def test_mixed_answer_uses_original_question_and_persists_both_citations(monkeypatch, streaming):
    from langchain_core.runnables import RunnableLambda

    question = "Compare the handbook deadline with the current public guidance."
    plan = json.dumps({"document_query": "handbook deadline", "web_query": "public deadline guidance"})
    monkeypatch.setattr(agent, "_get_chat_llm", lambda **kw: FakeListChatModel(responses=[plan]))
    monkeypatch.setattr(agent, "session_has_documents", lambda _: True)
    pid = str(uuid4())
    pdf = Document(page_content="March 15", metadata={"passage_id": pid})
    retrieve = MagicMock(return_value=[pdf])
    monkeypatch.setattr(agent, "get_rag_docs", retrieve)
    search = MagicMock(return_value=[tools.WebSource("Public guidance", "April 1", "https://example.org/guide")])
    monkeypatch.setattr(agent, "search_web_sources", search)
    memory = MagicMock()
    memory.get_messages.return_value = []
    monkeypatch.setattr(agent, "memory", memory)

    def answer(prompt):
        user = prompt.to_messages()[-1].content
        assert user.endswith(question)
        assert "[S1]\nMarch 15" in user and "[W1] Public guidance\nApril 1" in user
        return "The handbook says March 15 [S1]. Public guidance says April 1 [W1]."

    monkeypatch.setattr(rag, "_get_rag_llm", lambda **kw: RunnableLambda(answer))
    async def collect():
        return "".join([chunk async for chunk in agent.chat_stream("session", question)])

    result = asyncio.run(collect()) if streaming else agent._chat_sync("session", question)
    retrieve.assert_called_once_with("session", "handbook deadline")
    search.assert_called_once_with("public deadline guidance")
    assert f"[S1]: #pdf-source-{pid}" in result
    assert "[W1]: <https://example.org/guide>" in result
    memory.add_ai_message.assert_called_once_with("session", result)


def test_search_failure_preserves_pdf_evidence_and_marks_the_missing_web_result(monkeypatch):
    monkeypatch.setattr(tools.serper_key_pool, "get_key", MagicMock(side_effect=ValueError("no key")))
    sources = tools.search_web_sources("public guidance")
    pid = str(uuid4())
    doc = Document(page_content="March 15", metadata={"passage_id": pid})
    footer = rag.citation_footer([doc], "March 15 [S1].", sources)
    assert "Web results were unavailable" in footer
    assert str(pid) in footer and "[W1]" not in footer


def test_document_web_search_uses_organic_snippets_and_valid_public_links(monkeypatch):
    client = httpx.Client
    def respond(request):
        assert request.url.path == "/search"
        return httpx.Response(200, json={"organic": [
            {"title": "Guide", "snippet": "April 1", "link": "https://example.org/guide"},
            {"title": "Duplicate", "link": "https://example.org/guide"},
            {"title": "Bad link", "link": "javascript:alert(1)"},
        ]})

    monkeypatch.setattr(tools.serper_key_pool, "get_key", lambda: "test")
    monkeypatch.setattr(httpx, "Client", lambda **kw: client(transport=httpx.MockTransport(respond), **kw))
    assert tools.search_web_sources("public guidance") == [
        tools.WebSource("Guide", "April 1", "https://example.org/guide")
    ]
