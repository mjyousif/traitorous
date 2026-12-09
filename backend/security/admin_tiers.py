"""Which admin powers a match's host has (#524).

Admin actions come in three tiers, from least to most power over the game:

- ``clock``: pause, resume, set the deadline, stop or start the clock, change clock lengths.
- ``turn``: force-resolve, roll back, set the turn.
- ``board``: edit the board (units, ownership, orders) or reset it to a scenario.

A match's level decides how far its host may go. A private match is among friends, so its host
keeps every tier (``full``). In a public match strangers play, so the host may only run the clock
(``clock``). ``none`` is kept for matches nobody hosts (ranked or auto-assigned, later).

The level is worked out from the match, never stored or sent by a client: privacy is fixed when
the match is created, so the level cannot change afterwards either, and a match saved before
tiers existed gets its level the same way.
"""

from typing import Literal

from domain.game_state import MultiplayerGameSummary
from fastapi import HTTPException, status
from security.auth import AuthUser
from security.creator import is_creator
from storage.store import GAME_SUMMARIES, GAMES, lacks_summary

AdminTier = Literal["clock", "turn", "board"]
AdminLevel = Literal["full", "clock", "none"]

_TIERS_BY_LEVEL: dict[AdminLevel, frozenset[AdminTier]] = {
    "full": frozenset({"clock", "turn", "board"}),
    "clock": frozenset({"clock"}),
    "none": frozenset(),
}

_TIER_NAMES: dict[AdminTier, str] = {
    "clock": "Clock controls",
    "turn": "Resolving, rolling back or setting the turn",
    "board": "Editing or resetting the board",
}


def admin_level(summary: MultiplayerGameSummary) -> AdminLevel:
    """How much admin power this match's host has."""
    return "full" if summary.is_private else "clock"


def tier_allowed(summary: MultiplayerGameSummary, tier: AdminTier) -> bool:
    return tier in _TIERS_BY_LEVEL[admin_level(summary)]


def refusal(tier: AdminTier) -> str:
    """Why the host may not do this here."""
    return f"{_TIER_NAMES[tier]} is not available to the host of a public match."


def verify_admin_access(
    game_id: str,
    user: AuthUser | None,
    tier: AdminTier,
) -> None:
    """Verify that the caller is this game's creator and the match lets its host act at `tier`.

    Sandboxes and the default board have no tiers. In a live match the creator check comes first,
    so a stranger learns nothing about the match from the answer (#524).
    """
    gid = game_id
    summary = GAME_SUMMARIES.get(gid)
    if not summary and gid not in GAMES:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Game '{gid}' is not loaded.",
        )
    if lacks_summary(gid):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Game '{gid}' is unavailable: its record is incomplete.",
        )
    if not summary or summary.is_sandbox:
        return

    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required: Provide a valid Supabase Bearer token to modify multiplayer games.",
        )

    if not is_creator(summary, user.user_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrator access denied: Only the game creator can modify game state.",
        )
    if not tier_allowed(summary, tier):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=refusal(tier))
