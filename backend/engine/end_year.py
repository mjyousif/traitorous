"""The end year: a game its host gave a last year (`GameRules.end_year`) ends when that year does.

It ends once that year's Fall turn and any retreats have resolved, so there are no builds that
winter. The country with the most supply centers wins, and countries tied for the most share a
draw. Reaching the map's victory centers first still wins outright, whatever the year.

Only a country somebody is still playing can win or share the draw, as with an agreed draw
(`engine/draws.py`): one that surrendered or has no player keeps its centers but is passed over.
If nobody is left playing, the most centers on the board decide.
"""

from collections import Counter
from collections.abc import Collection

from domain.board import PowerId
from domain.game_state import GameState
from engine.adjudicator.territory import powers_in_game, supply_center_owners
from engine.topology.registry import get_topology


def is_past_end_year(end_year: int | None, season: str, year: int, phase: str) -> bool:
    """Whether the turn a resolution leads to is one an end year leaves unplayed. Retreats always
    belong to the turn before them, so they are played."""
    if end_year is None or phase == "Retreats":
        return False
    return year > end_year or (year == end_year and season == "Winter")


def end_year_victors(game: GameState, seated: Collection[PowerId]) -> list[PowerId]:
    """Who has the most supply centers on `game`'s board, in map order: one winner, or the
    countries that share the draw. `seated` are the countries that have a player."""
    topo = get_topology(game.map_id)
    alive = powers_in_game(game.units, game.ownership, topology=topo)
    playing = [
        p for p in topo.powers if p in alive and p in seated and p not in game.surrendered_powers
    ]
    contenders = playing or [p for p in topo.powers if p in alive]
    centers = Counter(supply_center_owners(game.ownership, topology=topo).values())
    most = max((centers[p] for p in contenders), default=0)
    return [p for p in contenders if centers[p] == most]


def end_year_line(game: GameState, victors: list[PowerId]) -> str:
    """The turn history's line for a game its end year decided."""
    topo = get_topology(game.map_id)
    names = ", ".join(topo.power_name(p) for p in victors)
    reached = f"The game reached its end year, {game.rules.end_year}."
    if len(victors) == 1:
        return f"{reached} {names} wins with the most supply centers."
    return f"{reached} {names} share a draw, tied for the most supply centers."
