"""LRU unloading helpers for keeping the in-memory game cache bounded."""

from __future__ import annotations

import time
from collections.abc import Callable

from fastapi import HTTPException, status

GAME_LAST_ACCESS: dict[str, float] = {}
_has_connections_fn: Callable[[str], bool] | None = None


def set_active_connection_check(fn: Callable[[str], bool] | None) -> None:
    """Register the WebSocket connection check used before LRU-unloading idle games."""
    global _has_connections_fn
    _has_connections_fn = fn


def touch_game(game_id: str) -> None:
    """Record recent access so LRU unloading keeps active games in memory."""
    GAME_LAST_ACCESS[game_id] = time.monotonic()


def has_active_connections(game_id: str) -> bool:
    """Return True when the registered WebSocket check reports live connections for `game_id`."""
    return bool(_has_connections_fn and _has_connections_fn(game_id))


def raise_game_capacity_exceeded() -> None:
    raise HTTPException(
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        detail="Server game capacity reached. Please try again later.",
    )
