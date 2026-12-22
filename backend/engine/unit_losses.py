"""Which units a resolved phase took from a power that never ordered them to disband (#982)."""

from domain.board import Unit
from domain.orders import Order, OrderType, SimulationResult, UnitLoss, UnitLossReason


def _loss_reason(phase: str, order: Order | None) -> UnitLossReason | None:
    """Why a unit missing from the new board is gone, or None if its player chose that."""
    if phase == "Movement":
        return UnitLossReason.NO_RETREAT
    if order and order.order_type == OrderType.DISBAND and order.is_explicit:
        return None
    if phase == "Adjustments":
        return UnitLossReason.WINTER
    if order and order.order_type == OrderType.RETREAT and order.target:
        return UnitLossReason.RETREAT_FAILED
    return UnitLossReason.NO_ORDER


def find_unit_losses(
    units: list[Unit],
    orders: dict[str, Order],
    result: SimulationResult,
    season: str,
    year: int,
    phase: str,
) -> list[UnitLoss]:
    """The units on the board before a phase that are off it after, and were not disbanded by
    choice. Pass the phase's own units and orders, not the next turn's."""
    survivors = {u.id for u in result.new_units}
    losses: list[UnitLoss] = []
    for unit in units:
        if unit.id in survivors:
            continue
        reason = _loss_reason(phase, orders.get(unit.id))
        if reason:
            losses.append(
                UnitLoss(
                    power=unit.power,
                    unit_type=unit.unit_type,
                    province=unit.province,
                    season=season,
                    year=year,
                    phase=phase,
                    reason=reason,
                )
            )
    return losses
