"""
Tool definitions for the LangChain agent.
- Web search via Serper (Google Search API) — with per-call key rotation
- Word count utility

These tools are designed to be bound to a LangChain chat model via
bind_tools([...]) so the LLM can invoke them through native tool-calling.

Key rotation: each tool reads the current key from the KeyPool at call time.
"""

import os
from typing import Optional

import httpx
from langchain_core.tools import tool

from app.core.key_pool import serper_key_pool
from app.utils.logger import logger


# ── Web Search Execution (Serper API with key rotation & custom payload) ──

def _execute_web_search(query: str) -> Optional[str]:
    """
    Execute a web search using Serper API with key rotation and custom payload.

    Payload includes:
      - q: query string
      - gl: "in"
      - type: "news"
      - num: 10
      - page: 1
      - allowSuggested: True
      - engine: "google"

    Args:
        query: The search query.

    Returns:
        Formatted search results string, or None if failed.
    """
    try:
        api_key = serper_key_pool.get_key()
    except Exception as e:
        logger.warning(f"Serper API key unavailable for web search: {e}")
        return None

    headers = {
        "X-API-KEY": api_key,
        "Content-Type": "application/json",
    }
    payload = {
        "q": query,
        "gl": "in",
        "type": "news",
        "num": 10,
        "page": 1,
        "allowSuggested": True,
        "engine": "google",
    }

    try:
        with httpx.Client(timeout=10.0) as client:
            # Query Serper news endpoint with the specified payload
            response = client.post(
                "https://google.serper.dev/news",
                headers=headers,
                json=payload,
            )
            response.raise_for_status()
            data = response.json()

            news_items = data.get("news", [])
            lines = []

            if news_items:
                for item in news_items:
                    title = item.get("title", "").strip()
                    source = item.get("source", "").strip()
                    date = item.get("date", "").strip()
                    snippet = item.get("snippet", "").strip()
                    link = item.get("link", "").strip()

                    src_date = f"{source}, {date}" if source and date else (source or date)
                    entry = f"- **{title}** ({src_date})" if src_date else f"- **{title}**"
                    if snippet:
                        entry += f": {snippet}"
                    if link:
                        entry += f"\n  Source URL: {link}"
                    lines.append(entry)

            # If no news items returned, fallback to standard organic search
            if not lines:
                search_payload = dict(payload)
                search_payload["type"] = "search"
                search_resp = client.post(
                    "https://google.serper.dev/search",
                    headers=headers,
                    json=search_payload,
                )
                if search_resp.is_success:
                    search_data = search_resp.json()
                    for item in search_data.get("organic", [])[:10]:
                        title = item.get("title", "").strip()
                        snippet = item.get("snippet", "").strip()
                        link = item.get("link", "").strip()
                        entry = f"- **{title}**: {snippet}"
                        if link:
                            entry += f"\n  Source URL: {link}"
                        lines.append(entry)

            if lines:
                formatted_text = "\n".join(lines)
                logger.info(f"Web search completed: {len(formatted_text)} chars ({len(lines)} items)")
                return f"[Web Search Results for: {query}]:\n{formatted_text}"
            else:
                logger.warning(f"Web search returned no results for query: {query}")
                return None

    except Exception as e:
        logger.error(f"Web search failed: {e}")
        return None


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

