"""Request guards for order and turn mutations: refuse orders naming places that do not exist,
build slots the phase does not have, stale turns, finished games and surrendered powers.

They raise `HTTPException`, so they live here rather than in the pure rules engine."""

from domain.board import PowerId, ProvinceType, UnitType
from domain.game_state import GameState
from domain.orders import Order, OrderType
from engine.order_utils import (
    build_slot_province,
    turn_label,
)
from engine.topology.board import BoardTopology
from engine.topology.registry import get_topology
from fastapi import HTTPException, status
from services.waiting_room import in_waiting_room
from storage.store import GAME_SUMMARIES, is_multiplayer_match

# Longest id an order may carry (unit ids, provinces, coasts). Real ones are a few characters;
# the cap keeps a request from making the server store or echo back megabytes.
MAX_ORDER_FIELD_LENGTH = 64

# The order types each phase takes. An order of another type is a client mistake, refused with
# 422, never stored (an illegal but well-formed order, like a move to a province out of reach, is
# stored, reported as an issue and resolved as a hold, as the rulebook says).
ORDER_TYPES_BY_PHASE: dict[str, frozenset[OrderType]] = {
    "Movement": frozenset({OrderType.HOLD, OrderType.MOVE, OrderType.SUPPORT, OrderType.CONVOY}),
    "Retreats": frozenset({OrderType.HOLD, OrderType.RETREAT, OrderType.DISBAND}),
    "Adjustments": frozenset({OrderType.HOLD, OrderType.BUILD, OrderType.DISBAND, OrderType.WAIVE}),
}


def validate_order_lengths(order: Order) -> None:
    """Refuse an order with a field longer than any real id, before anything echoes it back."""
    for name in ("unit_id", "origin", "origin_coast", "target", "target_coast", "aux_unit_origin"):
        value = getattr(order, name, None)
        if isinstance(value, str) and len(value) > MAX_ORDER_FIELD_LENGTH:
            raise HTTPException(
                status_code=422,
                detail=f"Order field '{name}' is longer than {MAX_ORDER_FIELD_LENGTH} characters.",
            )


def validate_order_phase(order: Order, phase: str) -> None:
    """Refuse an order whose type the current phase does not take (checked after authorization,
    so a caller learns nothing about a seat that is not theirs)."""
    allowed = ORDER_TYPES_BY_PHASE.get(phase)
    if allowed is not None and order.order_type not in allowed:
        raise HTTPException(
            status_code=422,
            detail=f"{order.order_type.value} orders are not taken in the {phase} phase.",
        )


def validate_order_references(order: Order, topology: BoardTopology | None = None) -> None:
    """Refuse orders naming provinces or coasts that do not exist."""
    provinces = (topology or get_topology()).provinces
    named_provinces = [order.target, order.aux_unit_origin]
    if order.unit_id.startswith("BUILD_"):
        named_provinces.append(order.origin)
    for code in named_provinces:
        if code and code not in provinces:
            raise HTTPException(status_code=400, detail=f"Unknown province '{code}'.")

    # Builds carry their coast on the unit being built, not on a target.
    if order.target_coast and order.order_type != OrderType.BUILD:
        target_coasts = provinces[order.target].coasts if order.target else []
        if order.target_coast not in target_coasts:
            raise HTTPException(
                status_code=400,
                detail=f"'{order.target}' has no coast '{order.target_coast}'.",
            )


def validate_build_slot(game: GameState, order: Order) -> None:
    """Refuse an order on a build slot this phase does not have, or one naming a different home
    centre than its slot. Otherwise the order and its resolution are filed under two slots."""
    if not order.unit_id.startswith("BUILD_"):
        return
    if order.unit_id not in game.orders:
        raise HTTPException(
            status_code=404, detail=f"There is no build slot {order.unit_id} this phase."
        )
    home = build_slot_province(order.unit_id)
    if order.origin != home and (order.order_type == OrderType.BUILD or order.origin):
        raise HTTPException(
            status_code=422,
            detail=f"{order.unit_id} is the slot for {home}; it cannot build in "
            f"{order.origin or 'no province'}.",
        )
    if order.order_type == OrderType.BUILD and order.unit_type == UnitType.FLEET:
        # The engine would drop a fleet that cannot stand there without a word, so refuse it.
        info = get_topology(game.map_id).provinces.get(home or "")
        if info is None or info.type != ProvinceType.COAST:
            raise HTTPException(
                status_code=422, detail=f"A fleet cannot be built in {home}: it has no coast."
            )
        coast = order.origin_coast or order.target_coast
        # A split-coast centre needs a coast named: the server never picks one for the player.
        if info.coasts and coast not in info.coasts:
            raise HTTPException(
                status_code=422,
                detail=f"A fleet built in {home} needs one of its coasts: {', '.join(info.coasts)}.",
            )


def reject_stale_turn(game: GameState, turn: str | None) -> None:
    """Refuse a request made for a turn that has since resolved."""
    current = turn_label(game)
    if turn and turn != current:
        raise HTTPException(
            status_code=409, detail=f"Too late: the game has moved on to {current}."
        )


def reject_if_game_over(game: GameState) -> None:
    """Refuse order or finalization mutations once the campaign has concluded."""
    if game.winner:
        raise HTTPException(
            status_code=409,
            detail=f"Game over: {game.winner} has already won.",
        )
    if game.draw_powers:
        raise HTTPException(status_code=409, detail="Game over: the game ended in a draw.")


def reject_if_not_started(game: GameState) -> None:
    """Refuse a turn action on a match still in its waiting room: only the host's Start opens it."""
    if in_waiting_room(GAME_SUMMARIES.get(game.game_id)):
        raise HTTPException(
            status_code=409,
            detail="The game has not started yet: the host starts it from the waiting room.",
        )


def reject_if_surrendered(game: GameState, power: PowerId) -> None:
    """A surrendered power is in Civil Disorder, so a live match takes no orders for it."""
    if power in game.surrendered_powers and is_multiplayer_match(game.game_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"{power} has surrendered and is in Civil Disorder.",
        )
