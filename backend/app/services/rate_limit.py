"""
Rate limiter instance — shared across all route handlers.

Defined in its own module to avoid circular imports between
main.py and route files (chat.py, upload.py, session.py, oauth.py).
"""

from typing import Optional

from jose import JWTError, jwt
from slowapi import Limiter
from starlette.requests import Request

from app.config import settings
from app.auth.security import COOKIE_NAME


def get_client_ip(request: Request) -> str:
    """Extract client IP, trusting X-Forwarded-For only when behind a trusted proxy."""
    if settings.trust_proxy_headers:
        forwarded = request.headers.get("x-forwarded-for")
        if forwarded:
            first_ip = forwarded.split(",")[0].strip()
            if first_ip:
                return first_ip
    if request.client and request.client.host:
        return request.client.host
    return "127.0.0.1"


def _extract_user_subject(request: Request) -> Optional[str]:
    """Return authenticated user subject from access JWT if valid, else None."""
    token = request.cookies.get(COOKIE_NAME)
    if not token:
        auth_header = request.headers.get("authorization")
        if auth_header and auth_header.startswith("Bearer "):
            token = auth_header[7:].strip()
    if not token:
        return None
    try:
        payload = jwt.decode(
            token,
            settings.secret_key,
            algorithms=[settings.algorithm],
        )
    except JWTError:
        return None
    if payload.get("type") != "access":
        return None
    sub = payload.get("sub")
    return str(sub) if sub else None


def get_rate_limit_key(request: Request) -> str:
    """Key rate limits by authenticated user when present, falling back to client IP."""
    user_sub = _extract_user_subject(request)
    if user_sub:
        return f"user:{user_sub}"
    return f"ip:{get_client_ip(request)}"


# Initialize slowapi limiter.
# If redis_url is configured, use it as the backend storage for rate limiting across multiple processes.
limiter_kwargs = {"key_func": get_rate_limit_key}
if settings.redis_url:
    limiter_kwargs["storage_uri"] = settings.redis_url

limiter = Limiter(**limiter_kwargs)
