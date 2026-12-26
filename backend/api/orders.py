"""FastAPI router for tactical orders."""

from domain.board import PowerId, UnitType
from domain.game_state import GameState
from domain.orders import OrderType
from domain.requests import OrderSubmissionRequest, SetPowerRequest, SingleOrderUpdateRequest
from engine.order_utils import (
    build_slot_power,
    cap_adjustment_orders,
    create_default_orders,
    next_picked_seq,
    normalize_unit_order,
    refresh_diagnostics_and_simulation,
)
from engine.topology.registry import get_topology
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from security.auth import AuthUser, get_current_user
from security.secrecy import (
    sanitize_game_state_for_viewer,
    verify_power_authorization,
    viewer_power_for,
)
from services.order_guards import (
    reject_if_game_over,
    reject_if_not_started,
    reject_if_surrendered,
    reject_stale_turn,
    validate_build_slot,
    validate_order_lengths,
    validate_order_phase,
    validate_order_references,
)
from services.turn_service import publish_game_state
from storage.store import (
    GAMES,
    adjudication_lock,
    is_multiplayer_match,
    resolve_game,
)

router = APIRouter(tags=["Match & Tactical Operations"])

# More than any power could own units and build slots on any map.
MAX_BATCH_ORDERS = 200


def _apply_order(game: GameState, order, unit_map: dict[str, object]) -> PowerId | None:
    """Normalize and store a validated unit or `BUILD_` order, updating `picked_seq`."""
    if order.unit_id in unit_map:
        unit = unit_map[order.unit_id]
        updated = normalize_unit_order(order, unit)
        updated.picked_seq = (
            next_picked_seq(game.orders, unit.power)
            if game.phase == "Adjustments" and updated.order_type == OrderType.DISBAND
            else 0
        )
        game.orders[unit.id] = updated
        return unit.power
    if order.unit_id.startswith("BUILD_"):
        updated_build = order.model_copy()
        slot_power = build_slot_power(order.unit_id)
        if slot_power is not None:
            updated_build.power = slot_power
        if updated_build.unit_type == UnitType.ARMY:
            updated_build.origin_coast = None
        updated_build.picked_seq = (
            next_picked_seq(game.orders, updated_build.power)
            if game.phase == "Adjustments" and updated_build.order_type == OrderType.BUILD
            else 0
        )
        game.orders[order.unit_id] = updated_build
        return updated_build.power
    return None


@router.post(
    "/api/order",
    response_model=GameState,
    summary="Submit Single Order",
    description="Submit or update a tactical order for a single military unit or winter adjustment slot.",
)
async def update_single_order(
    req: SingleOrderUpdateRequest,
    background_tasks: BackgroundTasks,
    game_id: str = Query(),
    current_user: AuthUser | None = Depends(get_current_user),
):
    game = await resolve_game(game_id)
    gid = game.game_id
    async with adjudication_lock(gid):
        game = GAMES.get(gid)
        if game is None:
            raise HTTPException(status_code=404, detail=f"Game '{gid}' not found.")
        topo = get_topology(game.map_id)
        if is_multiplayer_match(gid) and viewer_power_for(gid, current_user) is None:
            verify_power_authorization(gid, req.order.power, current_user)
        unit_map = {u.id: u for u in game.units}
        target_power = req.order.power
        if req.order.unit_id in unit_map:
            target_power = unit_map[req.order.unit_id].power
        elif req.order.unit_id.startswith("BUILD_"):
            slot_power = build_slot_power(req.order.unit_id)
            if slot_power is None:
                raise HTTPException(
                    status_code=404, detail=f"Unit or build order {req.order.unit_id} not found."
                )
            target_power = slot_power
        verify_power_authorization(gid, target_power, current_user)
        reject_if_game_over(game)
        reject_if_not_started(game)
        reject_stale_turn(game, req.turn)
        validate_order_lengths(req.order)
        validate_order_references(req.order, topology=topo)
        validate_order_phase(req.order, game.phase)
        validate_build_slot(game, req.order)
        reject_if_surrendered(game, target_power)

        applied_power = _apply_order(game, req.order, unit_map)
        if applied_power is None:
            raise HTTPException(
                status_code=404, detail=f"Unit or build order {req.order.unit_id} not found."
            )
        if game.phase == "Adjustments":
            cap_adjustment_orders(game, applied_power)
        if applied_power in game.finalized_powers:
            game.finalized_powers.remove(applied_power)

        if req.active_power:
            game.active_power = req.active_power

        await publish_game_state(game, background_tasks=background_tasks, bump_revision=True)
        return sanitize_game_state_for_viewer(
            game, viewer_power_for(gid, current_user, target_power)
        )


