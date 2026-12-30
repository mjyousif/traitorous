"""Movement phases: reading back what happened to each unit."""

from collections import Counter

from domain.board import Unit
from domain.orders import Order, OrderResolution, OrderType
from engine.adjudicator.context import ResolutionContext

# godip's names for an order that failed.
_BOUNCE = "ErrBounce"
_NO_CONVOY = "ErrMissingConvoyPath"
_SUPPORT_BROKEN = "ErrSupportBroken"


def _void_reason(ctx: ResolutionContext, u: Unit, order: Order) -> str:
    """Why a support or convoy came to nothing: the other unit did something else, or it would
    have dislodged a unit of the same power."""
    other = ctx.province_name(order.aux_unit_origin)
    destination = ctx.province_name(order.target)
    if order.order_type == OrderType.CONVOY:
        return f"Convoy void: the army in {other} did not move to {destination}."
    if not ctx.outcome_of(u).error:
        power = ctx.topology.power_name(u.power)
        return f"Support void: {power} cannot help dislodge its own unit in {destination}."
    if order.aux_unit_origin == order.target:
        return f"Support void: {other} did not hold."
    return f"Support void: {other} did not move to {destination}."


def _supports_given(ctx: ResolutionContext) -> Counter[tuple[str, str]]:
    """Supports that counted, by where the supported unit stood and where it was going. A support
    to hold has the same province in both."""
    given: Counter[tuple[str, str]] = Counter()
    for u in ctx.units:
        order = ctx.orders.get(u.id)
        if u.is_dislodged or not order or order.order_type != OrderType.SUPPORT:
            continue
        outcome = ctx.outcome_of(u)
        if outcome.legal and not (outcome.error or outcome.void or outcome.dislodged):
            given[(order.aux_unit_origin or "", order.target or "")] += 1
    return given


def resolve_movement(ctx: ResolutionContext) -> None:
    resolutions, summary, new_units = ctx.resolutions, ctx.summary, ctx.new_units
    p_name_fn = ctx.province_name
    supports = _supports_given(ctx)

    for u in ctx.units:
        if u.is_dislodged:
            continue
        ord_obj = ctx.orders.get(u.id)
        outcome = ctx.outcome_of(u)
        otype = ord_obj.order_type if ord_obj else OrderType.HOLD
        target = ord_obj.target if ord_obj else None

        rejected = not outcome.legal
        bounced = not rejected and outcome.error == _BOUNCE
        cut = outcome.error == _SUPPORT_BROKEN
        dislodged = outcome.dislodged
        dislodged_by = outcome.dislodged_by
        attacked_from = f" by the attack from {p_name_fn(dislodged_by)}" if dislodged_by else ""

        attack_strength = 1
        defense_strength = 1

        if rejected:
            defense_strength = 1 + supports[(u.province, u.province)]
            reason = f"Illegal {otype.value} order rejected; unit held in {p_name_fn(u.province)}."
            summary.append(
                f"[{u.power}] {u.unit_type.value} {p_name_fn(u.province)} held: illegal {otype.value} order rejected."
            )
            if dislodged:
                reason += " Dislodged by superior force."
                summary.append(
                    f"[{u.power}] {u.unit_type.value} {p_name_fn(u.province)} dislodged."
                )
        elif otype == OrderType.MOVE and target:
            attack_strength = 1 + supports[(u.province, target)]
            if outcome.error == _NO_CONVOY:
                reason = f"Convoy path missing or disrupted moving to {p_name_fn(target)}."
                summary.append(
                    f"[{u.power}] {u.unit_type.value} {p_name_fn(u.province)} failed to move to {p_name_fn(target)} (no convoy)."
                )
            elif bounced:
                reason = f"Bounced attempting to move to {p_name_fn(target)} (strength {attack_strength})."
                summary.append(
                    f"[{u.power}] {u.unit_type.value} {p_name_fn(u.province)} bounced moving to {p_name_fn(target)}."
                )
            else:
                reason = f"Advanced to {p_name_fn(target)} with strength {attack_strength}."
                summary.append(
                    f"[{u.power}] {u.unit_type.value} {p_name_fn(u.province)} -> {p_name_fn(target)} succeeded."
                )
            if dislodged:
                reason += f" Dislodged{attacked_from}!"
                summary.append(
                    f"[{u.power}] {u.unit_type.value} {p_name_fn(u.province)} was dislodged!"
                )
        elif otype == OrderType.SUPPORT and ord_obj:
            if outcome.void:
                reason = _void_reason(ctx, u, ord_obj)
                if dislodged:
                    reason += f" Dislodged{attacked_from}."
                    summary.append(
                        f"[{u.power}] {u.unit_type.value} {p_name_fn(u.province)} dislodged."
                    )
            elif dislodged:
                reason = f"Dislodged{attacked_from}! Support broken."
                summary.append(
                    f"[{u.power}] {u.unit_type.value} {p_name_fn(u.province)} dislodged."
                )
            elif cut:
                reason = "Support cut by enemy attack!"
                summary.append(
                    f"[{u.power}] {u.unit_type.value} {p_name_fn(u.province)} support cut."
                )
            else:
                reason = "Support held unbroken."
        elif otype == OrderType.CONVOY and ord_obj:
            if outcome.void:
                reason = _void_reason(ctx, u, ord_obj)
                if dislodged:
                    reason += f" Dislodged{attacked_from}."
                    summary.append(f"[{u.power}] Fleet {p_name_fn(u.province)} dislodged.")
            elif outcome.error:
                reason = "Convoy disrupted by fleet dislodgement."
                summary.append(f"[{u.power}] Fleet {p_name_fn(u.province)} convoy disrupted.")
            else:
                reason = "Convoy route maintained."
        else:
            defense_strength = 1 + supports[(u.province, u.province)]
            if dislodged:
                reason = f"Dislodged by superior force (defense {defense_strength})."
                summary.append(
                    f"[{u.power}] {u.unit_type.value} {p_name_fn(u.province)} dislodged."
                )
            else:
                reason = f"Held position (defense strength {defense_strength})."

        if outcome.destroyed:
            reason += " (No valid retreat — unit destroyed!)"
            summary.append(
                f"[{u.power}] {u.unit_type.value} {p_name_fn(u.province)} had no valid retreat and was destroyed."
            )
        else:
            new_units.append(
                Unit(
                    id=u.id,
                    power=u.power,
                    unit_type=u.unit_type,
                    province=outcome.province,
                    coast=outcome.coast,
                    is_dislodged=dislodged,
                )
            )
        resolutions[u.id] = OrderResolution(
            unit_id=u.id,
            origin=u.province,
            order_type=otype,
            target=target,
            succeeded=not (rejected or outcome.error or outcome.void or dislodged),
            bounced=bounced,
            cut=cut,
            dislodged=dislodged,
            attack_strength=attack_strength,
            defense_strength=defense_strength,
            reason=reason,
            dislodged_by=dislodged_by,
        )
