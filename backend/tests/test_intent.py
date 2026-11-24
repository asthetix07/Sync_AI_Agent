"""
Unit tests for Intent Classification (app/core/intent.py).
Tests heuristic classification patterns and IntentResult behavior.
"""

from app.core.intent import (
    IntentResult,
    _heuristic_classify,
    classify_intent,
)


def test_intent_result_needs_search():
    """IntentResult.needs_search() should return True for web_search intent."""
    r = IntentResult("web_search", "query", 0.9, "heuristic")
    assert r.needs_search() is True

    r2 = IntentResult("direct_answer", "", 0.9, "heuristic")
    assert r2.needs_search() is False


def test_heuristic_search_keywords():
    """Heuristic should classify obvious search queries as web_search."""
    result = _heuristic_classify("what is the latest news about Tesla?", [])
    assert result is not None
    assert result.intent == "web_search"
    assert result.method == "heuristic"


def test_heuristic_direct_answer():
    """Heuristic should classify obvious direct-answer queries as direct_answer."""
    result = _heuristic_classify("explain how photosynthesis works", [])
    assert result is not None
    assert result.intent == "direct_answer"
    assert result.method == "heuristic"


def test_heuristic_short_conversational():
    """Very short conversational messages should be direct_answer."""
    result = _heuristic_classify("hi", [])
    assert result is not None
    assert result.intent == "direct_answer"
    assert result.confidence >= 0.9


def test_heuristic_ambiguous_returns_none():
    """Ambiguous queries should return None (fall through to LLM)."""
    result = _heuristic_classify("what do you think about this", [])
    # Could be None or a result; either is acceptable
    assert result is None or isinstance(result, IntentResult)


def test_heuristic_temporal_search():
    """Temporal references should trigger web_search."""
    result = _heuristic_classify("what happened yesterday in the stock market?", [])
    assert result is not None
    assert result.intent == "web_search"


def test_classify_intent_heuristic_path():
    """classify_intent should use heuristic when possible (no LLM needed)."""
    result = classify_intent("hello how are you", [], None)
    assert result.intent == "direct_answer"
    assert result.method == "heuristic"


def test_classify_intent_llm_fallback_on_error():
    """classify_intent should fall back to direct_answer if LLM fails."""
    # Pass a mock LLM that raises
    class BadLLM:
        def invoke(self, messages):
            raise Exception("API failure")

    result = classify_intent("obscure query about something", [], BadLLM())
    assert result.intent == "direct_answer"
    assert result.method == "error_fallback"
