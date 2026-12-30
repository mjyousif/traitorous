"""Retreat phases: reading back where each dislodged unit went."""

from domain.board import Unit
from domain.orders import OrderResolution, OrderType
from engine.adjudicator.context import ResolutionContext


def resolve_retreats(ctx: ResolutionContext) -> None:
    resolutions, summary, new_units = ctx.resolutions, ctx.summary, ctx.new_units
    p_name_fn = ctx.province_name

    for u in ctx.units:
        if not u.is_dislodged:
            new_units.append(u.model_copy())
            resolutions[u.id] = OrderResolution(
                unit_id=u.id,
                origin=u.province,
                order_type=OrderType.HOLD,
                succeeded=True,
                reason="Held position during retreats phase.",
            )
            continue

        ord_obj = ctx.orders.get(u.id)
        if not ord_obj or ord_obj.order_type != OrderType.RETREAT or not ord_obj.target:
            summary.append(
                f"[{u.power}] Dislodged {u.unit_type.value} {p_name_fn(u.province)} was disbanded."
            )
            resolutions[u.id] = OrderResolution(
                unit_id=u.id,
                origin=u.province,
                order_type=OrderType.DISBAND,
                succeeded=True,
                reason=f"Disbanded dislodged {u.unit_type.value} in {p_name_fn(u.province)}.",
            )
            continue

        target = ord_obj.target
        outcome = ctx.outcome_of(u)
        bounced = outcome.legal and outcome.error == "ErrBounce"
        if not outcome.destroyed:
            new_units.append(
                Unit(
                    id=u.id,
                    power=u.power,
                    unit_type=u.unit_type,
                    province=outcome.province,
                    coast=outcome.coast,
                )
            )
            reason = f"Retreated safely to {p_name_fn(target)}."
            summary.append(
                f"[{u.power}] {u.unit_type.value} {p_name_fn(u.province)} retreated to {p_name_fn(target)}."
            )
        elif bounced:
            reason = f"Retreat to {p_name_fn(target)} bounced — unit disbanded!"
            summary.append(
                f"[{u.power}] {u.unit_type.value} {p_name_fn(u.province)} bounced retreating to {p_name_fn(target)} and was disbanded."
            )
        else:
            reason = f"Invalid retreat to {p_name_fn(target)} — unit disbanded!"
            summary.append(
                f"[{u.power}] {u.unit_type.value} {p_name_fn(u.province)} failed to retreat and was disbanded."
            )
        resolutions[u.id] = OrderResolution(
            unit_id=u.id,
            origin=u.province,
            order_type=OrderType.RETREAT,
            target=target,
            succeeded=not outcome.destroyed,
            bounced=bounced,
            reason=reason,
        )
