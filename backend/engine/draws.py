"""Coalition draws: powers that together hold most supply centres may agree to end the game.

Any seated power may propose a draw among itself and other seated powers whose supply centres
together exceed half of those on the map. The proposal is public. Each member accepts or declines;
one decline withdraws it. When every member has accepted, the game ends as a draw shared by them
and every other power loses. A proposal holds for the turn it was made in and lapses when that
phase resolves, and it is checked again when the last member accepts, so a coalition that has
since lost its majority (or a member) cannot end the game.
"""

from collections import Counter
from datetime import datetime, timezone

from domain.board import PowerId
from domain.game_state import DrawProposal, GameState, MultiplayerGameSummary
from engine.adjudicator.territory import supply_center_owners
from engine.game_over import is_game_over
from engine.order_utils import turn_label
from engine.topology.registry import get_topology
from fastapi import HTTPException, status


def majority_needed(game: GameState) -> int:
    """The fewest supply centres a coalition must hold between them: more than half."""
    return len(get_topology(game.map_id).supply_centers) // 2 + 1


def centers_held(game: GameState) -> Counter[PowerId]:
    """Supply centres per power, as builds and victory count them."""
    topo = get_topology(game.map_id)
    return Counter(supply_center_owners(game.ownership, topology=topo).values())


def _same_turn(proposal: DrawProposal, game: GameState) -> bool:
    return (proposal.season, proposal.year, proposal.phase) == (game.season, game.year, game.phase)


def active_proposal(game: GameState) -> DrawProposal | None:
    """The draw on the table for the turn being played, if any (one from an earlier turn has
    lapsed, for instance after a rollback)."""
    proposal = game.draw_proposal
    if proposal is None or is_game_over(game) or not _same_turn(proposal, game):
        return None
    return proposal


def require_draw_table(game: GameState, summary: MultiplayerGameSummary) -> None:
    """Refuse a draw anywhere but a live multiplayer match still being played."""
    if is_game_over(game):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="The game is over.")
    if summary.is_sandbox or summary.is_draft or summary.status != "active":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A draw can only be proposed in a multiplayer match being played.",
        )


def draw_problem(
    game: GameState, summary: MultiplayerGameSummary, powers: list[PowerId]
) -> str | None:
    """Why `powers` cannot share a draw right now, or None if they can."""
    topo = get_topology(game.map_id)
    if len(set(powers)) < 2:
        return "A draw needs at least two powers."
    for power in powers:
        if power not in topo.power_set:
            return f"{power} is not a power on this map."
        if power not in summary.participants:
            return f"{topo.power_name(power)} has no player to agree to a draw."
        if power in game.surrendered_powers:
            return f"{topo.power_name(power)} has surrendered."
    held = centers_held(game)
    total = sum(held[p] for p in set(powers))
    needed = majority_needed(game)
    if total < needed:
        return f"Together these powers hold {total} supply centres; a draw needs at least {needed}."
    return None


def require_drawable(
    game: GameState, summary: MultiplayerGameSummary, powers: list[PowerId]
) -> list[PowerId]:
    """The draw's members in map order, or 422 if they cannot share one."""
    problem = draw_problem(game, summary, powers)
    if problem:
        raise HTTPException(status_code=422, detail=problem)
    order = list(get_topology(game.map_id).powers)
    return sorted(set(powers), key=order.index)


def open_proposal(game: GameState, proposer: PowerId, powers: list[PowerId]) -> DrawProposal:
    """Put a draw on the table, accepted by its proposer."""
    proposal = DrawProposal(
        proposer=proposer,
        powers=powers,
        accepted=[proposer],
        season=game.season,
        year=game.year,
        phase=game.phase,
    )
    game.draw_proposal = proposal
    names = ", ".join(get_topology(game.map_id).power_name(p) for p in powers)
    game.turn_history.insert(0, f"{proposer} proposed a draw between {names}.")
    return proposal


def withdraw_proposal(game: GameState, power: PowerId) -> None:
    """A member declined: the proposal is off the table."""
    game.draw_proposal = None
    game.turn_history.insert(0, f"{power} declined the proposed draw.")


def drop_member(game: GameState, power: PowerId) -> None:
    """A member left or surrendered: a draw they were part of lapses."""
    proposal = active_proposal(game)
    if proposal is not None and power in proposal.powers:
        game.draw_proposal = None
        game.turn_history.insert(0, f"The proposed draw lapsed: {power} is no longer playing.")


def conclude_draw(
    game: GameState, summary: MultiplayerGameSummary | None, powers: list[PowerId]
) -> None:
    """End the game as a draw shared by `powers`. The caller records and publishes it."""
    topo = get_topology(game.map_id)
    game.draw_powers = list(powers)
    game.draw_proposal = None
    game.timer = None
    game.finalized_powers = []
    names = ", ".join(topo.power_name(p) for p in powers)
    game.turn_history.insert(0, f"Draw agreed between {names} in {turn_label(game)}.")
    game.state_revision += 1
    if summary is not None:
        summary.draw_powers = list(powers)
        summary.status = "completed"
        if not summary.completed_at:
            summary.completed_at = datetime.now(timezone.utc).isoformat()
