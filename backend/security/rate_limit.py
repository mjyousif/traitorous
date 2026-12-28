"""Shared thread-safe in-memory sliding-window rate limiter and client IP extraction."""

from __future__ import annotations

import threading
import time
from collections import deque

from fastapi import Request, WebSocket

_SWEEP_ABOVE = 5000


class RateLimited(Exception):
    """Raised when a key has reached its sliding-window rate limit."""


def client_address(conn: Request | WebSocket | None) -> str:
    """Return the client address for rate limiting (never trusts spoofable leading XFF entries).

    On Cloud Run the peer is Google's front end, and uvicorn trusts forwarding headers only from
    127.0.0.1, so `conn.client` is the front end's address. The front end appends the real client
    address to `X-Forwarded-For`, so the last entry is the one a client cannot forge; anything
    before it may be whatever the client sent.
    """
    if conn is None:
        return "unknown"
    forwarded = conn.headers.get("x-forwarded-for")
    if forwarded:
        last = forwarded.split(",")[-1].strip()
        if last:
            return last
    return conn.client.host if conn.client else "unknown"


class SlidingWindowLimiter[K]:
    """Thread-safe in-memory sliding-window rate limiter keyed by any hashable key `K`."""

    def __init__(
        self,
        limit: int,
        window: float,
        *,
        exc_cls: type[Exception] = RateLimited,
        sweep_above: int = _SWEEP_ABOVE,
    ) -> None:
        self.limit = limit
        self.window = window
        self._exc_cls = exc_cls
        self._sweep_above = sweep_above
        self._lock = threading.Lock()
        self._seq = 0
        self._attempts: dict[K, deque[tuple[float, int]]] = {}

    def _recent(self, key: K, now: float) -> deque[tuple[float, int]]:
        tries = self._attempts.get(key)
        if tries is None:
            return deque()
        while tries and now - tries[0][0] > self.window:
            tries.popleft()
        if not tries:
            self._attempts.pop(key, None)
        return tries

    def _sweep(self, now: float) -> None:
        for key in list(self._attempts):
            self._recent(key, now)

    def _record_unlocked(self, key: K, now: float) -> int:
        if len(self._attempts) > self._sweep_above:
            self._sweep(now)
        self._seq += 1
        token = self._seq
        self._attempts.setdefault(key, deque()).append((now, token))
        return token

    def check(self, key: K) -> None:
        """Raise `self._exc_cls` when `key` has reached `self.limit` within `self.window`."""
        now = time.monotonic()
        with self._lock:
            if len(self._recent(key, now)) >= self.limit:
                raise self._exc_cls

    def record(self, key: K) -> int:
        """Record one attempt against `key` and return a token identifying that exact entry."""
        now = time.monotonic()
        with self._lock:
            return self._record_unlocked(key, now)

    def consume(self, key: K) -> int:
        """Atomically check the limit and record one attempt, raising `self._exc_cls` if full."""
        now = time.monotonic()
        with self._lock:
            if len(self._recent(key, now)) >= self.limit:
                raise self._exc_cls
            return self._record_unlocked(key, now)

    def release(self, key: K, token: int | None = None) -> None:
        """Give back one recorded attempt that turned out not to count.

        When `token` is provided (returned by `record()`/`consume()`), removes only that exact
        entry so interleaved concurrent failures are never cancelled.
        """
        with self._lock:
            tries = self._attempts.get(key)
            if not tries:
                return
            if token is None:
                tries.pop()
            else:
                for entry in tries:
                    if entry[1] == token:
                        tries.remove(entry)
                        break
            if not tries:
                del self._attempts[key]

    def clear(self, key: K) -> None:
        """Clear tracked attempts for `key`."""
        with self._lock:
            self._attempts.pop(key, None)

    def reset(self) -> None:
        """Clear all tracked attempts (for tests)."""
        with self._lock:
            self._attempts.clear()
