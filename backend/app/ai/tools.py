"""
Tool definitions for the LangChain agent.
- Web search via Serper (Google Search API) — with per-call key rotation
- Word count utility

These tools are designed to be bound to a LangChain chat model via
bind_tools([...]) so the LLM can invoke them through native tool-calling.

Key rotation: each tool reads the current key from the KeyPool at call time.
"""

from dataclasses import dataclass
from urllib.parse import urlsplit
from typing import Optional

import httpx
from langchain_core.tools import tool

from app.services.key_pool import serper_key_pool
from app.utils.logger import logger


# ── Web Search Execution (Serper API with key rotation & custom payload) ──

@dataclass(frozen=True)
class WebSource:
    title: str
    snippet: str
    url: str


def search_web_sources(
    query: str,
    *,
    news_first: bool = False,
    api_key: Optional[str] = None,
) -> list[WebSource]:
    """Fetch snippets and their original URLs; document comparisons use organic search."""
    endpoints = [("news", "news"), ("search", "organic")] if news_first else [("search", "organic")]
    limit = 10 if news_first else 5
    try:
        headers = {"X-API-KEY": api_key or serper_key_pool.get_key()}
        with httpx.Client(timeout=10.0) as client:
            for endpoint, field in endpoints:
                response = client.post(
                    f"https://google.serper.dev/{endpoint}", headers=headers,
                    json={"q": query, "gl": "in", "num": limit, "page": 1, "type": endpoint},
                )
                response.raise_for_status()
                sources = []
                seen = set()
                for item in response.json().get(field, [])[:limit]:
                    url = (item.get("link") or "").strip()
                    snippet = (item.get("snippet") or "").strip()
                    title = (item.get("title") or "").strip()
                    if not (title or snippet) or url in seen:
                        continue
                    try:
                        parsed = urlsplit(url)
                        if parsed.scheme not in {"http", "https"} or not parsed.hostname:
                            continue
                    except ValueError:
                        continue
                    if any(c.isspace() or c in "<>\\\\" for c in url):
                        continue
                    seen.add(url)
                    attribution = ", ".join(filter(None, [item.get("source"), item.get("date")]))
                    if attribution:
                        title += f" ({attribution})"
                    sources.append(WebSource(title[:300], snippet[:1000], url))
                if sources:
                    return sources
    except Exception as exc:
        logger.warning(f"Web search unavailable: {type(exc).__name__}")
    return []


def _execute_web_search(query: str) -> Optional[str]:
    sources = search_web_sources(query, news_first=True)
    if not sources:
        return None
    lines = [f"- **{s.title}**: {s.snippet}\n  Source URL: {s.url}" for s in sources]
    return f"[Web Search Results for: {query}]:\n" + "\n".join(lines)


# ── Web Search Tool (Serper / Google Search) ──────────────────────────

@tool
def google_search(query: str) -> str:
    """Search the internet using Google for current news, facts, or live data.
    Use this when the user asks about recent events, current prices,
    or any information that requires up-to-date web results.

    Args:
        query: The search query string.
    """
    res = _execute_web_search(query)
    if res:
        return res
    return "Search failed or returned no results."


# ── Custom Tools ──────────────────────────────────────────────────────

@tool
def get_word_count(text: str) -> str:
    """Count the number of words in a given text.

    Args:
        text: The text to count words in.
    """
    count = len(text.split())
    return f"The text contains {count} words."


# ── All tools available to the agent ──────────────────────────────────

ALL_TOOLS = [google_search, get_word_count]

# ── Lookup dict for tool execution by name ────────────────────────────

TOOLS_BY_NAME = {t.name: t for t in ALL_TOOLS}

logger.info(f"Registered {len(ALL_TOOLS)} tools: {[t.name for t in ALL_TOOLS]}")


def get_bound_tools():
    """
    Return the list of tools ready to be passed to
    chat_model.bind_tools(...).

    This is the canonical way to expose tools to the LLM for native
    tool-calling, replacing the direct _execute_web_search() calls.
    """
    return list(ALL_TOOLS)

