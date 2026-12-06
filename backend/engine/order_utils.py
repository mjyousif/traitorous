from pathlib import Path
from typing import Any

from domain.board import PowerId, ProvinceInfo, Unit, UnitType, validate_power_id
from domain.game_state import GameState
from domain.orders import Order, OrderType
from engine.adjudicator.resolver import (
    adjudicate_turn,
    compute_current_builds,
    create_diplomacy_game,
)
from engine.game_over import is_game_over
from engine.reachability import compute_unit_options
from engine.topology.board import BoardTopology
from engine.topology.registry import get_topology
from engine.validator.orchestrator import validate_orders
from fastapi import HTTPException, status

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


def normalize_unit_order(order: Order, unit: Unit) -> Order:
    """A copy of `order` whose power, unit type and origin come from the unit it is for, never
    from what the client claimed. An army's order carries no target coast."""
    updated = order.model_copy()
    updated.power = unit.power
    updated.unit_type = unit.unit_type
    updated.origin = unit.province
    updated.origin_coast = unit.coast
    if unit.unit_type == UnitType.ARMY:
        updated.target_coast = None
    return updated


def fleet_coast(unit_type: UnitType, province: ProvinceInfo, requested: str | None) -> str | None:
    """Return the coast a unit stands on. Only a fleet on a split-coast province has one."""
    if unit_type != UnitType.FLEET or not province.coasts:
        return None
    return requested if requested in province.coasts else province.coasts[0]


def resolve_static_path(static_root: str, requested: str) -> str | None:
    """Return the file `requested` names inside static_root, or None if it is missing or outside it."""
    root = Path(static_root).resolve()
    try:
        candidate = (root / requested).resolve()
        if candidate.is_relative_to(root) and candidate.is_file():
            return str(candidate)
    except (OSError, ValueError):
        pass
    return None


def default_build_slot(power: PowerId, home: str) -> Order:
    """A home center with no decision yet. Nothing is built unless the player orders it."""
    return Order(
        unit_id=f"BUILD_{power}_{home}",
        power=power,
        unit_type=UnitType.ARMY,
        origin=home,
        origin_coast=None,
        order_type=OrderType.WAIVE,
        is_explicit=False,
    )


def create_default_orders(
    units: list[Unit],
    phase: str = "Movement",
    builds: dict[str, Any] | None = None,
) -> dict[str, Order]:
    """Return what every unit does if nobody orders it."""
    orders: dict[str, Order] = {}
    if phase == "Retreats":
        for u in units:
            orders[u.id] = Order(
                unit_id=u.id,
                power=u.power,
                unit_type=u.unit_type,
                origin=u.province,
                origin_coast=u.coast,
                order_type=OrderType.DISBAND if u.is_dislodged else OrderType.HOLD,
                is_explicit=not u.is_dislodged,
            )
        return orders

    if phase == "Adjustments":
        for u in units:
            p_count = (builds or {}).get(u.power, {}).get("count", 0)
            orders[u.id] = Order(
                unit_id=u.id,
                power=u.power,
                unit_type=u.unit_type,
                origin=u.province,
                origin_coast=u.coast,
                order_type=OrderType.HOLD,
                is_explicit=(p_count >= 0),
            )
        if builds:
            for p_name, b_info in builds.items():
                if b_info.get("count", 0) > 0:
                    for h in b_info.get("homes", []):
                        slot = default_build_slot(validate_power_id(p_name), h)
                        orders[slot.unit_id] = slot
        return orders

    for u in units:
        orders[u.id] = Order(
            unit_id=u.id,
            power=u.power,
            unit_type=u.unit_type,
            origin=u.province,
            origin_coast=u.coast,
            order_type=OrderType.HOLD,
            is_explicit=False,
        )
    return orders


def refresh_diagnostics_and_simulation(game: GameState) -> None:
    """Re-run real-time tactical validation and non-destructive turn simulation."""
    if is_game_over(game):
        game.builds = None
        game.retreats = None
        game.issues = []
        game.unit_options = {}
        game.preview = None
        return

    topo = get_topology(game.map_id)

    if game.phase == "Adjustments":
        game.builds = compute_current_builds(game.units, game.ownership, game.year, topology=topo)
        game.retreats = None
        for p_name, b_info in game.builds.items():
            if b_info.get("count", 0) > 0:
                for h in b_info.get("homes", []):
                    slot = default_build_slot(validate_power_id(p_name), h)
                    game.orders.setdefault(slot.unit_id, slot)
    elif game.phase == "Retreats":
        game.builds = None
        if not game.retreats:
            r_game = create_diplomacy_game(
                game.units, game.ownership, game.season, game.year, "Retreats", topology=topo
            )
            game.retreats = r_game.get_state().get("retreats", {})
    else:
        game.builds = None
        game.retreats = None

    game.issues = validate_orders(
        game.units,
        game.orders,
        include_unassigned_warnings=False,
        phase=game.phase,
        builds=game.builds,
        retreats=game.retreats,
        topology=topo,
    )
    game.preview = adjudicate_turn(
        game.units,
        game.orders,
        game.ownership,
        game.season,
        game.year,
        game.phase,
        retreats=game.retreats,
        topology=topo,
    )
    game.unit_options = compute_unit_options(
        game.units, game.orders, game.phase, retreats=game.retreats, topology=topo
    )


