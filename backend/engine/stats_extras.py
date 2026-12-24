"""Facts the War Ledger pass gathers on the side: openings, moves, fought-over provinces.

`GameFactsCollector` is a `PhaseCollector`: `compute_anonymous_stats` hands it each phase with
the resolution it already computed, so these facts cost no extra adjudication. They feed the
ledger's openings and hot-province panels and a finished game's stored record.
"""

from collections import Counter
from dataclasses import dataclass, field

from domain.board import PowerId
from domain.game_state import GameState
from domain.orders import OrderType, SimulationResult
from domain.stats import OpeningPlayed, ProvinceHeat
from engine.adjudicator.translator import order_to_diplomacy_str
from engine.openings_index import canonical_orders, opening_book, opening_names
from engine.topology.board import BoardTopology

BOUNCES, CAPTURES, DISLODGEMENTS = 0, 1, 2
HOT_PROVINCES_SHOWN = 8


@dataclass
class PowerFacts:
    """One power's side facts across a game."""

    orders_total: int = 0
    orders_explicit: int = 0
    move_counts: Counter[str] = field(default_factory=Counter)
    opening_orders: list[str] = field(default_factory=list)
    fall_orders: list[str] = field(default_factory=list)
    eliminated_year: int | None = None


def move_key(season: str, order_text: str) -> str:
    """The key a move is counted under: season initial and the move, e.g. `S|A PAR - BUR`."""
    return f"{season[:1].upper()}|{order_text}"


class GameFactsCollector:
    """Collects openings, explicit moves, order counts, province heat and elimination years."""

    def __init__(self, powers: list[PowerId], start_season: str, start_year: int) -> None:
        self.powers = list(powers)
        self.start_season = start_season
        self.start_year = start_year
        self.facts: dict[PowerId, PowerFacts] = {p: PowerFacts() for p in self.powers}
        self.provinces: dict[str, list[int]] = {}
        self.movement_turns = 0
        self._saw_opening = False
        self._saw_fall = False

    def on_phase(
        self,
        snap: GameState,
        resolution: SimulationResult,
        topology: BoardTopology,
        before_sc_owners: dict[str, PowerId],
        after_sc_owners: dict[str, PowerId],
    ) -> None:
        if snap.phase == "Admin":
            return
        if snap.phase == "Movement":
            self._movement(snap, resolution, topology)
        for prov, owner in after_sc_owners.items():
            if owner is not None and before_sc_owners.get(prov) != owner:
                self._heat(prov)[CAPTURES] += 1
        self._eliminations(snap, resolution, after_sc_owners)

    def _heat(self, province: str) -> list[int]:
        return self.provinces.setdefault(province, [0, 0, 0])

    def _movement(self, snap: GameState, resolution: SimulationResult, topo: BoardTopology) -> None:
        self.movement_turns += 1
        is_first_year = snap.year == self.start_year
        if is_first_year and snap.season == self.start_season and not self._saw_opening:
            self._saw_opening = True
            for p in self.powers:
                self.facts[p].opening_orders = canonical_orders(snap, p, topo)
        elif is_first_year and snap.season == "Fall" and not self._saw_fall:
            self._saw_fall = True
            for p in self.powers:
                self.facts[p].fall_orders = canonical_orders(snap, p, topo)

        units_by_prov = {u.province: u for u in snap.units if not u.is_dislodged}
        for unit in units_by_prov.values():
            facts = self.facts.get(unit.power)
            if facts is None:
                continue
            order = snap.orders.get(unit.id)
            res = resolution.resolutions.get(unit.id)
            facts.orders_total += 1
            if order is not None and order.is_explicit:
                facts.orders_explicit += 1
                if order.order_type == OrderType.MOVE and order.target:
                    text = order_to_diplomacy_str(order, units_by_prov, topo)
                    if text:
                        facts.move_counts[move_key(snap.season, text.removesuffix(" VIA"))] += 1
            if (
                order
                and order.order_type == OrderType.MOVE
                and order.target
                and res
                and res.bounced
            ):
                self._heat(order.target)[BOUNCES] += 1
            if res and res.dislodged:
                self._heat(unit.province)[DISLODGEMENTS] += 1

    def _eliminations(
        self, snap: GameState, resolution: SimulationResult, sc_owners: dict[str, PowerId]
    ) -> None:
        holders = set(sc_owners.values()) | {u.power for u in resolution.new_units}
        for p, facts in self.facts.items():
            if facts.eliminated_year is None and p not in holders:
                facts.eliminated_year = snap.year

    def openings(self, map_id: str) -> dict[PowerId, OpeningPlayed]:
        """Each power's first-turn orders and the book openings they follow."""
        if not self._saw_opening:
            return {}
        book = opening_book(map_id)
        return {
            p: OpeningPlayed(
                orders=f.opening_orders, names=opening_names(book, p, f.opening_orders)
            )
            for p, f in self.facts.items()
        }

    def hot_provinces(self, limit: int = HOT_PROVINCES_SHOWN) -> list[ProvinceHeat]:
        """The most fought-over provinces: most bounces, captures and dislodgements together."""
        ranked = sorted(self.provinces.items(), key=lambda kv: (-sum(kv[1]), kv[0]))
        return [
            ProvinceHeat(province=prov, bounces=b, captures=c, dislodgements=d)
            for prov, (b, c, d) in ranked[:limit]
            if b + c + d > 0
        ]
