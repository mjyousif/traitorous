"""Loader for the bundled chaotic 1905 dev campaign with multi-year history."""

import json
from pathlib import Path

from domain.game_state import GameState, MultiplayerGameSummary


async def seed_chaotic_campaign(now_iso: str) -> None:
    """Seed `dev_chaotic_campaign` from the bundled snapshot if not already loaded."""
    from storage.phases import replace_all_phases
    from storage.store import (
        GAME_SUMMARIES,
        GAMES,
        SANDBOX_CHECKPOINTS,
        UNSAVED_GAMES,
        persist_game,
    )

    gid = "dev_chaotic_campaign"
    if gid in GAME_SUMMARIES or gid in GAMES:
        return

    campaign_path = Path(__file__).with_name("chaotic_campaign.json")
    if not campaign_path.exists():
        return

    raw = json.loads(campaign_path.read_text(encoding="utf-8"))
    state = GameState.model_validate({**raw["state"], "game_id": gid})
    history = [GameState.model_validate({**snap, "game_id": gid}) for snap in raw["history"]]
    GAMES[gid] = state
    SANDBOX_CHECKPOINTS[gid] = None
    replace_all_phases(gid, history)
    GAME_SUMMARIES[gid] = MultiplayerGameSummary(
        game_id=gid,
        name="Chaotic 1905 Campaign (14-Turn History)",
        map_id=state.map_id,
        status="active",
        season=state.season,
        year=state.year,
        phase=state.phase,
        created_by="",
        creator_id="bot_archivist",
        created_at=now_iso,
        participants={},
        finalized_powers=list(state.finalized_powers),
        is_sandbox=False,
        is_private=False,
        has_passcode=False,
    )
    UNSAVED_GAMES.add(gid)
    await persist_game(gid)
