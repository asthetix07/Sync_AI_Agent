"""
Structured logging configuration for the chatbot backend.
"""

import logging
import sys

# Use UTF-8 encoding on Windows (cp1252 cannot encode emojis/symbols)
if hasattr(sys.stdout, "reconfigure"):
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
_log_handler = logging.StreamHandler(sys.stdout)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    handlers=[_log_handler],
)

logger = logging.getLogger("chatbot")
