"""Resolve one phase with the DATC-compliant `diplomacy` engine."""

import time
from collections import defaultdict
from typing import Any

import diplomacy
from domain.board import PowerId, Unit
from domain.orders import Order, SimulationResult
from engine.adjudicator.adjustments import build_adjustment_orders, resolve_adjustments
from engine.adjudicator.context import ResolutionContext
from engine.adjudicator.movement import build_movement_orders, resolve_movement
from engine.adjudicator.retreats import build_retreat_orders, resolve_retreats
from engine.adjudicator.territory import claim_occupied_territory, supply_center_owners
from engine.adjudicator.translator import parse_diplomacy_phase, to_diplomacy_phase_code
from engine.setup_turn import fill_unpicked_setup_slots, is_setup_turn
from engine.topology.board import BoardTopology
from engine.topology.graph import split_province_code
from engine.topology.registry import get_topology
from telemetry import record_engine_adjudication


def create_diplomacy_game(
    units: list[Unit],
    ownership: dict[str, PowerId],
    season: str,
    year: int,
    phase: str,
    retreats: dict[str, Any] | None = None,
    topology: BoardTopology | None = None,
) -> diplomacy.Game:
    topo = topology or get_topology()
    game = diplomacy.Game(map_name=topo.diplomacy_map_name)
    game.clear_units()
    game.clear_centers()

    phase_code = to_diplomacy_phase_code(season, year, phase)
    game.set_current_phase(phase_code)

    # Set supply centers first so adjustment calculations have accurate ownership. Claimed land
    # that is not a supply center only colours the map, so the engine never counts it.
    centers_by_pwr: dict[str, list[str]] = {}
    for prov, pwr in supply_center_owners(ownership, topology=topo).items():
        centers_by_pwr.setdefault(pwr, []).append(prov)

    for p_name, c_list in centers_by_pwr.items():
        game.set_centers(p_name, c_list)

    # Set units (regular units first, then dislodged units prefixed with '*' during Retreats phase)
    units_by_pwr: dict[str, list[str]] = {}
    for u in units:
        if u.is_dislodged and not phase_code.endswith("R"):
            continue
        ut_val = u.unit_type.value if hasattr(u.unit_type, "value") else str(u.unit_type)
        loc = f"{u.province}/{u.coast}" if u.coast else u.province
        prefix = "*" if (u.is_dislodged and phase_code.endswith("R")) else ""
        u_str = f"{prefix}{ut_val} {loc}"
        units_by_pwr.setdefault(u.power, []).append(u_str)

    for p_name, u_list in units_by_pwr.items():
        game.set_units(p_name, u_list)

    if phase_code.endswith("R") and retreats:
        for p_name, r_dict in retreats.items():
            if isinstance(r_dict, dict):
                pwr_obj = game.get_power(p_name)
                if pwr_obj:
                    for u_key, r_locs in r_dict.items():
                        if u_key in pwr_obj.retreats and isinstance(r_locs, list):
                            pwr_obj.retreats[u_key] = [str(x).upper() for x in r_locs]

    return game


def compute_current_builds(
    units: list[Unit],
    ownership: dict[str, PowerId],
    year: int | None = None,
    topology: BoardTopology | None = None,
) -> dict[str, Any]:
    """Compute the exact DATC build/disband counts and unoccupied home centers for a Winter Adjustments phase."""
    topo = topology or get_topology()
    resolved_year = topo.start_year if year is None else year
    game = create_diplomacy_game(
        units, ownership, "Winter", resolved_year, "Adjustments", topology=topo
    )
    return game.get_state().get("builds", {})


