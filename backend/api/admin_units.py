"""Admin overrides on the board itself: the atomic Direct-Edit batch commit (units, ownership, orders)."""

from api.admin_utils import (
    compute_board_edit_summary,
    record_admin_history_and_log,
    resolve_admin_actor,
)
from domain.board import PowerId, ProvinceInfo, ProvinceType, Unit, UnitType
from domain.game_state import GameState
from domain.orders import Order, OrderType
from domain.press import PressEventKind
from domain.requests import AdminBatchBoardEditRequest
from engine.adjudicator.resolver import compute_current_builds
from engine.order_utils import (
    fleet_coast,
    refresh_diagnostics_and_simulation,
)
from engine.topology.registry import get_topology
from fastapi import APIRouter, Depends, HTTPException, Query
from security.auth import AuthUser, get_current_user
from security.deps import require_host_access
from security.secrecy import viewer_power_for
from services.order_guards import reject_if_not_started
from services.press_events import emit_press_event
from services.turn_service import publish_game_state
from storage.profiles import ensure_profile_loaded
from storage.store import is_multiplayer_match

router = APIRouter(tags=["Administrator & Creator Controls"])


def _validate_and_normalize_unit(
    unit_type: UnitType,
    province: str,
    coast: str | None,
    provinces: dict[str, ProvinceInfo],
) -> tuple[str, str | None]:
    """Validate unit placement against province terrain and return (prov_id, normalized_coast)."""
    prov_id = province.upper()
    prov_info = provinces.get(prov_id)
    if not prov_info:
        raise HTTPException(status_code=400, detail=f"Province '{province}' does not exist.")
    if prov_info.type == ProvinceType.IMPASSABLE:
        raise HTTPException(
            status_code=400, detail=f"Cannot place units in impassable province {prov_info.name}."
        )
    if unit_type == UnitType.ARMY and prov_info.type == ProvinceType.SEA:
        raise HTTPException(
            status_code=400, detail=f"Armies cannot be placed in sea province {prov_info.name}."
        )
    if unit_type == UnitType.FLEET and prov_info.type == ProvinceType.LAND:
        raise HTTPException(
            status_code=400, detail=f"Fleets cannot be placed in inland province {prov_info.name}."
        )
    return prov_id, fleet_coast(unit_type, prov_info, coast)


