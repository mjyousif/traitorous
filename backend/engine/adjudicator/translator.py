"""Translate between this app's orders and phase names and the `diplomacy` engine's strings."""

from domain.board import Unit
from domain.orders import Order, OrderType
from engine.topology.board import BoardTopology
from engine.topology.registry import get_topology


def to_diplomacy_phase_code(season: str, year: int, phase: str) -> str:
    s_abbr = season[0].upper()  # 'S', 'F', 'W'
    p_lower = phase.lower()
    if "retreat" in p_lower:
        p_abbr = "R"
    elif "adjust" in p_lower or "build" in p_lower:
        p_abbr = "A"
    else:
        p_abbr = "M"
    return f"{s_abbr}{year:04d}{p_abbr}"


def parse_diplomacy_phase(phase_str: str, default_year: int = 1901) -> tuple[str, int, str]:
    parts = phase_str.strip().split()
    if len(parts) >= 3:
        season = parts[0].capitalize()
        try:
            year = int(parts[1])
        except ValueError:
            year = default_year
        phase = parts[2].capitalize()
        return season, year, phase
    return "Spring", default_year, "Movement"


def order_to_diplomacy_str(
    order: Order,
    units_by_prov: dict[str, Unit],
    topology: BoardTopology | None = None,
) -> str | None:
    """Translate an order for the engine, or return None if it is incomplete and cannot be."""
    u_type = order.unit_type.value if hasattr(order.unit_type, "value") else str(order.unit_type)
    orig = f"{order.origin}/{order.origin_coast}" if order.origin_coast else order.origin

    if order.order_type == OrderType.HOLD:
        return f"{u_type} {orig} H"
    elif order.order_type == OrderType.MOVE:
        if not order.target:
            return None
        dest = f"{order.target}/{order.target_coast}" if order.target_coast else order.target
        if order.via_convoy:
            return f"{u_type} {orig} - {dest} VIA"
        return f"{u_type} {orig} - {dest}"
    elif order.order_type == OrderType.SUPPORT:
        # A support to hold names the supported unit's own province as its target. A draft with
        # no target is incomplete and the unit holds, never a support to hold (#771).
        if not order.aux_unit_origin or not order.target:
            return None
        aux_prov = order.aux_unit_origin
        aux_unit = units_by_prov.get(aux_prov)
        aux_type = (
            aux_unit.unit_type.value if (aux_unit and hasattr(aux_unit.unit_type, "value")) else "A"
        )
        aux_orig = f"{aux_prov}/{aux_unit.coast}" if (aux_unit and aux_unit.coast) else aux_prov
        target_prov = order.target
        if target_prov == aux_prov:
            return f"{u_type} {orig} S {aux_type} {aux_orig}"
        return f"{u_type} {orig} S {aux_type} {aux_orig} - {target_prov}"
    elif order.order_type == OrderType.CONVOY:
        if not order.aux_unit_origin or not order.target:
            return None
        aux_prov = order.aux_unit_origin
        aux_unit = units_by_prov.get(aux_prov)
        aux_type = (
            aux_unit.unit_type.value if (aux_unit and hasattr(aux_unit.unit_type, "value")) else "A"
        )
        return f"{u_type} {orig} C {aux_type} {aux_prov} - {order.target}"
    elif order.order_type == OrderType.BUILD:
        if u_type == "A":
            return f"A {order.origin} B"
        provinces = (topology or get_topology()).provinces
        prov_info = provinces.get(order.origin)
        # No default coast: a build that names none is voided, never placed on a guessed coast.
        coast = order.origin_coast or order.target_coast
        loc = (
            f"{order.origin}/{coast}"
            if (prov_info and prov_info.coasts and coast)
            else order.origin
        )
        return f"F {loc} B"
    elif order.order_type == OrderType.DISBAND:
        return f"{u_type} {orig} D"
    elif order.order_type == OrderType.RETREAT:
        if not order.target:
            return f"{u_type} {orig} D"
        dest = f"{order.target}/{order.target_coast}" if order.target_coast else order.target
        return f"{u_type} {orig} R {dest}"
    elif order.order_type == OrderType.WAIVE:
        return "WAIVE"
    return None
