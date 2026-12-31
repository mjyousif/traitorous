"""Per-client-address rate limiting for unauthenticated auth & validation endpoints."""

from security.rate_limit import SlidingWindowLimiter

MAX_AUTH_ATTEMPTS = 10
MAX_LOGIN_IP_FAILURES = 25
MAX_STUDIO_VALIDATE_ATTEMPTS = 30
MAX_STUDIO_WRITE_ATTEMPTS = 30
MAX_STUDIO_PLAYTEST_ATTEMPTS = 15
AUTH_WINDOW_SECONDS = 600.0
STUDIO_VALIDATE_WINDOW_SECONDS = 60.0
STUDIO_WRITE_WINDOW_SECONDS = 60.0
STUDIO_PLAYTEST_WINDOW_SECONDS = 60.0


class AuthRateLimited(Exception):
    """Too many requests from this client address."""


MAGIC_LINK_LIMITER: SlidingWindowLimiter[str] = SlidingWindowLimiter(
    limit=MAX_AUTH_ATTEMPTS, window=AUTH_WINDOW_SECONDS, exc_cls=AuthRateLimited
)
LOGIN_LIMITER: SlidingWindowLimiter[str] = SlidingWindowLimiter(
    limit=MAX_AUTH_ATTEMPTS, window=AUTH_WINDOW_SECONDS, exc_cls=AuthRateLimited
)
LOGIN_IP_LIMITER: SlidingWindowLimiter[str] = SlidingWindowLimiter(
    limit=MAX_LOGIN_IP_FAILURES, window=AUTH_WINDOW_SECONDS, exc_cls=AuthRateLimited
)
PASSWORD_RESET_LIMITER: SlidingWindowLimiter[str] = SlidingWindowLimiter(
    limit=MAX_AUTH_ATTEMPTS, window=AUTH_WINDOW_SECONDS, exc_cls=AuthRateLimited
)
STUDIO_VALIDATE_LIMITER: SlidingWindowLimiter[str] = SlidingWindowLimiter(
    limit=MAX_STUDIO_VALIDATE_ATTEMPTS,
    window=STUDIO_VALIDATE_WINDOW_SECONDS,
    exc_cls=AuthRateLimited,
)
STUDIO_WRITE_LIMITER: SlidingWindowLimiter[str] = SlidingWindowLimiter(
    limit=MAX_STUDIO_WRITE_ATTEMPTS,
    window=STUDIO_WRITE_WINDOW_SECONDS,
    exc_cls=AuthRateLimited,
)
STUDIO_PLAYTEST_LIMITER: SlidingWindowLimiter[str] = SlidingWindowLimiter(
    limit=MAX_STUDIO_PLAYTEST_ATTEMPTS,
    window=STUDIO_PLAYTEST_WINDOW_SECONDS,
    exc_cls=AuthRateLimited,
)


def reset_auth_rate_limits() -> None:
    """Clear all tracked auth rate-limit buckets (for tests)."""
    MAGIC_LINK_LIMITER.reset()
    LOGIN_LIMITER.reset()
    LOGIN_IP_LIMITER.reset()
    PASSWORD_RESET_LIMITER.reset()
    STUDIO_VALIDATE_LIMITER.reset()
    STUDIO_WRITE_LIMITER.reset()
    STUDIO_PLAYTEST_LIMITER.reset()
