"""Movement rules over the map: who can move, support or be convoyed where, coasts included."""

from collections import deque

from domain.board import (
    ProvinceInfo,
    ProvinceType,
    UnitType,
    format_location,
    split_province_code,
)
from engine.topology.board import BoardTopology
from engine.topology.registry import get_topology


def fleet_adjacent_entries(prov: ProvinceInfo, coast: str | None) -> list[str]:
    """Raw adjacent entries (`'SPA/NC'`, `'ENG'`, ...) reachable by a fleet at `(prov, coast)`.

    When a fleet sits on a split-coast province with no coast set, flattens all coasts' entries.
    """
    coast_key = coast or ""
    if prov.coasts and not coast_key:
        return [entry for coast_list in prov.fleet_adj.values() for entry in coast_list]
    return list(prov.fleet_adj.get(coast_key, []))


def can_unit_move_directly(
    unit_type: UnitType,
    origin: str,
    origin_coast: str | None,
    target: str,
    target_coast: str | None = None,
    topology: BoardTopology | None = None,
) -> tuple[bool, str]:
    """Check if a unit at origin (with optional coast) can move directly to target (without convoy)."""
    provinces = (topology or get_topology()).provinces
    if origin not in provinces:
        return False, f"Unknown origin province '{origin}'."
    if target not in provinces:
        return False, f"Unknown target province '{target}'."
    if origin == target:
        return False, "Move target cannot be the same as origin (use HOLD instead)."

    orig_prov = provinces[origin]
    targ_prov = provinces[target]

    if targ_prov.type == ProvinceType.IMPASSABLE:
        return False, f"{targ_prov.name} is impassable."

    if unit_type == UnitType.ARMY:
        if targ_prov.type == ProvinceType.SEA:
            return False, f"Army in {orig_prov.name} cannot enter sea zone {targ_prov.name}."
        if target in orig_prov.army_adj:
            return True, ""
        return False, f"Army in {orig_prov.name} is not adjacent to {targ_prov.name}."

    # Fleet logic
    if targ_prov.type == ProvinceType.LAND:
        return False, f"Fleet in {orig_prov.name} cannot move inland to {targ_prov.name}."

    possible_targets = fleet_adjacent_entries(orig_prov, origin_coast)
    matching_entries = [
        entry for entry in possible_targets if split_province_code(entry)[0] == target
    ]
    if not matching_entries:
        coast_label = f" ({origin_coast})" if origin_coast else ""
        return False, f"Fleet in {orig_prov.name}{coast_label} cannot move to {targ_prov.name}."

    if targ_prov.coasts and target_coast:
        expected = format_location(target, target_coast)
        if expected not in matching_entries:
            return (
                False,
                f"Fleet in {orig_prov.name} cannot reach {targ_prov.name} ({target_coast}).",
            )

    return True, ""


def can_unit_support_province(
    unit_type: UnitType,
    origin: str,
    origin_coast: str | None,
    target_province: str,
    topology: BoardTopology | None = None,
) -> tuple[bool, str]:
    """
    A unit can support an action in target_province if it could move into target_province directly
    (ignoring which coast of target_province a fleet would land on).
    """
    return can_unit_move_directly(
        unit_type, origin, origin_coast, target_province, None, topology=topology
    )


def can_army_be_convoyed_theoretically(
    origin: str,
    target: str,
    topology: BoardTopology | None = None,
) -> bool:
    """Check if both origin and target are coastal provinces linked by a chain of sea zones."""
    topo = topology or get_topology()
    if origin == target:
        return False
    starts = topo.seas_by_coast.get(origin)
    ends = topo.seas_by_coast.get(target)
    if not starts or not ends:
        return False
    if starts & ends:
        return True
    seen = set(starts)
    queue = deque(starts)
    while queue:
        for nxt in topo.sea_neighbors.get(queue.popleft(), ()):
            if nxt in ends:
                return True
            if nxt not in seen:
                seen.add(nxt)
                queue.append(nxt)
    return False
