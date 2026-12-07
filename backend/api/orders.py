"""FastAPI router for tactical orders."""

from domain.board import UnitType
from domain.game_state import GameState
from domain.orders import OrderType
from domain.requests import OrderSubmissionRequest, SetPowerRequest, SingleOrderUpdateRequest
from engine.order_utils import (
    build_slot_power,
    create_default_orders,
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
    is_multiplayer_match,
    resolve_game,
)

router = APIRouter(tags=["Match & Tactical Operations"])

# More than any power could own units and build slots on any map.
MAX_BATCH_ORDERS = 200


@router.post(
    "/api/order",
    response_model=GameState,
    summary="Submit Single Order",
    description="Submit or update a tactical order for a single military unit or winter adjustment slot.",
)
async def update_single_order(
    req: SingleOrderUpdateRequest,
    background_tasks: BackgroundTasks,
    game_id: str | None = Query(default=None),
    current_user: AuthUser | None = Depends(get_current_user),
):
    game = await resolve_game(game_id)
    topo = get_topology(game.map_id)
    reject_if_game_over(game)
    reject_if_not_started(game)
    reject_stale_turn(game, req.turn)
    validate_order_lengths(req.order)
    validate_order_references(req.order, topology=topo)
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
    verify_power_authorization(game.game_id, target_power, current_user)
    validate_order_phase(req.order, game.phase)
    validate_build_slot(game, req.order)
    reject_if_surrendered(game, target_power)

    if req.order.unit_id in unit_map:
        unit = unit_map[req.order.unit_id]
        updated_order = normalize_unit_order(req.order, unit)
        game.orders[unit.id] = updated_order

        # In Winter Adjustments when count < 0, cap DISBAND orders to abs(count)
        if (
            game.phase == "Adjustments"
            and updated_order.order_type == OrderType.DISBAND
            and game.builds
        ):
            b_info = game.builds.get(unit.power, {})
            max_disbands = abs(b_info.get("count", 0)) if b_info.get("count", 0) < 0 else 0
            if max_disbands > 0:
                other_disbands = [
                    game.orders[u.id]
                    for u in game.units
                    if u.power == unit.power
                    and u.id != unit.id
                    and u.id in game.orders
                    and game.orders[u.id].order_type == OrderType.DISBAND
                ]
                while 1 + len(other_disbands) > max_disbands:
                    to_keep = other_disbands.pop(0)
                    to_keep.order_type = OrderType.HOLD

        if unit.power in game.finalized_powers:
            game.finalized_powers.remove(unit.power)
    elif req.order.unit_id.startswith("BUILD_"):
        updated_build = req.order.model_copy()
        updated_build.power = target_power
        if updated_build.unit_type == UnitType.ARMY:
            updated_build.origin_coast = None
        game.orders[req.order.unit_id] = updated_build

        # If user selects BUILD on a home center when max build slots are already full, auto-waive an excess slot
        if (
            game.phase == "Adjustments"
            and updated_build.order_type == OrderType.BUILD
            and game.builds
        ):
            p_name = updated_build.power
            b_info = game.builds.get(p_name, {})
            homes = b_info.get("homes", [])
            max_builds = min(b_info.get("count", 0), len(homes))
            if max_builds > 0:
                other_builds = [
                    game.orders[f"BUILD_{p_name}_{h}"]
                    for h in homes
                    if f"BUILD_{p_name}_{h}" != req.order.unit_id
                    and f"BUILD_{p_name}_{h}" in game.orders
                    and game.orders[f"BUILD_{p_name}_{h}"].order_type == OrderType.BUILD
                ]
                other_builds.sort(key=lambda o: o.is_explicit)
                while 1 + len(other_builds) > max_builds:
                    to_waive = other_builds.pop(0)
                    to_waive.order_type = OrderType.WAIVE

        if target_power in game.finalized_powers:
            game.finalized_powers.remove(target_power)
    else:
        raise HTTPException(
            status_code=404, detail=f"Unit or build order {req.order.unit_id} not found."
        )

    if req.active_power:
        game.active_power = req.active_power

    await publish_game_state(game, background_tasks=background_tasks, bump_revision=True)
    return sanitize_game_state_for_viewer(
        game, viewer_power_for(game.game_id, current_user, target_power)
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
    game_id: str | None = Query(default=None),
    current_user: AuthUser | None = Depends(get_current_user),
):
    game = await resolve_game(game_id)
    topo = get_topology(game.map_id)
    reject_if_game_over(game)
    reject_if_not_started(game)
    reject_stale_turn(game, req.turn)
    verify_power_authorization(game.game_id, req.power, current_user)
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
        validate_order_references(o, topology=topo)
        if is_multiplayer_match(game.game_id):
            owner = (
                unit_map[o.unit_id].power if o.unit_id in unit_map else build_slot_power(o.unit_id)
            )
            if owner is not None and owner != req.power:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail=f"{o.unit_id} belongs to {owner}, not {req.power}.",
                )
        validate_order_phase(o, game.phase)
        validate_build_slot(game, o)
    for o in req.orders:
        if o.unit_id in unit_map:
            u = unit_map[o.unit_id]
            game.orders[u.id] = normalize_unit_order(o, u)
        elif o.unit_id.startswith("BUILD_"):
            updated_b = o.model_copy()
            slot_power = build_slot_power(o.unit_id)
            if slot_power is not None:
                updated_b.power = slot_power
            if updated_b.unit_type == UnitType.ARMY:
                updated_b.origin_coast = None
            game.orders[o.unit_id] = updated_b

    if req.power in game.finalized_powers:
        game.finalized_powers.remove(req.power)

    await publish_game_state(
        game, lobby=True, background_tasks=background_tasks, bump_revision=True
    )
    return sanitize_game_state_for_viewer(
        game, viewer_power_for(game.game_id, current_user, req.power)
    )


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
    game_id: str | None = Query(default=None),
    current_user: AuthUser | None = Depends(get_current_user),
):
    game = await resolve_game(game_id)
    reject_if_game_over(game)
    reject_if_not_started(game)
    verify_power_authorization(game.game_id, req.power, current_user)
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
    return sanitize_game_state_for_viewer(
        game, viewer_power_for(game.game_id, current_user, req.power)
    )
