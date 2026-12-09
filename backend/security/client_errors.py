"""Rate limiting and redaction for client-side error reports."""

from __future__ import annotations

import re
import time
from collections import deque

from fastapi import HTTPException, status

MAX_CLIENT_ERRORS_PER_WINDOW = 10
CLIENT_ERROR_WINDOW_SECONDS = 60.0
MAX_CLIENT_ERROR_BODY_BYTES = 8192
MAX_MESSAGE_LENGTH = 300
MAX_STACK_LENGTH = 1500
MAX_VERSION_LENGTH = 64

_SWEEP_ABOVE = 5000
_client_error_times: dict[str, deque[float]] = {}

_URL_QUERY_RE = re.compile(r"(https?://[^\s?#]+)[?#]\S*")
_STANDALONE_QUERY_RE = re.compile(r"\?(?:[A-Za-z0-9_.-]+=[^&\s]*&?)+")
_UUID_RE = re.compile(
    r"\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b"
)
_GAME_ID_RE = re.compile(r"\b(?:mp|solo|sb|sbx|saved|game)_[A-Za-z0-9_-]{3,}\b")
_EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
_JWT_RE = re.compile(r"\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*\b")
_SAFE_VERSION_RE = re.compile(r"[^A-Za-z0-9._-]")

_STATIC_ROUTES = frozenset({"/", "/privacy", "/terms", "/stats", "/new", "/settings", "/profile"})


def _recent_timestamps(client: str, now: float) -> deque[float]:
    times = _client_error_times.get(client)
    if times is None:
        return deque()
    while times and now - times[0] > CLIENT_ERROR_WINDOW_SECONDS:
        times.popleft()
    if not times:
        _client_error_times.pop(client, None)
    return times


def _sweep(now: float) -> None:
    for key in list(_client_error_times):
        _recent_timestamps(key, now)


def check_client_error_rate_limit(client: str) -> None:
    """Enforce per-address sliding-window rate limit for POST /api/client-errors."""
    now = time.monotonic()
    recent = _recent_timestamps(client, now)
    if len(recent) >= MAX_CLIENT_ERRORS_PER_WINDOW:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many client error reports. Please try again shortly.",
        )
    if len(_client_error_times) > _SWEEP_ABOVE:
        _sweep(now)
    _client_error_times.setdefault(client, deque()).append(now)


def reset_client_error_limits() -> None:
    """Clear in-memory client error rate-limit counters (for tests)."""
    _client_error_times.clear()


def normalize_client_route(route: str | None) -> str:
    """Collapse any client path into a parameter-free route template without query/hash."""
    raw = (route or "/").split("?", 1)[0].split("#", 1)[0].strip()
    if not raw.startswith("/"):
        raw = f"/{raw}"
    if len(raw) > 1 and raw.endswith("/"):
        raw = raw.rstrip("/")
    if raw in _STATIC_ROUTES:
        return raw
    if raw.startswith("/game/") or raw == "/game/:game_id":
        return "/game/:game_id"
    if raw.startswith("/games/") or raw == "/games/:game_id":
        return "/game/:game_id"
    if raw.startswith("/sandbox/") or raw == "/sandbox/:game_id":
        return "/sandbox/:game_id"
    if raw.startswith("/users/") or raw == "/users/:username":
        return "/users/:username"
    if raw == "/studio":
        return "/studio"
    if raw.startswith("/studio/") or raw == "/studio/:map_id":
        return "/studio/:map_id"
    return "/_other"


def sanitize_app_version(version: str | None) -> str:
    """Return a bounded, character-safe app version string."""
    cleaned = _SAFE_VERSION_RE.sub("", (version or "").strip())
    return cleaned[:MAX_VERSION_LENGTH] or "unknown"


def redact_client_error_text(
    text: str | None, *, max_length: int, single_line: bool = False
) -> str:
    """Strip URL queries, IDs, emails, and tokens, then cap length."""
    if not text:
        return ""
    cleaned = text.replace("\r\n", "\n").replace("\r", "\n")
    cleaned = _URL_QUERY_RE.sub(r"\1", cleaned)
    cleaned = _STANDALONE_QUERY_RE.sub("", cleaned)
    cleaned = _JWT_RE.sub("[token]", cleaned)
    cleaned = _EMAIL_RE.sub("[email]", cleaned)
    cleaned = _UUID_RE.sub("[id]", cleaned)
    cleaned = _GAME_ID_RE.sub("[game_id]", cleaned)
    if single_line:
        cleaned = " ".join(cleaned.split())
    else:
        cleaned = "\n".join(line.rstrip() for line in cleaned.split("\n")).strip()
    if len(cleaned) > max_length:
        return f"{cleaned[: max_length - 3]}..."
    return cleaned
