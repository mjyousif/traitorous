"""Per-client-address rate limiting for unauthenticated auth endpoints (`/api/account/magic-link`, `/api/account/login`, `/api/account/password-reset`)."""

import time
from collections import deque

MAX_AUTH_ATTEMPTS = 10
MAX_LOGIN_IP_FAILURES = 25
AUTH_WINDOW_SECONDS = 600.0
_SWEEP_ABOVE = 5000


class AuthRateLimited(Exception):
    """Too many requests from this client address."""


class SlidingWindowLimiter:
    """In-memory sliding-window rate limiter keyed by client address."""

    def __init__(self, limit: int = MAX_AUTH_ATTEMPTS, window: float = AUTH_WINDOW_SECONDS) -> None:
        self.limit = limit
        self.window = window
        self._attempts: dict[str, deque[float]] = {}

    def _recent(self, client: str, now: float) -> deque[float]:
        tries = self._attempts.get(client)
        if tries is None:
            return deque()
        while tries and now - tries[0] > self.window:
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
        if len(self._recent(client, now)) >= self.limit:
            raise AuthRateLimited

    def record(self, client: str) -> None:
        """Record one attempt against `client`."""
        now = time.monotonic()
        if len(self._attempts) > _SWEEP_ABOVE:
            self._sweep(now)
        self._attempts.setdefault(client, deque()).append(now)

    def release(self, client: str) -> None:
        """Give back one recorded attempt that turned out not to count."""
        tries = self._attempts.get(client)
        if tries:
            tries.pop()
            if not tries:
                del self._attempts[client]

    def clear(self, client: str) -> None:
        """Clear tracked attempts for `client`."""
        self._attempts.pop(client, None)

    def reset(self) -> None:
        """Clear all tracked attempts (for tests)."""
        self._attempts.clear()


MAGIC_LINK_LIMITER = SlidingWindowLimiter()
LOGIN_LIMITER = SlidingWindowLimiter()
LOGIN_IP_LIMITER = SlidingWindowLimiter(limit=MAX_LOGIN_IP_FAILURES, window=AUTH_WINDOW_SECONDS)
PASSWORD_RESET_LIMITER = SlidingWindowLimiter()


def reset_auth_rate_limits() -> None:
    """Clear all tracked auth rate-limit buckets (for tests)."""
    MAGIC_LINK_LIMITER.reset()
    LOGIN_LIMITER.reset()
    LOGIN_IP_LIMITER.reset()
    PASSWORD_RESET_LIMITER.reset()
