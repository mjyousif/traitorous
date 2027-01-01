"""Per-user game creation limits to prevent one account from exhausting server capacity."""

from __future__ import annotations

from collections.abc import Iterable

from domain.game_state import MultiplayerGameSummary
from fastapi import HTTPException, status
from security.creator import is_creator
from security.rate_limit import SlidingWindowLimiter

MAX_HOSTED_GAMES_PER_USER = 15
CREATE_GAME_RATE_LIMIT = 5
CREATE_GAME_WINDOW_SECONDS = 60.0
# Every status but "completed". "waiting" is a started match with fewer than two players.
OPEN_HOSTED_STATUSES = frozenset({"pregame", "waiting", "active"})


class CreateGameRateLimited(Exception):
    """Too many game creation requests from this user in a short window."""


CREATE_GAME_LIMITER: SlidingWindowLimiter[str] = SlidingWindowLimiter(
    limit=CREATE_GAME_RATE_LIMIT,
    window=CREATE_GAME_WINDOW_SECONDS,
    exc_cls=CreateGameRateLimited,
)


def check_open_hosted_cap(
    user_id: str,
    summaries: Iterable[MultiplayerGameSummary],
) -> None:
    """Enforce the per-user cap on open hosted multiplayer matches (no awaits inside)."""
    open_hosted = sum(
        1
        for s in summaries
        if not s.is_sandbox
        and not s.is_draft
        and s.status in OPEN_HOSTED_STATUSES
        and is_creator(s, user_id)
    )
    if open_hosted >= MAX_HOSTED_GAMES_PER_USER:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=(
                f"You already have {MAX_HOSTED_GAMES_PER_USER} open games. "
                "Finish or delete one before creating another."
            ),
        )


def check_create_game_limits(
    user_id: str,
    summaries: Iterable[MultiplayerGameSummary],
) -> None:
    """Enforce per-user burst rate limit and cap on open hosted multiplayer matches."""
    try:
        CREATE_GAME_LIMITER.consume(user_id)
    except CreateGameRateLimited:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many games created recently. Please wait a minute and try again.",
        ) from None

    check_open_hosted_cap(user_id, summaries)


def reset_create_game_limits() -> None:
    """Clear tracked game-creation rate-limit buckets (for tests)."""
    CREATE_GAME_LIMITER.reset()
