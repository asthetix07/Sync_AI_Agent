"""
Rate limiter instance — shared across all route handlers.

Defined in its own module to avoid circular imports between
main.py and route files (chat.py, upload.py, session.py, oauth.py).
"""

from slowapi import Limiter
from starlette.requests import Request
from app.config import settings

def get_client_ip(request: Request) -> str:
    """Extract real client IP from X-Forwarded-For if available, fallback to remote address."""
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    if request.client and request.client.host:
        return request.client.host
    return "127.0.0.1"

# Initialize slowapi limiter.
# If redis_url is configured, use it as the backend storage for rate limiting across multiple processes.
limiter_kwargs = {"key_func": get_client_ip}
if settings.redis_url:
    limiter_kwargs["storage_uri"] = settings.redis_url

limiter = Limiter(**limiter_kwargs)