def put_into_civil_disorder(game: GameState, power: PowerId) -> None:
    """Put a power into civil disorder."""
    for u in game.units:
        if u.power == power:
            game.orders[u.id] = Order(
                unit_id=u.id,
                power=power,
                unit_type=u.unit_type,
                origin=u.province,
                origin_coast=u.coast,
                order_type=OrderType.DISBAND if u.is_dislodged else OrderType.HOLD,
                is_explicit=False,
            )
    if game.phase == "Adjustments":
        for o in list(game.orders.values()):
            if o.power == power and o.order_type == OrderType.BUILD:
                o.order_type = OrderType.WAIVE
                o.is_explicit = False


def reset_foreign_orders(game: GameState, power: PowerId) -> None:
    """Reset all foreign orders to default holds/disbands/waives."""
    defaults = create_default_orders(game.units, game.phase, game.builds)
    for u_id, default_order in defaults.items():
        if default_order.power != power:
            game.orders[u_id] = default_order


def get_required_finalizing_powers(game: GameState, summary: Any | None = None) -> list[PowerId]:
    """Determine which powers must finalize before auto-adjudication occurs in multiplayer."""
    if summary is None:
        from storage.store import GAME_SUMMARIES

        summary = GAME_SUMMARIES.get(game.game_id)

    if not summary or getattr(summary, "is_sandbox", False):
        return []

    claimed_powers: list[PowerId] = []
    for part in summary.participants.values():
        if not part.surrendered and part.power not in game.surrendered_powers:
            claimed_powers.append(part.power)

    if not claimed_powers:
        return []

    if game.phase == "Movement":
        powers_with_units = {u.power for u in game.units}
        return [p for p in claimed_powers if p in powers_with_units]

    elif game.phase == "Retreats":
        dislodged_powers = {u.power for u in game.units if u.is_dislodged}
        if game.retreats:
            for p_str, r_opts in game.retreats.items():
                if r_opts:
                    try:
                        dislodged_powers.add(validate_power_id(p_str))
                    except ValueError:
                        pass
        return [p for p in claimed_powers if p in dislodged_powers]

    elif game.phase == "Adjustments":
        adj_powers: set[PowerId] = set()
        if game.builds:
            for p_str, b_dict in game.builds.items():
                count = b_dict.get("count", 0) if isinstance(b_dict, dict) else 0
                if count < 0 or (count > 0 and b_dict.get("homes")):
                    try:
                        adj_powers.add(validate_power_id(p_str))
                    except ValueError:
                        pass
        return [p for p in claimed_powers if p in adj_powers]

    return claimed_powers


def everyone_is_ready(game: GameState) -> bool:
    """True when a live multiplayer match has nobody left to wait for."""
    from storage.store import GAME_SUMMARIES

    summary = GAME_SUMMARIES.get(game.game_id)
    if not summary or summary.is_sandbox or summary.status != "active" or is_game_over(game):
        return False
    required = get_required_finalizing_powers(game, summary)
    if required:
        return all(p in game.finalized_powers for p in required)
    return game.phase != "Movement"


def build_slot_province(slot_id: str) -> str | None:
    """The home centre a build slot (`BUILD_<POWER>_<PROVINCE>`) is for."""
    if not slot_id.startswith("BUILD_"):
        return None
    rest = slot_id.removeprefix("BUILD_")
    if "_" not in rest:
        return None
    _, prov = rest.rsplit("_", 1)
    return prov or None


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


def build_slot_power(slot_id: str) -> PowerId | None:
    """The power a build slot (`BUILD_<POWER>_<PROVINCE>`) belongs to, whatever an order claims."""
    if not slot_id.startswith("BUILD_"):
        return None
    rest = slot_id.removeprefix("BUILD_")
    if "_" not in rest:
        return None
    pwr, _ = rest.rsplit("_", 1)
    try:
        return validate_power_id(pwr)
    except ValueError:
        return None


def turn_label(game: GameState) -> str:
    """Human-readable label for a game's current turn (e.g. 'Spring 1901 Movement')."""
    return f"{game.season} {game.year} {game.phase}"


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


def reject_if_surrendered(game: GameState, power: PowerId) -> None:
    """A surrendered power is in Civil Disorder, so a live match takes no orders for it."""
    from storage.store import is_multiplayer_match

    if power in game.surrendered_powers and is_multiplayer_match(game.game_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"{power} has surrendered and is in Civil Disorder.",
        )
