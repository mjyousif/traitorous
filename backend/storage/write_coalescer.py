"""Coalesced per-game async persistence writer and persisted-game ID predicate."""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable

from storage import supabase

MATCH_PREFIX = "mp_"


def is_persisted_game_id(game_id: str, *, require_match_prefix: bool = False) -> bool:
    """Return True when `game_id` should read/write through Supabase persistence."""
    if not supabase.is_persistence_enabled() or not supabase.is_valid_room_code(game_id):
        return False
    if require_match_prefix:
        return game_id.startswith(MATCH_PREFIX)
    return not game_id.startswith("sbx_")


class CoalescedGameWriter:
    """Per-game async write-through coalescer with delete-race protection.

    Guarantees at most one in-flight DB write per `game_id`, coalescing bursts of concurrent
    mutations into a single trailing re-run, guarding against `DELETING_GAMES`, and exposing
    `wait_if_running` so deletions and child-table writes never race an in-flight parent save.
    """

    def __init__(self) -> None:
        self.unsaved: set[str] = set()
        self.running: dict[str, bool] = {}
        self.done_events: dict[str, asyncio.Event] = {}

    async def save(
        self,
        game_id: str,
        write_fn: Callable[[str], Awaitable[bool | None]],
        *,
        can_clear: Callable[[str], bool] | None = None,
    ) -> None:
        """Queue or run `write_fn(game_id)` with coalescing.

        `write_fn` returns `True` when the write succeeded, `False` on failure, or `None` to abort
        early (e.g. evicted from memory mid-save).
        """
        if game_id in supabase.DELETING_GAMES:
            return
        self.unsaved.add(game_id)
        if game_id in self.running:
            self.running[game_id] = True
            return

        done_event = asyncio.Event()
        self.done_events[game_id] = done_event
        saved = False
        try:
            repeat = True
            while repeat:
                if game_id in supabase.DELETING_GAMES:
                    return
                self.running[game_id] = False
                result = await write_fn(game_id)
                if result is None or game_id in supabase.DELETING_GAMES:
                    return
                saved = bool(result)
                repeat = self.running[game_id]
        finally:
            self.running.pop(game_id, None)
            self.done_events.pop(game_id, None)
            done_event.set()

        if (
            saved
            and game_id not in supabase.DELETING_GAMES
            and (can_clear is None or can_clear(game_id))
        ):
            self.unsaved.discard(game_id)

    async def wait_if_running(self, game_id: str) -> None:
        """Wait for any in-flight save for `game_id` to finish (safe across back-to-back runs)."""
        while True:
            ev = self.done_events.get(game_id)
            if ev is None:
                return
            await ev.wait()

    def discard(self, game_id: str) -> None:
        """Forget any dirty flag for `game_id` (used on eviction)."""
        self.unsaved.discard(game_id)
