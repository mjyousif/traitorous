"""Validation and normalization of suggested orders attached to press messages."""

from __future__ import annotations

from domain.board import PowerId, UnitType
from domain.game_state import GameState
from domain.orders import Order, OrderType
from domain.press import PressPostRequest
from engine.adjudicator.resolver import compute_current_builds
from engine.game_over import is_game_over
from engine.order_utils import (
    build_slot_power,
    build_slot_province,
    normalize_unit_order,
)
from engine.topology.board import BoardTopology
from fastapi import HTTPException, status
from services.order_guards import validate_order_references

# What a suggestion may hold, by phase and target kind.
PHASE_UNIT_ORDER_TYPES: dict[str, set[OrderType]] = {
    "Movement": {OrderType.HOLD, OrderType.MOVE, OrderType.SUPPORT, OrderType.CONVOY},
    "Retreats": {OrderType.RETREAT, OrderType.DISBAND},
    "Adjustments": {OrderType.DISBAND},
}
BUILD_SLOT_ORDER_TYPES = {OrderType.BUILD, OrderType.WAIVE}


def build_suggested_orders(
    game: GameState,
    seat: PowerId,
    recipients: list[PowerId],
    req: PressPostRequest,
    topology: BoardTopology,
) -> list[Order]:
    """The orders a suggestion will carry, checked and rebuilt from the units or build slots they
    are for."""
    if not req.orders:
        return []
    if req.anonymous and len(recipients) > 1:
        raise HTTPException(
            status_code=422,
            detail="Orders can only be suggested in public press, a signed private message, or a one-to-one backchannel.",
        )
    if is_game_over(game) or game.phase not in PHASE_UNIT_ORDER_TYPES:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Orders cannot be suggested in the current game state or phase.",
        )

    provinces = topology.provinces
    if not recipients:
        members = set(topology.powers)
    elif req.anonymous:
        members = set(recipients)
    else:
        members = {seat, *recipients}

    builds = (
        game.builds
        if game.phase != "Adjustments" or game.builds is not None
        else compute_current_builds(game.units, game.ownership, game.year, topology=topology)
    )
    units = {u.id: u for u in game.units}
    orders: dict[str, Order] = {}
    for order in req.orders:
        if order.unit_id in orders:
            raise HTTPException(
                status_code=422, detail=f"{order.unit_id} has more than one suggested order."
            )
        if order.unit_id.startswith("BUILD_"):
            if game.phase != "Adjustments":
                raise HTTPException(
                    status_code=422,
                    detail="Build slots can only be suggested during Adjustments.",
                )
            slot_power = build_slot_power(order.unit_id)
            home = build_slot_province(order.unit_id)
            b_info = (builds or {}).get(slot_power, {}) if slot_power else {}
            valid_slot = (
                slot_power is not None
                and home is not None
                and home in provinces
                and (
                    order.unit_id in game.orders
                    or (b_info.get("count", 0) > 0 and home in b_info.get("homes", []))
                )
            )
            if not valid_slot or slot_power is None or home is None:
                raise HTTPException(
                    status_code=422,
                    detail=f"There is no build slot {order.unit_id} this phase.",
                )
            if slot_power not in members:
                detail = (
                    f"{order.unit_id} belongs to {slot_power}; anonymous backchannel "
                    "suggestions may only include the recipient's units."
                    if req.anonymous
                    else f"{order.unit_id} belongs to {slot_power}, who is not in this thread."
                )
                raise HTTPException(status_code=422, detail=detail)
            if order.order_type not in BUILD_SLOT_ORDER_TYPES:
                raise HTTPException(
                    status_code=422,
                    detail=f"A {order.order_type.value} order cannot be suggested for a build slot.",
                )
            if order.order_type == OrderType.BUILD:
                if order.unit_type == UnitType.FLEET:
                    if provinces[home].type == "LAND":
                        raise HTTPException(
                            status_code=422,
                            detail=f"Cannot build a fleet in inland province '{home}'.",
                        )
                    coasts = provinces[home].coasts
                    if coasts:
                        if order.origin_coast not in coasts:
                            raise HTTPException(
                                status_code=422,
                                detail=(
                                    f"A fleet built in {home} needs one of its coasts: "
                                    f"{', '.join(coasts)}."
                                ),
                            )
                        origin_coast = order.origin_coast
                    else:
                        if order.origin_coast:
                            raise HTTPException(
                                status_code=422,
                                detail=f"'{home}' has no coast '{order.origin_coast}'.",
                            )
                        origin_coast = None
                else:
                    origin_coast = None
            else:
                origin_coast = None

            orders[order.unit_id] = Order(
                unit_id=order.unit_id,
                power=slot_power,
                unit_type=UnitType.ARMY if order.order_type == OrderType.WAIVE else order.unit_type,
                origin=home,
                origin_coast=origin_coast,
                order_type=order.order_type,
                via_convoy=False,
                is_explicit=True,
            )
            continue

        unit = units.get(order.unit_id)
        if unit is None:
            raise HTTPException(status_code=422, detail=f"There is no unit {order.unit_id}.")
        if unit.power not in members:
            detail = (
                f"{order.unit_id} belongs to {unit.power}; anonymous backchannel "
                "suggestions may only include the recipient's units."
                if req.anonymous
                else f"{order.unit_id} belongs to {unit.power}, who is not in this thread."
            )
            raise HTTPException(status_code=422, detail=detail)
        if order.order_type not in PHASE_UNIT_ORDER_TYPES[game.phase]:
            raise HTTPException(
                status_code=422,
                detail=f"A {order.order_type.value} order cannot be suggested during {game.phase}.",
            )
        if game.phase == "Retreats":
            if not unit.is_dislodged:
                raise HTTPException(
                    status_code=422,
                    detail=f"{order.unit_id} is not dislodged.",
                )
            if order.order_type == OrderType.RETREAT and not order.target:
                raise HTTPException(
                    status_code=422,
                    detail=f"A RETREAT order for {order.unit_id} needs a target province.",
                )
        validate_order_references(order, topology=topology)
        suggested = normalize_unit_order(order, unit)
        suggested.is_explicit = True
        orders[unit.id] = suggested
    return list(orders.values())
