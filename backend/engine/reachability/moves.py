"""Where a unit can step to: its adjacent moves, or in a retreat phase its legal retreats."""

from typing import Any

from domain.board import Unit, UnitType
from engine.topology.board import BoardTopology
from engine.topology.graph import fleet_adjacent_entries
from engine.topology.registry import get_topology


def _dedupe(entries: list[str]) -> list[str]:
    return list(dict.fromkeys(entries))


def direct_move_codes(unit: Unit, topology: BoardTopology | None = None) -> list[str]:
    """
    Adjacent provinces in map order. A fleet's entry onto a split coast keeps its coast
    ("SPA/NC"), exactly as the topology lists it.
    """
    provinces = (topology or get_topology()).provinces
    origin = provinces.get(unit.province)
    if not origin:
        return []
    if unit.unit_type == UnitType.ARMY:
        return _dedupe(list(origin.army_adj))
    return _dedupe(fleet_adjacent_entries(origin, unit.coast))


def retreat_codes(unit: Unit, retreats: dict[str, Any] | None) -> list[str]:
    """The retreats the adjudicator allows a dislodged unit, keyed as `A PAR` or `F SPA/NC`."""
    if not unit.is_dislodged or not retreats:
        return []
    by_unit = retreats.get(unit.power) or {}
    base_key = f"{unit.unit_type.value} {unit.province}"
    raw = by_unit.get(unit.engine_key)
    if raw is None:
        raw = by_unit.get(base_key)
    return _dedupe([str(code).upper() for code in (raw or ())])