@router.post(
    "/api/orders/batch",
    response_model=GameState,
    summary="Submit Batch Orders",
    description="Update multiple orders atomically (all or nothing: rejected with 400 if any order is invalid).",
)
async def update_batch_orders(
    req: OrderSubmissionRequest,
    background_tasks: BackgroundTasks,
    game_id: str = Query(),
    current_user: AuthUser | None = Depends(get_current_user),
):
    game = await resolve_game(game_id)
    gid = game.game_id
    async with adjudication_lock(gid):
        game = GAMES.get(gid)
        if game is None:
            raise HTTPException(status_code=404, detail=f"Game '{gid}' not found.")
        topo = get_topology(game.map_id)
        verify_power_authorization(gid, req.power, current_user)
        reject_if_game_over(game)
        reject_if_not_started(game)
        reject_stale_turn(game, req.turn)
        reject_if_surrendered(game, req.power)
        unit_map = {u.id: u for u in game.units}
        named = [o.unit_id for o in req.orders]
        if repeated := sorted({uid for uid in named if named.count(uid) > 1}):
            raise HTTPException(
                status_code=422,
                detail=f"Each unit takes one order per batch; repeated: {', '.join(repeated)}.",
            )
        if len(req.orders) > MAX_BATCH_ORDERS:
            raise HTTPException(
                status_code=422, detail=f"A batch takes at most {MAX_BATCH_ORDERS} orders."
            )
        for o in req.orders:
            validate_order_lengths(o)
            if o.unit_id not in unit_map and not o.unit_id.startswith("BUILD_"):
                raise HTTPException(
                    status_code=404, detail=f"Unit or build order {o.unit_id} not found."
                )
            validate_order_references(o, topology=topo)
            if is_multiplayer_match(gid):
                owner = (
                    unit_map[o.unit_id].power
                    if o.unit_id in unit_map
                    else build_slot_power(o.unit_id)
                )
                if owner is not None and owner != req.power:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail=f"{o.unit_id} belongs to {owner}, not {req.power}.",
                    )
            validate_order_phase(o, game.phase)
            validate_build_slot(game, o)
        touched_powers: set[PowerId] = {req.power}
        for o in req.orders:
            applied_power = _apply_order(game, o, unit_map)
            if applied_power is not None:
                touched_powers.add(applied_power)

        if game.phase == "Adjustments":
            for p in touched_powers:
                cap_adjustment_orders(game, p)

        if req.power in game.finalized_powers:
            game.finalized_powers.remove(req.power)

        await publish_game_state(
            game, lobby=True, background_tasks=background_tasks, bump_revision=True
        )
        return sanitize_game_state_for_viewer(game, viewer_power_for(gid, current_user, req.power))


@router.post(
    "/api/orders/clear-all",
    response_model=GameState,
    summary="Clear All Orders",
    description="Reset every order of a given Great Power to the default for the phase (units hold, "
    "dislodged units disband, build slots go back to blank) and withdraw its finalization.",
)
async def clear_all_power_orders(
    req: SetPowerRequest,
    background_tasks: BackgroundTasks,
    game_id: str = Query(),
    current_user: AuthUser | None = Depends(get_current_user),
):
    game = await resolve_game(game_id)
    gid = game.game_id
    async with adjudication_lock(gid):
        game = GAMES.get(gid)
        if game is None:
            raise HTTPException(status_code=404, detail=f"Game '{gid}' not found.")
        verify_power_authorization(gid, req.power, current_user)
        reject_if_game_over(game)
        reject_if_not_started(game)
        reject_if_surrendered(game, req.power)
        # Build slots only exist for a count > 0, so compute them from the current board first.
        refresh_diagnostics_and_simulation(game)
        defaults = create_default_orders(game.units, game.phase, game.builds)
        for key, default in defaults.items():
            current = game.orders.get(key)
            owner = current.power if current is not None else default.power
            if owner == req.power:
                game.orders[key] = default
        if req.power in game.finalized_powers:
            game.finalized_powers.remove(req.power)
        await publish_game_state(
            game, lobby=True, background_tasks=background_tasks, bump_revision=True
        )
        return sanitize_game_state_for_viewer(game, viewer_power_for(gid, current_user, req.power))
