"""Movement phase, one SUPPORT order: is it legal, and does it match what it supports."""

from domain.board import Unit, UnitType
from domain.issues import IssueCode, IssueSeverity
from domain.orders import Order, OrderType
from engine.reachability.sea_graph import connected_seas
from engine.topology.board import BoardTopology
from engine.topology.graph import (
    can_army_be_convoyed_theoretically,
    can_unit_move_directly,
    can_unit_support_province,
)
from engine.validator.issues import IssueCollector


def _has_convoy_route(origin: str, target: str, carriers: set[str], topo: BoardTopology) -> bool:
    """Whether fleets in the sea zones `carriers` link coast `origin` to coast `target`."""
    starts = topo.seas_by_coast.get(origin, frozenset()) & carriers
    ends = topo.seas_by_coast.get(target, frozenset()) & carriers
    return bool(starts and ends and connected_seas(starts, carriers, topology=topo) & ends)


def supported_move_problem(
    supported: Unit,
    target: str,
    supporter: Unit,
    sea_fleets: set[str],
    topo: BoardTopology,
) -> str | None:
    """Why `supported` could not move to `target` this turn, or None if it could.

    Only the board is read (where units stand), never anyone's orders, so the answer is the
    same for every viewer. An army may go by convoy through fleets on the board of any power,
    but not through the supporter: a fleet that supports cannot also convoy.
    """
    ok, reason = can_unit_move_directly(
        supported.unit_type, supported.province, supported.coast, target, None, topology=topo
    )
    if ok:
        return None
    if supported.unit_type != UnitType.ARMY or not can_army_be_convoyed_theoretically(
        supported.province, target, topology=topo
    ):
        return reason
    if _has_convoy_route(supported.province, target, sea_fleets - {supporter.province}, topo):
        return None
    if supporter.province in sea_fleets and _has_convoy_route(
        supported.province, target, sea_fleets, topo
    ):
        return (
            f"{reason} The only convoy route runs through the supporting fleet itself, "
            "which cannot support and convoy in the same turn."
        )
    return f"{reason} No chain of fleets on the board could convoy it there."


