"""Allowlist validation for auth email `redirect_to` URLs."""

import os
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from urllib.parse import urlsplit

from fastapi import HTTPException, Request, status
from runtime_mode import is_local_dev

LOCAL_DEV_ORIGINS = (
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:8000",
    "http://127.0.0.1:8000",
)

_REQUEST_ORIGIN: ContextVar[tuple[str, str, int] | None] = ContextVar(
    "auth_redirect_request_origin", default=None
)


def _origin_key(url: str) -> tuple[str, str, int] | None:
    """Parse `(scheme, host, port)` for an http(s) URL without userinfo, or None if invalid."""
    try:
        parsed = urlsplit(url)
        port = parsed.port
    except ValueError:
        return None
    scheme = parsed.scheme.lower()
    if scheme not in ("http", "https"):
        return None
    if not parsed.hostname or parsed.username is not None or parsed.password is not None:
        return None
    resolved_port = port if port is not None else (443 if scheme == "https" else 80)
    return (scheme, parsed.hostname.lower(), resolved_port)


def _www_sibling_key(key: tuple[str, str, int]) -> tuple[str, str, int] | None:
    """Return the `www.` / apex sibling for an HTTPS apex domain (e.g. `traitoro.us` <-> `www.traitoro.us`)."""
    scheme, host, port = key
    if scheme != "https" or host in ("localhost", "127.0.0.1"):
        return None
    if host.startswith("www.") and host.count(".") == 2:
        return (scheme, host[4:], port)
    if not host.startswith("www.") and host.count(".") == 1:
        return (scheme, f"www.{host}", port)
    return None


def _add_configured_origins(origins: set[tuple[str, str, int]], raw: str) -> None:
    for entry in raw.split(","):
        cleaned = entry.strip()
        if not cleaned:
            continue
        key = _origin_key(cleaned)
        if key is not None:
            origins.add(key)
            sibling = _www_sibling_key(key)
            if sibling is not None:
                origins.add(sibling)


def _request_origin_key(request: Request | None) -> tuple[str, str, int] | None:
    """Derive the request's own `(scheme, host, port)` from `Host` (never `X-Forwarded-Host`).

    Cloud Run terminates TLS before forwarding HTTP to the container, so non-local deployments
    use `https` as their public scheme.
    """
    if request is None:
        return None
    host = (request.headers.get("host") or request.url.netloc or "").strip()
    if not host or "/" in host or "@" in host:
        return None
    scheme = (request.url.scheme or "http").lower() if is_local_dev() else "https"
    if scheme not in ("http", "https"):
        return None
    return _origin_key(f"{scheme}://{host}")


@contextmanager
def bind_request_redirect_origin(request: Request | None) -> Iterator[None]:
    """Bind the incoming request's own origin for downstream `sanitize_redirect_to` defense-in-depth."""
    token = _REQUEST_ORIGIN.set(_request_origin_key(request))
    try:
        yield
    finally:
        _REQUEST_ORIGIN.reset(token)


def allowed_redirect_origins(*, request: Request | None = None) -> set[tuple[str, str, int]]:
    """Origins allowed for auth email callbacks.

    Accepts `FRONTEND_ORIGIN` and `PUBLIC_APP_URL` (comma-separated). Only when neither env var is
    configured does a single-container deployment fall back to the incoming request's own `Host`
    origin (never `X-Forwarded-Host`). Local dev origins are added only when `is_local_dev()` is
    true.
    """
    origins: set[tuple[str, str, int]] = set()
    _add_configured_origins(origins, (os.getenv("FRONTEND_ORIGIN") or "").strip())
    _add_configured_origins(origins, (os.getenv("PUBLIC_APP_URL") or "").strip())
    if not origins:
        req_key = _request_origin_key(request) if request is not None else _REQUEST_ORIGIN.get()
        if req_key is not None:
            origins.add(req_key)
    if is_local_dev():
        for origin in LOCAL_DEV_ORIGINS:
            key = _origin_key(origin)
            if key is not None:
                origins.add(key)
    return origins


def _is_local_loopback_origin(key: tuple[str, str, int]) -> bool:
    scheme, host, _port = key
    return scheme == "http" and host in ("localhost", "127.0.0.1")


def sanitize_redirect_to(redirect_to: str | None, *, request: Request | None = None) -> str | None:
    """Return a cleaned `redirect_to` URL if its origin is allowlisted, else None."""
    if not redirect_to:
        return None
    cleaned = redirect_to.strip()
    if not cleaned:
        return None
    key = _origin_key(cleaned)
    if key is None:
        return None
    if is_local_dev() and _is_local_loopback_origin(key):
        return cleaned
    if key not in allowed_redirect_origins(request=request):
        return None
    return cleaned


def validate_redirect_to(redirect_to: str | None, *, request: Request | None = None) -> str | None:
    """Validate optional `redirect_to` against allowed origins, rejecting mismatches with 400."""
    if not redirect_to:
        return None
    cleaned = redirect_to.strip()
    if not cleaned:
        return None
    safe = sanitize_redirect_to(cleaned, request=request)
    if safe is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid redirect_to origin.",
        )
    return safe
