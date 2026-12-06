"""Request guards for order and turn mutations: refuse orders naming places that do not exist,
build slots the phase does not have, stale turns, finished games and surrendered powers.

They raise `HTTPException`, so they live here rather than in the pure rules engine."""

from domain.board import PowerId
from domain.game_state import GameState
from domain.orders import Order, OrderType
from engine.order_utils import (
    build_slot_province,
    turn_label,
)
from engine.topology.board import BoardTopology
from engine.topology.registry import get_topology
from fastapi import HTTPException, status
from storage.store import is_multiplayer_match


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


def reject_if_surrendered(game: GameState, power: PowerId) -> None:
    """A surrendered power is in Civil Disorder, so a live match takes no orders for it."""
    if power in game.surrendered_powers and is_multiplayer_match(game.game_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"{power} has surrendered and is in Civil Disorder.",
        )
