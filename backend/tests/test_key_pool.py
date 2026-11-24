"""
Unit tests for API Key Rotation Pool (app/core/key_pool.py).
Tests round-robin rotation, thread safety, and CSV parsing.
"""

import threading
from app.core.key_pool import KeyPool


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
