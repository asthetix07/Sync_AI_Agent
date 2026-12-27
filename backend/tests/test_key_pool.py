"""
Unit tests for API Key Rotation Pool (app/core/key_pool.py).
Tests round-robin rotation, thread safety, and CSV parsing.
"""

import threading
from app.services.key_pool import KeyPool


def test_key_pool_rotation():
    """KeyPool should rotate through keys in round-robin order."""
    pool = KeyPool(["key-a", "key-b", "key-c"], name="test")

    keys = [pool.get_key() for _ in range(6)]
    assert keys == ["key-a", "key-b", "key-c", "key-a", "key-b", "key-c"]


def test_key_pool_single_key():
    """KeyPool with a single key should always return that key."""
    pool = KeyPool(["only-key"], name="single")

    for _ in range(10):
        assert pool.get_key() == "only-key"


def test_key_pool_from_csv():
    """KeyPool.from_csv should parse comma-separated keys."""
    pool = KeyPool.from_csv("k1,k2,k3", name="csv")

    assert pool.count == 3
    assert pool.get_key() == "k1"
    assert pool.get_key() == "k2"
    assert pool.get_key() == "k3"


def test_key_pool_from_csv_empty():
    """KeyPool.from_csv with empty string should not raise at construction,
    but get_key() should raise since no keys are configured."""
    pool = KeyPool.from_csv("", name="empty")
    assert pool.count == 0
    try:
        pool.get_key()
        assert False, "Should have raised ValueError"
    except ValueError:
        pass


def test_key_pool_from_csv_whitespace():
    """KeyPool.from_csv should handle whitespace around keys."""
    pool = KeyPool.from_csv("  k1 , k2 , k3  ", name="ws")

    assert pool.count == 3


def test_key_pool_thread_safety():
    """KeyPool.get_key should be thread-safe (no duplicates under concurrent access)."""
    pool = KeyPool([f"key-{i}" for i in range(10)], name="thread-test")
    results = []
    lock = threading.Lock()

    def worker():
        for _ in range(50):
            key = pool.get_key()
            with lock:
                results.append(key)

    threads = [threading.Thread(target=worker) for _ in range(10)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    # Each key should have been used exactly 50 times (10 threads * 50 iterations / 10 keys)
    from collections import Counter
    counts = Counter(results)
    for key, count in counts.items():
        assert count == 50, f"Key {key} was used {count} times, expected 50"


def test_key_pool_count():
    """KeyPool.count should return the number of keys."""
    pool = KeyPool(["a", "b", "c"], name="count-test")
    assert pool.count == 3


def test_chat_openrouter_honors_supplied_key_and_rotates_shared_pool(monkeypatch):
    """ChatOpenRouter uses caller key when given, else draws from openrouter_key_pool."""
    from app.ai import openrouter as openrouter_mod

    shared_pool = KeyPool(["or-1", "or-2"], name="openrouter-test")
    monkeypatch.setattr(openrouter_mod, "openrouter_key_pool", shared_pool)

    explicit = openrouter_mod.ChatOpenRouter(api_key="caller-key")
    assert explicit._headers()["Authorization"] == "Bearer caller-key"
    assert explicit._headers()["Authorization"] == "Bearer caller-key"

    client_a = openrouter_mod.ChatOpenRouter()
    client_b = openrouter_mod.ChatOpenRouter()
    assert client_a._headers()["Authorization"] == "Bearer or-1"
    assert client_b._headers()["Authorization"] == "Bearer or-2"
    assert client_a._headers()["Authorization"] == "Bearer or-1"


def test_serper_search_honors_supplied_key_and_rotates_shared_pool(monkeypatch):
    """search_web_sources uses caller key when given, else draws from serper_key_pool."""
    from unittest.mock import MagicMock
    from app.ai import tools as tools_mod

    shared_pool = KeyPool(["serp-1", "serp-2"], name="serper-test")
    monkeypatch.setattr(tools_mod, "serper_key_pool", shared_pool)

    seen_keys = []

    class FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def post(self, url, headers=None, json=None):
            seen_keys.append(headers["X-API-KEY"])
            resp = MagicMock()
            resp.raise_for_status = MagicMock()
            resp.json.return_value = {"organic": [{"title": "T", "snippet": "S", "link": "https://example.com"}]}
            return resp

    monkeypatch.setattr(tools_mod.httpx, "Client", FakeClient)

    tools_mod.search_web_sources("q1", api_key="caller-serp")
    tools_mod.search_web_sources("q2")
    tools_mod.search_web_sources("q3")

    assert seen_keys == ["caller-serp", "serp-1", "serp-2"]


def test_gemini_embed_honors_supplied_key_and_rotates_shared_pool(monkeypatch):
    """PgVectorStore._batch_embed uses caller key when given, else draws from gemini_key_pool."""
    from unittest.mock import MagicMock
    from app.db import pgvector_store as pg_mod

    shared_pool = KeyPool(["gem-1", "gem-2"], name="gemini-test")
    monkeypatch.setattr(pg_mod, "gemini_key_pool", shared_pool)
    monkeypatch.setattr(pg_mod, "_DETECTED_DIMENSION", 3)

    seen_keys = []

    def fake_post(url, headers=None, json=None, timeout=None):
        assert "key=" not in url
        seen_keys.append(headers["x-goog-api-key"])
        resp = MagicMock()
        resp.raise_for_status = MagicMock()
        resp.json.return_value = {"embeddings": [{"values": [0.1, 0.2, 0.3]}]}
        return resp

    monkeypatch.setattr(pg_mod.httpx, "post", fake_post)

    store = pg_mod.PgVectorStore()
    store._batch_embed(["hello"], api_key="caller-gem")
    store._batch_embed(["world"])
    store._batch_embed(["again"])

    assert seen_keys == ["caller-gem", "gem-1", "gem-2"]
