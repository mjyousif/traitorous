"""Winter adjustments: builds, disbands and waivers, including civil disorder disbands."""

from collections.abc import Mapping
from typing import Any

from domain.board import Unit
from domain.orders import Order, OrderResolution, OrderType
from engine.adjudicator.context import ResolutionContext
from engine.adjustments import (
    adjustment_allowance,
    build_slot_id,
    select_build_orders,
    select_disband_orders,
    sort_by_pick_priority,
)


def counted_adjustments(
    units: list[Unit], orders: dict[str, Order], builds: Mapping[str, Any]
) -> list[Order]:
    """The builds and disbands that count: as many as each power owes, latest picks first."""
    unit_ids = {u.id for u in units}
    counted: list[Order] = []
    for power in builds:
        allowance = adjustment_allowance(builds, power)
        if allowance.disbands_needed:
            picked = select_disband_orders(units, orders, power)
            counted += sort_by_pick_priority(picked)[: allowance.disbands_needed]
        elif allowance.max_builds:
            picked = select_build_orders(
                unit_ids, orders, power, allowance.homes, require_in_homes=True
            )
            counted += sort_by_pick_priority(picked)[: allowance.max_builds]
    return counted


def resolve_adjustments(ctx: ResolutionContext) -> None:
    resolutions, summary, new_units = ctx.resolutions, ctx.summary, ctx.new_units
    p_name_fn = ctx.province_name

    for u in ctx.units:
        ord_obj = ctx.orders.get(u.id)
        if not ctx.outcome_of(u).destroyed:
            new_units.append(u.model_copy(update={"is_dislodged": False}))
            resolutions[u.id] = OrderResolution(
                unit_id=u.id,
                origin=u.province,
                order_type=OrderType.HOLD,
                succeeded=True,
                reason=f"Retained {u.unit_type.value} in {p_name_fn(u.province)}.",
            )
            continue
        # Unit was disbanded (either explicitly or via Civil Disorder distance rules)
        was_explicit_disband = bool(ord_obj and ord_obj.order_type == OrderType.DISBAND)
        reason = (
            f"Disbanded {u.unit_type.value} in {p_name_fn(u.province)}."
            if was_explicit_disband
            else f"Auto-disbanded {u.unit_type.value} in {p_name_fn(u.province)} (civil disorder deficit)."
        )
        summary.append(f"[{u.power}] Disbanded {u.unit_type.value} {p_name_fn(u.province)}.")
        resolutions[u.id] = OrderResolution(
            unit_id=u.id,
            origin=u.province,
            order_type=OrderType.DISBAND,
            succeeded=True,
            reason=reason,
        )

    used_unit_ids = {u.id for u in new_units}
    for built in ctx.outcome.built:
        base_uid = f"{built.power[:3]}_{built.unit_type.value}_{built.province}"
        new_uid = base_uid
        suffix = 2
        while new_uid in used_unit_ids:
            new_uid = f"{base_uid}_{suffix}"
            suffix += 1
        used_unit_ids.add(new_uid)
        new_units.append(built.model_copy(update={"id": new_uid}))

        name = "Army" if built.unit_type.value == "A" else "Fleet"
        coast_label = f" ({built.coast})" if built.coast else ""
        text = f"Built {name} in {p_name_fn(built.province)}{coast_label}."
        summary.append(f"[{built.power}] {text}")
        slot_id = build_slot_id(built.power, built.province)
        resolutions[slot_id] = OrderResolution(
            unit_id=slot_id,
            origin=built.province,
            order_type=OrderType.BUILD,
            target=built.province,
            succeeded=True,
            reason=text,
        )

    # Also record resolutions for waived builds
    for ord_key, ord_obj in ctx.orders.items():
        if ord_key.startswith("BUILD_") and ord_key not in resolutions:
            if ord_obj.order_type == OrderType.WAIVE:
                resolutions[ord_key] = OrderResolution(
                    unit_id=ord_key,
                    origin=ord_obj.origin,
                    order_type=OrderType.WAIVE,
                    succeeded=True,
                    reason=f"Waived build in {p_name_fn(ord_obj.origin)}.",
                )
