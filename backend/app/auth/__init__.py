"""Authentication, JWT token lifecycle, cookie management, and FastAPI auth dependencies."""

from app.auth.dependencies import get_current_user
from app.auth.security import (
    COOKIE_NAME,
    REFRESH_COOKIE_NAME,
    clear_auth_cookie,
    create_access_token,
    create_refresh_token,
    get_refresh_token_from_cookie,
    get_token_from_cookie,
    set_auth_cookie,
    set_refresh_cookie,
    verify_access_token,
    verify_refresh_token,
)

__all__ = [
    "COOKIE_NAME",
    "REFRESH_COOKIE_NAME",
    "clear_auth_cookie",
    "create_access_token",
    "create_refresh_token",
    "get_current_user",
    "get_refresh_token_from_cookie",
    "get_token_from_cookie",
    "set_auth_cookie",
    "set_refresh_cookie",
    "verify_access_token",
    "verify_refresh_token",
]
