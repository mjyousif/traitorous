"""Per-client-address rate limiting for unauthenticated auth & validation endpoints."""

import threading
import time
from collections import deque

MAX_AUTH_ATTEMPTS = 10
MAX_LOGIN_IP_FAILURES = 25
MAX_STUDIO_VALIDATE_ATTEMPTS = 30
AUTH_WINDOW_SECONDS = 600.0
STUDIO_VALIDATE_WINDOW_SECONDS = 60.0
_SWEEP_ABOVE = 5000


class AuthRateLimited(Exception):
    """Too many requests from this client address."""


class SlidingWindowLimiter:
    """Thread-safe in-memory sliding-window rate limiter keyed by client address."""

    def __init__(self, limit: int = MAX_AUTH_ATTEMPTS, window: float = AUTH_WINDOW_SECONDS) -> None:
        self.limit = limit
        self.window = window
        self._lock = threading.Lock()
        self._seq = 0
        self._attempts: dict[str, deque[tuple[float, int]]] = {}

    def _recent(self, client: str, now: float) -> deque[tuple[float, int]]:
        tries = self._attempts.get(client)
        if tries is None:
            return deque()
        while tries and now - tries[0][0] > self.window:
            tries.popleft()
        if not tries:
            self._attempts.pop(client, None)
        return tries

    def _sweep(self, now: float) -> None:
        for client in list(self._attempts):
            self._recent(client, now)

    def check(self, client: str) -> None:
        """Raise `AuthRateLimited` when `client` has reached `self.limit`."""
        now = time.monotonic()
        with self._lock:
            if len(self._recent(client, now)) >= self.limit:
                raise AuthRateLimited

    def record(self, client: str) -> int:
        """Record one attempt against `client` and return a token identifying that exact entry."""
        now = time.monotonic()
        with self._lock:
            if len(self._attempts) > _SWEEP_ABOVE:
                self._sweep(now)
            self._seq += 1
            token = self._seq
            self._attempts.setdefault(client, deque()).append((now, token))
            return token

    def release(self, client: str, token: int | None = None) -> None:
        """Give back one recorded attempt that turned out not to count.

        When `token` is provided (returned by `record()`), removes only that specific attempt so
        interleaved concurrent failures are never cancelled.
        """
        with self._lock:
            tries = self._attempts.get(client)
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
                del self._attempts[client]

    def clear(self, client: str) -> None:
        """Clear tracked attempts for `client`."""
        with self._lock:
            self._attempts.pop(client, None)

    def reset(self) -> None:
        """Clear all tracked attempts (for tests)."""
        with self._lock:
            self._attempts.clear()


MAGIC_LINK_LIMITER = SlidingWindowLimiter()
LOGIN_LIMITER = SlidingWindowLimiter()
LOGIN_IP_LIMITER = SlidingWindowLimiter(limit=MAX_LOGIN_IP_FAILURES, window=AUTH_WINDOW_SECONDS)
PASSWORD_RESET_LIMITER = SlidingWindowLimiter()
STUDIO_VALIDATE_LIMITER = SlidingWindowLimiter(
    limit=MAX_STUDIO_VALIDATE_ATTEMPTS, window=STUDIO_VALIDATE_WINDOW_SECONDS
)


def reset_auth_rate_limits() -> None:
    """Clear all tracked auth rate-limit buckets (for tests)."""
    MAGIC_LINK_LIMITER.reset()
    LOGIN_LIMITER.reset()
    LOGIN_IP_LIMITER.reset()
    PASSWORD_RESET_LIMITER.reset()
    STUDIO_VALIDATE_LIMITER.reset()
