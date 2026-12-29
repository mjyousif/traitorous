"""Winter adjustment checks: builds and disbands against what each power owes."""

from typing import Any

from domain.board import Unit
from domain.issues import IssueCode, IssueSeverity
from domain.orders import Order, OrderType
from engine.adjustments import adjustment_allowance, build_slot_id, select_build_orders
from engine.validator.issues import IssueCollector


def validate_adjustments(
    units: list[Unit],
    orders: dict[str, Order],
    builds: dict[str, Any] | None,
    include_unassigned_warnings: bool,
    collector: IssueCollector,
    setup: bool = False,
) -> None:
    """In a Setup turn (`setup`, #293) a build left undecided gets the map's usual unit."""
    add_issue = collector.add

    unit_ids = {u.id for u in units}
    powers = list(
        dict.fromkeys(
            [str(p) for p in (builds or {})]
            + [u.power for u in units]
            + [o.power for o in orders.values()]
        )
    )

    for pwr in powers:
        allowance = adjustment_allowance(builds, pwr)
        p_label = collector.power_name(pwr)
        pwr_units = [u for u in units if u.power == pwr]

        needed_disbands = allowance.disbands_needed
        disbanding_units = [
            u
            for u in pwr_units
            if orders.get(u.id) and orders[u.id].order_type == OrderType.DISBAND
        ]
        if len(disbanding_units) > needed_disbands:
            add_issue(
                IssueSeverity.ERROR,
                IssueCode.EXCESS_ADJUSTMENTS,
                f"Too Many Disbands ({len(disbanding_units)}/{needed_disbands})",
                f"{p_label} may disband at most {needed_disbands} unit{'s' if needed_disbands != 1 else ''}, but {len(disbanding_units)} are ordered to disband.",
                [u.id for u in disbanding_units],
                [u.province for u in disbanding_units],
                pwr,
            )
        elif needed_disbands and len(disbanding_units) < needed_disbands:
            rem = needed_disbands - len(disbanding_units)
            add_issue(
                IssueSeverity.WARNING,
                IssueCode.UNASSIGNED_UNIT,
                f"Select {rem} More Unit{'s' if rem > 1 else ''} to Disband",
                f"{p_label} has {len(pwr_units)} units but fewer supply centers and must disband {needed_disbands} unit{'s' if needed_disbands != 1 else ''} ({len(disbanding_units)}/{needed_disbands} selected). If you don't choose, the game disbands the units farthest from home.",
                [u.id for u in pwr_units],
                [u.province for u in pwr_units],
                pwr,
            )

        max_builds = allowance.max_builds
        chosen_build_orders = select_build_orders(unit_ids, orders, pwr, allowance.homes)
        if len(chosen_build_orders) > max_builds:
            add_issue(
                IssueSeverity.ERROR,
                IssueCode.EXCESS_ADJUSTMENTS,
                f"Too Many Builds ({len(chosen_build_orders)}/{max_builds})",
                f"{p_label} may build at most {max_builds} unit{'s' if max_builds != 1 else ''}, but {len(chosen_build_orders)} builds are ordered.",
                [o.unit_id for o in chosen_build_orders],
                [o.origin for o in chosen_build_orders],
                pwr,
            )
        elif max_builds and include_unassigned_warnings:
            slots = max_builds
            chosen = [
                h
                for h in allowance.homes
                if (slot := orders.get(build_slot_id(pwr, h))) is not None
                and slot.order_type == OrderType.BUILD
            ]
            undecided = [
                h
                for h in allowance.homes
                if (slot := orders.get(build_slot_id(pwr, h))) is not None
                and slot.order_type == OrderType.WAIVE
                and not slot.is_explicit
            ]
            # A center waived on purpose is decided, so it is never one of the unused builds (#985).
            unused = min(slots - len(chosen), len(undecided))
            if unused > 0:
                add_issue(
                    IssueSeverity.WARNING,
                    IssueCode.UNASSIGNED_UNIT,
                    f"{unused} Unused Build{'s' if unused > 1 else ''}",
                    f"{p_label} may build {slots} unit{'s' if slots > 1 else ''} ({len(chosen)}/{slots} chosen). "
                    + (
                        "Centers left unpicked get their usual starting unit."
                        if setup
                        else "Builds not ordered are waived."
                    ),
                    [build_slot_id(pwr, h) for h in undecided],
                    undecided,
                    pwr,
                )
