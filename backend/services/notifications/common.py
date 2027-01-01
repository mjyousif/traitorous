"""Shared match-eligibility, recipient selection, and outcome snapshots for turn notifications."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass

from domain.game_state import GameState, MultiplayerGameSummary, TimerStage
from engine.game_over import is_game_over
from engine.order_utils import get_required_finalizing_powers
from engine.topology.board import BoardTopology
from engine.topology.registry import get_topology
from storage.identity_codec import is_valid_uuid
from storage.store import GAME_SUMMARIES


def is_notifiable_match(game: GameState) -> bool:
    """True when `game` is an active or completed live multiplayer match eligible for turn notices."""
    summary = GAME_SUMMARIES.get(game.game_id)
    return bool(
        summary
        and game.game_id.startswith("mp_")
        and not summary.is_sandbox
        and not summary.is_draft
        and summary.status in ("active", "completed")
    )


def turn_recipients(
    game: GameState, is_account: Callable[[str], bool] = is_valid_uuid
) -> dict[str, str]:
    """user_id -> power for every signed-in seat this resolution should tell (by email, or in the
    app with `is_account` widened to local demo sign-ins)."""
    summary = GAME_SUMMARIES.get(game.game_id)
    if summary is None:
        return {}
    if is_game_over(game):
        wanted = None  # Everyone still seated hears how it ended
    else:
        wanted = set(get_required_finalizing_powers(game, summary))
    out: dict[str, str] = {}
    for part in summary.participants.values():
        if part.power in game.surrendered_powers:
            continue
        if not is_account(part.user_id):  # A guest has no account to notify
            continue
        if wanted is None or part.power in wanted:
            out[part.user_id] = part.power
    return out


@dataclass(frozen=True, slots=True)
class TurnOutcomeSnapshot:
    """Derived match metadata shared by turn emails and in-app bell notices."""

    summary: MultiplayerGameSummary
    topology: BoardTopology
    game_over: bool
    deadline: float | None
    winner_name: str | None
    is_draw: bool
    draw_powers: tuple[str, ...]
    end_year: int | None  # Set when the match ended because its end year ran out


def build_turn_snapshot(game: GameState) -> TurnOutcomeSnapshot:
    """Extract normalized turn/outcome facts from `game` for notification channels."""
    summary = GAME_SUMMARIES[game.game_id]
    topo = get_topology(game.map_id)
    over = is_game_over(game)
    timer = game.timer
    deadline = timer.deadline if timer and timer.stage == TimerStage.RUNNING else None
    winner_name = topo.power_name(game.winner) if game.winner else None
    is_draw = not winner_name and bool(game.draw_powers)
    draw_powers = tuple(topo.power_name(p) for p in game.draw_powers) if is_draw else ()
    return TurnOutcomeSnapshot(
        summary=summary,
        topology=topo,
        game_over=over,
        deadline=deadline,
        winner_name=winner_name,
        is_draw=is_draw,
        draw_powers=draw_powers,
        end_year=game.rules.end_year if game.end_year_reached else None,
    )
