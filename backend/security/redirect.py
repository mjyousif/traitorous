"""Allowlist validation for auth email `redirect_to` URLs."""

import os
from urllib.parse import urlsplit

from fastapi import HTTPException, status
from runtime_mode import is_local_dev

LOCAL_DEV_ORIGINS = (
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:8000",
    "http://127.0.0.1:8000",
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


def allowed_redirect_origins() -> set[tuple[str, str, int]]:
    """Origins allowed for auth email callbacks (`FRONTEND_ORIGIN`, plus local dev when opted in)."""
    origins: set[tuple[str, str, int]] = set()
    configured = (os.getenv("FRONTEND_ORIGIN") or "").strip()
    if configured:
        key = _origin_key(configured)
        if key is not None:
            origins.add(key)
    if is_local_dev():
        for origin in LOCAL_DEV_ORIGINS:
            key = _origin_key(origin)
            if key is not None:
                origins.add(key)
    return origins


def sanitize_redirect_to(redirect_to: str | None) -> str | None:
    """Return a cleaned `redirect_to` URL if its origin is allowlisted, else None."""
    if not redirect_to:
        return None
    cleaned = redirect_to.strip()
    if not cleaned:
        return None
    key = _origin_key(cleaned)
    if key is None or key not in allowed_redirect_origins():
        return None
    return cleaned


def validate_redirect_to(redirect_to: str | None) -> str | None:
    """Validate optional `redirect_to` against allowed origins, rejecting mismatches with 400."""
    if not redirect_to:
        return None
    cleaned = redirect_to.strip()
    if not cleaned:
        return None
    safe = sanitize_redirect_to(cleaned)
    if safe is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid redirect_to origin.",
        )
    return safe
