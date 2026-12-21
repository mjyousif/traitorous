"""Ids for new multiplayer matches."""

import uuid

from storage.store import GAME_SUMMARIES, GAMES


def new_match_id() -> str:
    """An unused match id. Long enough that one stored but not loaded is not hit by chance."""
    while True:
        gid = f"mp_{uuid.uuid4().hex[:10]}"
        if gid not in GAMES and gid not in GAME_SUMMARIES:
            return gid
