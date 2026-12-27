"""Request guards for order and turn mutations: refuse orders naming places that do not exist,
build slots the phase does not have, stale turns, finished games and surrendered powers.

They raise `HTTPException`, so they live here rather than in the pure rules engine."""

from domain.board import PowerId, UnitType, validate_power_id
from domain.game_state import GameState, MultiplayerGameSummary
from domain.orders import Order, OrderType
from engine.adjustments import validate_fleet_build_location
from engine.game_over import is_game_over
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


def is_match_finished(game: GameState, summary: MultiplayerGameSummary | None = None) -> bool:
    """True when the board is over or the lobby summary marks the match completed."""
    return is_game_over(game) or (summary is not None and summary.status == "completed")


def require_map_power(
    raw_power: str,
    map_id: str,
    topo: BoardTopology | None = None,
) -> PowerId:
    """Validate a required power id against `map_id`'s power set (422 on invalid)."""
    try:
        validated = validate_power_id(raw_power)
    except ValueError as ex:
        raise HTTPException(status_code=422, detail=str(ex)) from ex
    resolved_topo = topo or get_topology(map_id)
    if validated not in resolved_topo.power_set:
        raise HTTPException(
            status_code=422,
            detail=f"Power '{validated}' does not exist on map '{map_id}'.",
        )
    return validated


def resolve_requested_power(
    raw_power: str | None,
    map_id: str,
    topo: BoardTopology | None = None,
) -> PowerId | None:
    """Validate an optional `?power=` query parameter against the map's power set (422 on invalid)."""
    if raw_power is None:
        return None
    return require_map_power(raw_power, map_id, topo=topo)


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


def validate_build_slot(
    game: GameState, order: Order, topology: BoardTopology | None = None
) -> None:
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
        topo = topology or get_topology(game.map_id)
        prov = topo.provinces.get(home or "")
        coast = order.origin_coast or order.target_coast
        if err := validate_fleet_build_location(prov, home or "", coast):
            raise HTTPException(status_code=422, detail=err)


def validate_order_for_game(
    game: GameState, order: Order, topology: BoardTopology | None = None
) -> None:
    """Run all structural, reference, phase, and build-slot checks on an incoming order."""
    topo = topology or get_topology(game.map_id)
    validate_order_lengths(order)
    validate_order_references(order, topology=topo)
    validate_order_phase(order, game.phase)
    validate_build_slot(game, order, topology=topo)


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


def guard_active_power_turn(game: GameState, power: PowerId, *, turn: str | None = None) -> None:
    """Verify the match is live, started, on `turn` (if supplied), and `power` has not surrendered."""
    reject_if_game_over(game)
    reject_if_not_started(game)
    if turn is not None:
        reject_stale_turn(game, turn)
    reject_if_surrendered(game, power)
