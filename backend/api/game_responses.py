"""Shared sanitized `GameBootstrapResponse` builders for lobby, seat, and sandbox routers."""

from domain.board import PowerId
from domain.game_state import GameState, MultiplayerGameSummary
from domain.requests import GameBootstrapResponse
from engine.topology.registry import get_topology
from fastapi import HTTPException
from security.auth import AuthUser
from security.secrecy import (
    sanitize_game_state_for_viewer,
    sanitize_summary_for_viewer,
    viewer_power_for,
)
from storage.store import GAME_SUMMARIES, GAMES


def bootstrap_response(
    game: GameState,
    summary: MultiplayerGameSummary | None,
    current_user: AuthUser | None,
    *,
    requested_power: PowerId | None = None,
    keep_board: bool = False,
    set_viewer_active_power: bool = False,
) -> GameBootstrapResponse:
    """Build a viewer-masked `GameBootstrapResponse` for `current_user`."""
    viewer_power = viewer_power_for(game.game_id, current_user, requested_power, summary=summary)
    target_game = (
        game.model_copy(update={"active_power": viewer_power or game.active_power})
        if set_viewer_active_power
        else game
    )
    return GameBootstrapResponse(
        state=sanitize_game_state_for_viewer(target_game, viewer_power),
        provinces=get_topology(game.map_id).provinces,
        summary=sanitize_summary_for_viewer(summary, keep_board=keep_board)
        if summary is not None
        else None,
    )


def live_bootstrap_response(
    game_id: str,
    current_user: AuthUser | None,
    *,
    requested_power: PowerId | None = None,
    keep_board: bool = False,
    set_viewer_active_power: bool = False,
    not_found_detail: str | None = None,
) -> GameBootstrapResponse:
    """Re-fetch live `(GameState, Summary)` after an `await` and return a masked bootstrap."""
    live_game = GAMES.get(game_id)
    live_summary = GAME_SUMMARIES.get(game_id)
    if live_game is None or live_summary is None:
        raise HTTPException(
            status_code=404,
            detail=not_found_detail or f"Game lobby '{game_id}' not found.",
        )
    return bootstrap_response(
        live_game,
        live_summary,
        current_user,
        requested_power=requested_power,
        keep_board=keep_board,
        set_viewer_active_power=set_viewer_active_power,
    )