def check_support_order(
    unit: Unit,
    order: Order,
    orders: dict[str, Order],
    unit_by_prov: dict[str, Unit],
    sea_fleets: set[str],
    collector: IssueCollector,
) -> None:
    add_issue = collector.add
    p_name = collector.province_name
    pwr_name = collector.power_name
    topo = collector.topology

    if not order.aux_unit_origin or not order.target:
        add_issue(
            IssueSeverity.ERROR,
            IssueCode.ILLEGAL_SUPPORT,
            "Incomplete Support Order",
            f"{unit.unit_type.value} {p_name(unit.province)} must specify both the unit to support and its target province.",
            [unit.id],
            [unit.province],
            unit.power,
        )
        return

    if order.aux_unit_origin == unit.province:
        add_issue(
            IssueSeverity.ERROR,
            IssueCode.VOID_SUPPORT_SELF,
            "Cannot Support Self",
            f"{unit.unit_type.value} {p_name(unit.province)} cannot support itself.",
            [unit.id],
            [unit.province],
            unit.power,
        )
        return

    can_sup, sup_reason = can_unit_support_province(
        unit.unit_type, unit.province, unit.coast, order.target, topology=topo
    )
    if not can_sup:
        add_issue(
            IssueSeverity.ERROR,
            IssueCode.ILLEGAL_SUPPORT,
            f"Cannot Support Into {p_name(order.target)}",
            f"{unit.unit_type.value} {p_name(unit.province)} cannot project support into {p_name(order.target)}: {sup_reason}",
            [unit.id],
            [unit.province, order.target],
            unit.power,
        )
        return

    supported_unit = unit_by_prov.get(order.aux_unit_origin)
    if not supported_unit:
        add_issue(
            IssueSeverity.ERROR,
            IssueCode.ILLEGAL_SUPPORT,
            f"No Unit in {p_name(order.aux_unit_origin)}",
            f"{unit.unit_type.value} {p_name(unit.province)} is supporting a unit in {p_name(order.aux_unit_origin)}, "
            f"but no unit is there, so the support is void.",
            [unit.id],
            [unit.province, order.aux_unit_origin, order.target],
            unit.power,
        )
        return

    is_support_hold = order.aux_unit_origin == order.target
    if not is_support_hold:
        problem = supported_move_problem(supported_unit, order.target, unit, sea_fleets, topo)
        if problem:
            add_issue(
                IssueSeverity.ERROR,
                IssueCode.ILLEGAL_SUPPORT,
                f"Supported Unit Cannot Reach {p_name(order.target)}",
                f"{unit.unit_type.value} {p_name(unit.province)} is supporting {supported_unit.unit_type.value} {p_name(supported_unit.province)} → {p_name(order.target)}, "
                f"a move it cannot make, so the support is void. {problem}",
                [unit.id],
                [unit.province, supported_unit.province, order.target],
                unit.power,
            )
            return

    if supported_unit.power != unit.power:
        target_desc = "holding in place" if is_support_hold else f"moving to {p_name(order.target)}"
        sup_pwr_name = pwr_name(supported_unit.power)
        add_issue(
            IssueSeverity.INFO,
            IssueCode.UNMATCHED_SUPPORT,
            f"Foreign Support for {sup_pwr_name} in {p_name(supported_unit.province)}",
            f"{unit.unit_type.value} {p_name(unit.province)} is supporting foreign {sup_pwr_name} {supported_unit.unit_type.value} in {p_name(supported_unit.province)} {target_desc}. "
            f"This support will only take effect if {sup_pwr_name} orders it.",
            [unit.id],
            [unit.province, supported_unit.province, order.target],
            unit.power,
        )
    else:
        supported_order = orders.get(supported_unit.id)

        if is_support_hold:
            # Supporting unit to HOLD in place
            if supported_order and supported_order.order_type == OrderType.MOVE:
                add_issue(
                    IssueSeverity.WARNING,
                    IssueCode.UNMATCHED_SUPPORT,
                    f"Unmatched Support Hold for {p_name(supported_unit.province)}",
                    f"{unit.unit_type.value} {p_name(unit.province)} is ordered to support {supported_unit.unit_type.value} {p_name(supported_unit.province)} holding in place, "
                    f"but {p_name(supported_unit.province)} is ordered to MOVE to {p_name(supported_order.target)}.",
                    [unit.id, supported_unit.id],
                    [unit.province, supported_unit.province],
                    unit.power,
                )
        else:
            # Supporting unit to MOVE from aux_unit_origin -> target
            if (
                not supported_order
                or supported_order.order_type != OrderType.MOVE
                or supported_order.target != order.target
            ):
                actual_desc = "holding in place"
                if supported_order and supported_order.order_type == OrderType.MOVE:
                    actual_desc = f"moving to {p_name(supported_order.target)}"
                elif supported_order and supported_order.order_type == OrderType.SUPPORT:
                    actual_desc = "giving support elsewhere"
                elif supported_order and supported_order.order_type == OrderType.CONVOY:
                    actual_desc = "convoying"

                add_issue(
                    IssueSeverity.WARNING,
                    IssueCode.UNMATCHED_SUPPORT,
                    f"Unmatched Support for {p_name(supported_unit.province)} → {p_name(order.target)}",
                    f"{unit.unit_type.value} {p_name(unit.province)} is supporting {supported_unit.unit_type.value} {p_name(supported_unit.province)} → {p_name(order.target)}, "
                    f"but {p_name(supported_unit.province)} is currently {actual_desc}.",
                    [unit.id, supported_unit.id],
                    [unit.province, supported_unit.province, order.target],
                    unit.power,
                )

    # Check Friendly Fire: supporting an attack on a province occupied by your own unit.
    # A support to hold (aux_unit_origin == target) attacks nothing, so it never counts.
    occupant = unit_by_prov.get(order.target)
    if not is_support_hold and occupant and occupant.power == unit.power:
        occ_order = orders.get(occupant.id)
        if not occ_order or occ_order.order_type != OrderType.MOVE:
            add_issue(
                IssueSeverity.WARNING,
                IssueCode.FRIENDLY_FIRE,
                f"Supporting Attack on Own Unit in {p_name(order.target)}",
                f"{unit.unit_type.value} {p_name(unit.province)} is supporting an attack into {p_name(order.target)}, "
                f"which is occupied by your own {occupant.unit_type.value} {p_name(occupant.province)}!",
                [unit.id, occupant.id],
                [unit.province, order.target],
                unit.power,
            )
