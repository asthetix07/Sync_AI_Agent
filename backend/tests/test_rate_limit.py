"""Unit tests for inbound API rate-limiting key extraction."""

from starlette.requests import Request

from app.services import rate_limit as rl
from app.auth.security import create_access_token, create_refresh_token


def _make_request(
    *,
    client_host: str = "10.0.0.5",
    headers: dict[str, str] | None = None,
    cookies: dict[str, str] | None = None,
) -> Request:
    raw_headers = []
    for k, v in (headers or {}).items():
        raw_headers.append((k.lower().encode("latin-1"), v.encode("latin-1")))
    if cookies:
        cookie_str = "; ".join(f"{k}={v}" for k, v in cookies.items())
        raw_headers.append((b"cookie", cookie_str.encode("latin-1")))

    scope = {
        "type": "http",
        "method": "POST",
        "path": "/chat",
        "headers": raw_headers,
        "client": (client_host, 12345),
    }
    return Request(scope)


def test_get_client_ip_ignores_xff_unless_trusted(monkeypatch):
    req = _make_request(client_host="203.0.113.9", headers={"x-forwarded-for": "1.2.3.4, 5.6.7.8"})

    monkeypatch.setattr(rl.settings, "trust_proxy_headers", False)
    assert rl.get_client_ip(req) == "203.0.113.9"

    monkeypatch.setattr(rl.settings, "trust_proxy_headers", True)
    assert rl.get_client_ip(req) == "1.2.3.4"


def test_get_rate_limit_key_uses_authenticated_user_cookie(monkeypatch):
    monkeypatch.setattr(rl.settings, "trust_proxy_headers", False)
    token = create_access_token("google-sub-123")
    req = _make_request(client_host="203.0.113.9", cookies={"access_token": token})

    assert rl.get_rate_limit_key(req) == "user:google-sub-123"


def test_get_rate_limit_key_uses_bearer_token(monkeypatch):
    monkeypatch.setattr(rl.settings, "trust_proxy_headers", False)
    token = create_access_token("google-sub-456")
    req = _make_request(client_host="203.0.113.9", headers={"Authorization": f"Bearer {token}"})

    assert rl.get_rate_limit_key(req) == "user:google-sub-456"


def test_get_rate_limit_key_falls_back_to_ip_on_invalid_or_refresh_token(monkeypatch):
    monkeypatch.setattr(rl.settings, "trust_proxy_headers", False)

    invalid_req = _make_request(client_host="203.0.113.9", cookies={"access_token": "not-a-jwt"})
    assert rl.get_rate_limit_key(invalid_req) == "ip:203.0.113.9"

    refresh = create_refresh_token("google-sub-789")
    refresh_req = _make_request(client_host="203.0.113.9", cookies={"access_token": refresh})
    assert rl.get_rate_limit_key(refresh_req) == "ip:203.0.113.9"
