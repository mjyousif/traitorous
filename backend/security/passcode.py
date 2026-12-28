"""A private match's passcode: checking it, and slowing down anyone who guesses it.

Every place that takes a passcode (viewing a match, its history and press, its game socket, and
joining it) goes through `check_passcode`. Wrong passcodes are counted per client address and
match, and once a client has made `MAX_WRONG_PASSCODES` wrong tries within
`WRONG_PASSCODE_WINDOW_SECONDS` it is refused (429) until the oldest try ages out. A correct
passcode clears its count. A missing passcode is refused but not counted, so a page that loads a
private match before asking for its passcode never uses up a try.

The counts live in memory, which is enough because the service runs a single instance.
"""

import hmac
import time  # noqa: F401 - tests patch `passcode.time.monotonic`

from fastapi import HTTPException, status
from security.rate_limit import SlidingWindowLimiter, client_address
from storage.store import GAME_PASSCODES

MAX_WRONG_PASSCODES = 10
WRONG_PASSCODE_WINDOW_SECONDS = 600.0


class PasscodeRateLimited(Exception):
    """Too many wrong passcodes from this client for this match."""


_PASSCODE_LIMITER: SlidingWindowLimiter[tuple[str, str]] = SlidingWindowLimiter(
    limit=MAX_WRONG_PASSCODES,
    window=WRONG_PASSCODE_WINDOW_SECONDS,
    exc_cls=PasscodeRateLimited,
)


def passcode_matches(game_id: str, provided: str | None) -> bool:
    """True when `provided` is this match's passcode. A match with no passcode matches nothing."""
    expected = GAME_PASSCODES.get(game_id) or ""
    given = (provided or "").strip()
    return bool(expected) and hmac.compare_digest(given.encode(), expected.encode())


def check_passcode(game_id: str, provided: str | None, client: str) -> bool:
    """Whether `provided` is this match's passcode, counting a wrong one against `client`.

    Raises `PasscodeRateLimited` when the client has already made too many wrong tries, before
    the passcode is even compared, so a right guess cannot be found by carrying on.
    """
    key = (client, game_id)
    _PASSCODE_LIMITER.check(key)
    if passcode_matches(game_id, provided):
        _PASSCODE_LIMITER.clear(key)
        return True
    if (provided or "").strip():
        _PASSCODE_LIMITER.record(key)
    return False


def require_passcode(game_id: str, provided: str | None, client: str) -> None:
    """`check_passcode` for an HTTP route: 429 when rate limited, 403 when wrong or missing."""
    try:
        ok = check_passcode(game_id, provided, client)
    except PasscodeRateLimited:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many wrong passcodes for this campaign. Try again in a few minutes.",
        ) from None
    if not ok:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Passcode required or incorrect for this private campaign.",
        )


def reset_passcode_tries() -> None:
    """Forget every counted wrong passcode (for tests)."""
    _PASSCODE_LIMITER.reset()


__all__ = [
    "MAX_WRONG_PASSCODES",
    "WRONG_PASSCODE_WINDOW_SECONDS",
    "PasscodeRateLimited",
    "check_passcode",
    "client_address",
    "passcode_matches",
    "require_passcode",
    "reset_passcode_tries",
]
