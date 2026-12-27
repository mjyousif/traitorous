"""What a phase's resolution reads back from the engine, and the results it adds to."""

from dataclasses import dataclass, field
from typing import Any

from domain.board import Unit
from domain.orders import Order, OrderResolution
from engine.topology.board import BoardTopology
from engine.topology.registry import get_topology

# A unit as the engine reports it after processing: (unit type, base province, coast).
EngineUnit = tuple[str, str, str | None]


@dataclass
class ResolutionContext:
    units: list[Unit]
    orders: dict[str, Order]
    results_for_phase: dict[str, Any]
    engine_regular_by_pwr: dict[str, list[EngineUnit]]
    engine_dislodged_by_pwr: dict[str, list[EngineUnit]]
    # (power, unit type, province) of every order the engine kept. See adjudicate_turn.
    kept_orders: set[tuple[str, str, str]]
    topology: BoardTopology | None = None
    resolutions: dict[str, OrderResolution] = field(default_factory=dict)
    summary: list[str] = field(default_factory=list)
    new_units: list[Unit] = field(default_factory=list)
    used_unit_ids: set[str] = field(default_factory=set)

    @property
    def active_topology(self) -> BoardTopology:
        return self.topology or get_topology()

    def engine_kept_order(self, u: Unit) -> bool:
        return (u.power, u.unit_type.value, u.province) in self.kept_orders

    def province_name(self, code: str | None) -> str:
        if not code:
            return ""
        return self.active_topology.province_name(code)

    def keep_unit(
        self,
        unit: Unit,
        *,
        province: str | None = None,
        coast: str | None = None,
        is_dislodged: bool = False,
    ) -> Unit:
        """Clone `unit` onto `new_units` at the resolved location and mark its id used."""
        kept = Unit(
            id=unit.id,
            power=unit.power,
            unit_type=unit.unit_type,
            province=province if province is not None else unit.province,
            coast=coast,
            is_dislodged=is_dislodged,
        )
        self.new_units.append(kept)
        self.used_unit_ids.add(unit.id)
        return kept