def adjudicate_turn(
    units: list[Unit],
    orders: dict[str, Order],
    ownership: dict[str, PowerId],
    season: str = "Spring",
    year: int | None = None,
    phase: str = "Movement",
    retreats: dict[str, Any] | None = None,
    topology: BoardTopology | None = None,
) -> SimulationResult:
    """
    Resolve a Diplomacy phase using the official DATC-compliant `diplomacy` engine.
    """
    start_time = time.perf_counter()
    topo = topology or get_topology()
    resolved_year = topo.start_year if year is None else year
    game = create_diplomacy_game(
        units, ownership, season, resolved_year, phase, retreats=retreats, topology=topo
    )
    phase_code = to_diplomacy_phase_code(season, resolved_year, phase)
    if is_setup_turn(season, resolved_year, phase, topo):
        # A Setup turn (#293): an undecided slot builds the map's usual unit for its centre.
        orders = fill_unpicked_setup_slots(orders, topo)

    units_by_prov = {u.province: u for u in units if not u.is_dislodged}
    unit_by_id = {u.id: u for u in units}

    power_orders: dict[str, list[str]] = {}
    if phase_code.endswith("M"):
        power_orders = build_movement_orders(units, orders, units_by_prov)
    elif phase_code.endswith("R"):
        power_orders = build_retreat_orders(units, orders, units_by_prov)
    elif phase_code.endswith("A"):
        power_orders = build_adjustment_orders(
            game, units, orders, units_by_prov, unit_by_id, topology=topo
        )

    for p_name, ord_list in power_orders.items():
        game.set_orders(p_name, ord_list)

    kept_orders: set[tuple[str, str, str]] = set()
    for p_name in power_orders:
        for kept in game.get_orders(p_name):
            parts = kept.split()
            if len(parts) >= 2:
                kept_orders.add((p_name, parts[0], split_province_code(parts[1])[0]))

    game.process()

    results_for_phase = game.result_history.get(phase_code, {})
    engine_units_by_pwr = game.get_units()

    engine_regular_by_pwr: dict[str, list[tuple[str, str, str | None]]] = defaultdict(list)
    engine_dislodged_by_pwr: dict[str, list[tuple[str, str, str | None]]] = defaultdict(list)
    for p_name, u_strs in engine_units_by_pwr.items():
        for u_str in u_strs:
            is_dis = u_str.startswith("*")
            clean_str = u_str[1:] if is_dis else u_str
            parts = clean_str.split()
            if len(parts) < 2:
                continue
            ut_str = parts[0]
            base_prov, prov_coast = split_province_code(parts[1])
            if is_dis:
                engine_dislodged_by_pwr[p_name].append((ut_str, base_prov, prov_coast))
            else:
                engine_regular_by_pwr[p_name].append((ut_str, base_prov, prov_coast))

    ctx = ResolutionContext(
        units=units,
        orders=orders,
        results_for_phase=results_for_phase,
        engine_regular_by_pwr=engine_regular_by_pwr,
        engine_dislodged_by_pwr=engine_dislodged_by_pwr,
        kept_orders=kept_orders,
        topology=topo,
    )
    if phase_code.endswith("M"):
        resolve_movement(ctx)
    elif phase_code.endswith("R"):
        resolve_retreats(ctx)
    elif phase_code.endswith("A"):
        resolve_adjustments(ctx)

    winner: PowerId | None = None
    if game.is_game_done:
        next_season, next_year, next_phase = season, resolved_year, phase
        if len(game.outcome) > 1:
            winner = str(game.outcome[1])
    else:
        next_season, next_year, next_phase = parse_diplomacy_phase(
            game.phase, default_year=topo.start_year
        )

    provinces = topo.provinces
    new_ownership: dict[str, PowerId] = {
        prov: pwr
        for prov, pwr in ownership.items()
        if prov in provinces and not provinces[prov].is_supply_center
    }
    engine_centers = game.get_centers()
    for p_name, c_list in engine_centers.items():
        for c in c_list:
            new_ownership[c] = str(p_name)
    if phase_code.endswith(("M", "R")):
        claim_occupied_territory(new_ownership, ctx.new_units, topology=topo)

    game_state_data = game.get_state()
    builds_data = None if game.is_game_done else game_state_data.get("builds")
    retreats_data = None if game.is_game_done else game_state_data.get("retreats")

    record_engine_adjudication(
        phase=phase,
        unit_count=len(units),
        order_count=len(orders),
        latency_ms=(time.perf_counter() - start_time) * 1000.0,
    )

    return SimulationResult(
        resolutions=ctx.resolutions,
        summary=ctx.summary,
        new_units=ctx.new_units,
        new_ownership=new_ownership,
        next_season=next_season,
        next_year=next_year,
        next_phase=next_phase,
        builds=builds_data,
        retreats=retreats_data,
        winner=winner,
    )
