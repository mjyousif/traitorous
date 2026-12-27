"""Movement phase, per unit: is each order legal, and is it a likely blunder."""

from domain.board import ProvinceType, Unit, UnitType
from domain.issues import IssueCode, IssueSeverity
from domain.orders import Order, OrderType
from engine.reachability.sea_graph import (
    has_sea_path_through,
    has_simple_sea_path_through,
    has_stationed_convoy_path,
    has_theoretical_convoy_path,
    stationed_sea_fleets,
)
from engine.topology.graph import (
    can_army_be_convoyed_theoretically,
    can_unit_move_directly,
    split_province_code,
)
from engine.validator.convoys import has_active_convoy_chain, has_potential_convoy_chain
from engine.validator.issues import IssueCollector
from engine.validator.supports import check_support_order


def check_unit_orders(
    units: list[Unit],
    orders: dict[str, Order],
    unit_by_prov: dict[str, Unit],
    include_unassigned_warnings: bool,
    collector: IssueCollector,
) -> None:
    add_issue = collector.add
    p_name = collector.province_name
    pwr_name = collector.power_name
    topo = collector.topology
    provinces = topo.provinces
    sea_fleet_map = stationed_sea_fleets(units, topology=topo)
    sea_fleets = set(sea_fleet_map)

    def _check_convoy_chain(unit: Unit, target: str) -> None:
        if not has_active_convoy_chain(
            unit.province, target, units, orders, power=unit.power, topology=topo
        ):
            if has_potential_convoy_chain(
                unit.province,
                target,
                units,
                orders,
                army_power=unit.power,
                topology=topo,
            ):
                add_issue(
                    IssueSeverity.INFO,
                    IssueCode.BROKEN_CONVOY,
                    f"Foreign Convoy Required to {p_name(target)}",
                    f"Army in {p_name(unit.province)} is ordered to {p_name(target)} across water. "
                    f"This move requires convoy orders from foreign fleet(s) to succeed.",
                    [unit.id],
                    [unit.province, target],
                    unit.power,
                )
            else:
                add_issue(
                    IssueSeverity.WARNING,
                    IssueCode.BROKEN_CONVOY,
                    f"Missing Fleet Convoy to {p_name(target)}",
                    f"Army in {p_name(unit.province)} is ordered to {p_name(target)} across water, "
                    f"but no connected Fleet chain is currently ordered to CONVOY it.",
                    [unit.id],
                    [unit.province, target],
                    unit.power,
                )

    for unit in units:
        if unit.is_dislodged:
            continue
        order = orders.get(unit.id)
        if not order:
            continue

        if include_unassigned_warnings and not order.is_explicit:
            add_issue(
                severity=IssueSeverity.WARNING,
                code=IssueCode.UNASSIGNED_UNIT,
                title=f"Unconfirmed Order in {p_name(unit.province)}",
                message=f"{unit.unit_type.value} {p_name(unit.province)} has not been given an explicit order and will default to HOLD.",
                unit_ids=[unit.id],
                provinces=[unit.province],
                power=unit.power,
            )

        if order.order_type == OrderType.HOLD:
            continue

        elif order.order_type == OrderType.MOVE:
            if not order.target or order.target not in provinces:
                add_issue(
                    IssueSeverity.ERROR,
                    IssueCode.ILLEGAL_MOVE,
                    "Missing Destination",
                    f"{unit.unit_type.value} {p_name(unit.province)} has a MOVE order without a valid destination.",
                    [unit.id],
                    [unit.province],
                    unit.power,
                )
                continue

            if order.via_convoy:
                if unit.unit_type != UnitType.ARMY:
                    add_issue(
                        IssueSeverity.ERROR,
                        IssueCode.ILLEGAL_MOVE,
                        "Invalid Convoy Order",
                        f"{unit.unit_type.value} {p_name(unit.province)} cannot move via convoy; only armies can be convoyed.",
                        [unit.id],
                        [unit.province, order.target],
                        unit.power,
                    )
                elif not can_army_be_convoyed_theoretically(
                    unit.province, order.target, topology=topo
                ) or not has_stationed_convoy_path(
                    unit.province, order.target, sea_fleets, topology=topo
                ):
                    add_issue(
                        IssueSeverity.ERROR,
                        IssueCode.ILLEGAL_MOVE,
                        f"Illegal Convoy Move to {p_name(order.target)}",
                        f"Army in {p_name(unit.province)} cannot move via convoy to {p_name(order.target)} without a connected sea-fleet path.",
                        [unit.id],
                        [unit.province, order.target],
                        unit.power,
                    )
                else:
                    _check_convoy_chain(unit, order.target)
                continue

            ok, reason = can_unit_move_directly(
                unit.unit_type,
                unit.province,
                unit.coast,
                order.target,
                order.target_coast,
                topology=topo,
            )
            if not ok:
                # Check if Army could be convoyed
                if unit.unit_type == UnitType.ARMY and can_army_be_convoyed_theoretically(
                    unit.province, order.target, topology=topo
                ):
                    _check_convoy_chain(unit, order.target)
                else:
                    add_issue(
                        IssueSeverity.ERROR,
                        IssueCode.ILLEGAL_MOVE,
                        f"Illegal Move to {p_name(order.target)}",
                        reason,
                        [unit.id],
                        [unit.province, order.target],
                        unit.power,
                    )
            else:
                # Check if fleet moves to a multi-coast province from a sea zone that touches BOTH coasts without specifying coast
                targ_prov = provinces[order.target]
                if unit.unit_type == UnitType.FLEET and targ_prov.coasts and not order.target_coast:
                    from engine.topology.graph import fleet_adjacent_entries

                    matching_coasts = [
                        coast
                        for a in fleet_adjacent_entries(provinces[unit.province], unit.coast)
                        for base, coast in (split_province_code(a),)
                        if base == order.target and coast
                    ]
                    if len(matching_coasts) > 1:
                        add_issue(
                            IssueSeverity.ERROR,
                            IssueCode.ILLEGAL_MOVE,
                            f"Ambiguous Coast for {p_name(order.target)}",
                            f"Fleet in {p_name(unit.province)} can reach multiple coasts of {p_name(order.target)} "
                            f"({', '.join(matching_coasts)}); specify which coast.",
                            [unit.id],
                            [unit.province, order.target],
                            unit.power,
                        )

        elif order.order_type == OrderType.SUPPORT:
            check_support_order(unit, order, orders, unit_by_prov, sea_fleets, collector)

        elif order.order_type == OrderType.CONVOY:
            if (
                unit.unit_type != UnitType.FLEET
                or provinces[unit.province].type != ProvinceType.SEA
            ):
                add_issue(
                    IssueSeverity.ERROR,
                    IssueCode.ILLEGAL_CONVOY,
                    f"Illegal Convoy by {p_name(unit.province)}",
                    f"Only a Fleet in a sea zone can execute a CONVOY order ({p_name(unit.province)} is {provinces[unit.province].type.value}).",
                    [unit.id],
                    [unit.province],
                    unit.power,
                )
                continue

            if not order.aux_unit_origin or not order.target:
                add_issue(
                    IssueSeverity.ERROR,
                    IssueCode.ILLEGAL_CONVOY,
                    "Incomplete Convoy Order",
                    f"Fleet in {p_name(unit.province)} must specify the Army origin and destination province.",
                    [unit.id],
                    [unit.province],
                    unit.power,
                )
                continue

            origin_prov = provinces.get(order.aux_unit_origin)
            if not origin_prov or origin_prov.type != ProvinceType.COAST:
                add_issue(
                    IssueSeverity.ERROR,
                    IssueCode.ILLEGAL_CONVOY,
                    f"Illegal Convoy Origin {p_name(order.aux_unit_origin)}",
                    f"Fleet in {p_name(unit.province)} cannot convoy an Army from {p_name(order.aux_unit_origin)} because it is not a coastal province.",
                    [unit.id],
                    [unit.province, order.aux_unit_origin],
                    unit.power,
                )
                continue

            target_prov = provinces.get(order.target)
            if not target_prov or target_prov.type != ProvinceType.COAST:
                reason = (
                    "a sea zone (water tile)"
                    if target_prov and target_prov.type == ProvinceType.SEA
                    else "not a coastal province"
                )
                add_issue(
                    IssueSeverity.ERROR,
                    IssueCode.ILLEGAL_CONVOY,
                    f"Illegal Convoy Destination {p_name(order.target)}",
                    f"Fleet in {p_name(unit.province)} cannot convoy an Army to {p_name(order.target)} because it is {reason}.",
                    [unit.id],
                    [unit.province, order.target],
                    unit.power,
                )
                continue

            if order.target == order.aux_unit_origin:
                add_issue(
                    IssueSeverity.ERROR,
                    IssueCode.ILLEGAL_CONVOY,
                    f"Illegal Convoy Destination {p_name(order.target)}",
                    f"Fleet in {p_name(unit.province)} cannot convoy an Army from {p_name(order.aux_unit_origin)} back to {p_name(order.target)}.",
                    [unit.id],
                    [unit.province, order.target],
                    unit.power,
                )
                continue

            if not has_theoretical_convoy_path(
                order.aux_unit_origin, order.target, unit.province, topology=topo
            ):
                add_issue(
                    IssueSeverity.ERROR,
                    IssueCode.ILLEGAL_CONVOY,
                    f"Illegal Convoy Route via {p_name(unit.province)}",
                    f"Fleet in {p_name(unit.province)} cannot convoy an Army from {p_name(order.aux_unit_origin)} to {p_name(order.target)} because {p_name(unit.province)} is not on any valid convoy route between them.",
                    [unit.id],
                    [unit.province, order.aux_unit_origin, order.target],
                    unit.power,
                )
                continue

            convoyed_unit = unit_by_prov.get(order.aux_unit_origin)
            if not convoyed_unit or convoyed_unit.unit_type != UnitType.ARMY:
                add_issue(
                    IssueSeverity.WARNING,
                    IssueCode.BROKEN_CONVOY,
                    f"No Army in {p_name(order.aux_unit_origin)} to Convoy",
                    f"Fleet in {p_name(unit.province)} is ordered to convoy an Army from {p_name(order.aux_unit_origin)}, but no Army is present there.",
                    [unit.id],
                    [unit.province, order.aux_unit_origin, order.target],
                    unit.power,
                )
            elif not has_sea_path_through(
                order.aux_unit_origin, order.target, unit.province, sea_fleets, topology=topo
            ):
                if has_simple_sea_path_through(
                    order.aux_unit_origin, order.target, unit.province, sea_fleets, topology=topo
                ):
                    add_issue(
                        IssueSeverity.ERROR,
                        IssueCode.ILLEGAL_CONVOY,
                        f"Non-Minimal Convoy Route via {p_name(unit.province)}",
                        f"Fleet in {p_name(unit.province)} cannot convoy A {p_name(order.aux_unit_origin)} → {p_name(order.target)} "
                        f"because a shorter convoy route already connects them without {p_name(unit.province)}.",
                        [unit.id],
                        [unit.province, order.aux_unit_origin, order.target],
                        unit.power,
                    )
                else:
                    add_issue(
                        IssueSeverity.WARNING,
                        IssueCode.BROKEN_CONVOY,
                        f"Disconnected Convoy Chain for {p_name(unit.province)}",
                        f"Fleet in {p_name(unit.province)} is ordered to convoy A {p_name(order.aux_unit_origin)} → {p_name(order.target)}, "
                        f"but stationed sea fleets do not form a continuous route through {p_name(unit.province)}.",
                        [unit.id],
                        [unit.province, order.aux_unit_origin, order.target],
                        unit.power,
                    )
            elif convoyed_unit.power != unit.power:
                conv_pwr_name = pwr_name(convoyed_unit.power)
                add_issue(
                    IssueSeverity.INFO,
                    IssueCode.BROKEN_CONVOY,
                    f"Foreign Convoy for {conv_pwr_name} in {p_name(convoyed_unit.province)}",
                    f"Fleet in {p_name(unit.province)} is ordered to convoy foreign {conv_pwr_name} Army in {p_name(convoyed_unit.province)} → {p_name(order.target)}. "
                    f"This convoy will only take effect if {conv_pwr_name} orders the Army to move to {p_name(order.target)}.",
                    [unit.id],
                    [unit.province, convoyed_unit.province, order.target],
                    unit.power,
                )
            else:
                conv_order = orders.get(convoyed_unit.id)
                if (
                    not conv_order
                    or conv_order.order_type != OrderType.MOVE
                    or conv_order.target != order.target
                ):
                    add_issue(
                        IssueSeverity.WARNING,
                        IssueCode.BROKEN_CONVOY,
                        f"Unmatched Convoy for Army {p_name(convoyed_unit.province)}",
                        f"Fleet in {p_name(unit.province)} is ordered to convoy A {p_name(convoyed_unit.province)} → {p_name(order.target)}, "
                        f"but A {p_name(convoyed_unit.province)} is not ordered to move to {p_name(order.target)}.",
                        [unit.id],
                        [unit.province, convoyed_unit.province, order.target],
                        unit.power,
                    )
                elif not has_active_convoy_chain(
                    order.aux_unit_origin,
                    order.target,
                    units,
                    orders,
                    power=unit.power,
                    topology=topo,
                ):
                    friendly_seas = {
                        prov for prov, flt in sea_fleet_map.items() if flt.power == unit.power
                    }
                    if has_sea_path_through(
                        order.aux_unit_origin,
                        order.target,
                        unit.province,
                        friendly_seas,
                        topology=topo,
                    ):
                        add_issue(
                            IssueSeverity.WARNING,
                            IssueCode.BROKEN_CONVOY,
                            f"Incomplete Convoy Chain to {p_name(order.target)}",
                            f"Fleet in {p_name(unit.province)} is ordered to convoy A {p_name(convoyed_unit.province)} → {p_name(order.target)}, "
                            f"but another Fleet along the sea chain is not yet ordered to convoy.",
                            [unit.id],
                            [unit.province, convoyed_unit.province, order.target],
                            unit.power,
                        )
                    else:
                        add_issue(
                            IssueSeverity.INFO,
                            IssueCode.BROKEN_CONVOY,
                            f"Foreign Convoy Link Required to {p_name(order.target)}",
                            f"Fleet in {p_name(unit.province)} is relaying A {p_name(convoyed_unit.province)} → {p_name(order.target)} "
                            f"across a sea route that depends on a foreign Fleet also ordering CONVOY.",
                            [unit.id],
                            [unit.province, convoyed_unit.province, order.target],
                            unit.power,
                        )