@router.post(
    "/api/admin/board-edit",
    response_model=GameState,
    summary="Batch Direct-Edit Commit",
    description="Atomically commit staged Direct-Edit board changes (units, ownership, orders) with optimistic concurrency check.",
)
async def admin_batch_board_edit(
    req: AdminBatchBoardEditRequest,
    game_id: str = Query(),
    current_user: AuthUser | None = Depends(get_current_user),
):
    """Atomically apply staged Direct-Edit mutations with optimistic concurrency checking."""
    host = await require_host_access(game_id, current_user)
    gid = host.game.game_id
    actor_id = resolve_admin_actor(gid, current_user)
    await ensure_profile_loaded(actor_id)
    async with host.locked() as (game, _):
        reject_if_not_started(game)
        topo = get_topology(game.map_id)
        provinces = topo.provinces

        if (
            req.expected_revision != game.board_revision
            or req.expected_season != game.season
            or req.expected_year != game.year
            or req.expected_phase != game.phase
        ):
            raise HTTPException(
                status_code=409,
                detail="Board state changed while editing. Please review the latest board state before applying changes.",
            )

        validated_ownership: dict[str, PowerId] = {}
        for raw_prov, pwr in req.ownership.items():
            if pwr not in topo.power_set:
                raise HTTPException(
                    status_code=422,
                    detail=f"Power '{pwr}' does not exist on map '{game.map_id}'.",
                )
            prov_id = raw_prov.upper()
            if prov_id not in provinces:
                raise HTTPException(
                    status_code=400, detail=f"Province '{raw_prov}' does not exist."
                )
            if provinces[prov_id].type in (ProvinceType.SEA, ProvinceType.IMPASSABLE):
                raise HTTPException(
                    status_code=400,
                    detail=f"Cannot set ownership for {provinces[prov_id].name}.",
                )
            validated_ownership[prov_id] = pwr

        units_by_prov: dict[str, Unit] = {}
        dislodged_units: list[Unit] = []
        for u in req.units:
            if u.power not in topo.power_set:
                raise HTTPException(
                    status_code=422,
                    detail=f"Power '{u.power}' does not exist on map '{game.map_id}'.",
                )
            prov_id, coast = _validate_and_normalize_unit(
                u.unit_type, u.province, u.coast, provinces
            )
            normalized = Unit(
                id=u.id,
                power=u.power,
                unit_type=u.unit_type,
                province=prov_id,
                coast=coast,
                is_dislodged=u.is_dislodged,
            )
            if normalized.is_dislodged:
                dislodged_units.append(normalized)
            elif prov_id in units_by_prov:
                raise HTTPException(
                    status_code=400,
                    detail=f"Two units cannot share {provinces[prov_id].name}.",
                )
            else:
                units_by_prov[prov_id] = normalized

        validated_units = list(units_by_prov.values()) + dislodged_units

        before_state = game.model_copy(deep=True)
        before_by_id = {u.id: u for u in before_state.units}

        new_orders: dict[str, Order] = {}
        explicit_order_ids: set[str] = set()
        for u in validated_units:
            prev_unit = before_by_id.get(u.id)
            prev_order = before_state.orders.get(u.id)
            unit_unchanged = (
                prev_unit is not None
                and prev_unit.province == u.province
                and prev_unit.coast == u.coast
                and prev_unit.power == u.power
                and prev_unit.unit_type == u.unit_type
                and prev_unit.is_dislodged == u.is_dislodged
            )
            req_order = req.orders.get(u.id) if req.orders else None
            if (
                req_order
                and req_order.origin.upper() == u.province
                and (req_order.is_explicit or not (unit_unchanged and prev_order is not None))
            ):
                if unit_unchanged and req_order.is_explicit:
                    explicit_order_ids.add(u.id)
                new_orders[u.id] = req_order.model_copy(
                    update={
                        "unit_id": u.id,
                        "power": u.power,
                        "unit_type": u.unit_type,
                        "origin": u.province,
                        "origin_coast": u.coast,
                    }
                )
                continue

            if unit_unchanged and prev_order is not None:
                new_orders[u.id] = prev_order
            else:
                new_orders[u.id] = Order(
                    unit_id=u.id,
                    power=u.power,
                    unit_type=u.unit_type,
                    origin=u.province,
                    origin_coast=u.coast,
                    order_type=OrderType.DISBAND if u.is_dislodged else OrderType.HOLD,
                    is_explicit=False,
                )

        explicit_build_ids: set[str] = set()
        if game.phase == "Adjustments":
            builds_info = compute_current_builds(
                validated_units, validated_ownership, game.year, topology=topo
            )
            valid_build_slots = {
                f"BUILD_{p_name}_{h}"
                for p_name, b_info in builds_info.items()
                if b_info.get("count", 0) > 0
                for h in b_info.get("homes", [])
            }
            if req.orders:
                for k, o in req.orders.items():
                    if k in valid_build_slots and k not in new_orders and o.is_explicit:
                        new_orders[k] = o
                        explicit_build_ids.add(k)
            for k, o in before_state.orders.items():
                if k in valid_build_slots and k not in new_orders:
                    new_orders[k] = o

        viewer_power = viewer_power_for(gid, current_user)
        is_live = is_multiplayer_match(gid)
        explicit_foreign = {
            u.id
            for u in validated_units
            if is_live and u.id in explicit_order_ids and u.power != viewer_power
        } | {k for k in explicit_build_ids if is_live and new_orders[k].power != viewer_power}

        # Always written here: players rely on the log to see what the host changed.
        summary_lines = compute_board_edit_summary(
            before_state,
            validated_units,
            validated_ownership,
            new_orders,
            explicit_foreign_order_ids=explicit_foreign,
        )

        game.units = validated_units
        game.ownership = validated_ownership
        game.orders = new_orders
        game.finalized_powers = []
        for line in reversed(summary_lines):
            game.turn_history.insert(0, line)

        refresh_diagnostics_and_simulation(game)
        await record_admin_history_and_log(
            gid, before_state, game, summary_lines, actor_id=actor_id, publish=False
        )
    await publish_game_state(game, refresh=False, lobby=True)
    clean_lines = [line.removeprefix("[ADMIN OVERRIDE] ").strip() for line in summary_lines]
    body = clean_lines[0] if len(clean_lines) == 1 else f"Applied {len(clean_lines)} board edits."
    await emit_press_event(
        game,
        PressEventKind.ADMIN_ACTION,
        body=body,
        event_data={"action": "board_edit", "count": len(clean_lines)},
    )
    return host.sanitize_state()
