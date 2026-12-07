"""Draws: every power still in the game may agree to end it together.

A draw is unanimous (#613). Any seated power may propose one, and it is shared by every power
still in the game: seated, not surrendered, and holding a supply centre or a unit. A power that
has surrendered, been eliminated or has no player has no vote and loses. The proposal is public.
Each member accepts or declines; one decline withdraws it. When every member has accepted, the
game ends as a draw shared by them. A proposal holds for the turn it was made in and lapses when
that phase resolves, and it is checked again when the last member accepts, so a draw whose table
has since changed (a member gone, a new player seated) cannot end the game.
"""

from datetime import datetime, timezone

from domain.board import PowerId
from domain.game_state import DrawProposal, GameState, MultiplayerGameSummary
from engine.adjudicator.territory import supply_center_owners
from engine.game_over import is_game_over
from engine.order_utils import turn_label
from engine.topology.registry import get_topology


def remaining_powers(game: GameState, summary: MultiplayerGameSummary) -> list[PowerId]:
    """The powers with a vote on a draw, in map order: seated, not surrendered, and still in the
    game (holding a supply centre or a unit)."""
    topo = get_topology(game.map_id)
    in_game = {u.power for u in game.units} | set(
        supply_center_owners(game.ownership, topology=topo).values()
    )
    seated = {
        part.power
        for part in summary.participants.values()
        if not part.surrendered and part.power not in game.surrendered_powers
    }
    return [p for p in topo.powers if p in seated and p in in_game]


def _same_turn(proposal: DrawProposal, game: GameState) -> bool:
    return (proposal.season, proposal.year, proposal.phase) == (game.season, game.year, game.phase)


def active_proposal(game: GameState) -> DrawProposal | None:
    """The draw on the table for the turn being played, if any (one from an earlier turn has
    lapsed, for instance after a rollback)."""
    proposal = game.draw_proposal
    if proposal is None or is_game_over(game) or not _same_turn(proposal, game):
        return None
    return proposal


def draw_problem(
    game: GameState, summary: MultiplayerGameSummary, powers: list[PowerId]
) -> str | None:
    """Why `powers` cannot share a draw right now, or None if they can: a draw must be shared by
    exactly the powers still in the game, and there must be at least two of them."""
    topo = get_topology(game.map_id)
    for power in powers:
        if power not in topo.power_set:
            return f"{power} is not a power on this map."
    remaining = remaining_powers(game, summary)
    if len(remaining) < 2:
        return "A draw needs at least two powers still in the game."
    left_out = [p for p in remaining if p not in powers]
    if left_out:
        names = ", ".join(topo.power_name(p) for p in left_out)
        return f"A draw needs every power still in the game to agree; {names} would be left out."
    outside = [p for p in dict.fromkeys(powers) if p not in remaining]
    if outside:
        names = ", ".join(topo.power_name(p) for p in outside)
        return f"{names} is no longer in the game and cannot share a draw."
    return None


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
