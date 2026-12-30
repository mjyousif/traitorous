"""Resolve one phase with godip, the rules engine."""

import time
from typing import Any

from domain.board import PowerId, Unit
from domain.orders import Order, SimulationResult
from engine.adjudicator.adjustments import counted_adjustments, resolve_adjustments
from engine.adjudicator.context import ResolutionContext
from engine.adjudicator.movement import resolve_movement
from engine.adjudicator.retreats import resolve_retreats
from engine.adjudicator.territory import claim_occupied_territory, supply_center_owners
from engine.godip import protocol as godip
from engine.setup_turn import fill_unpicked_setup_slots, is_setup_turn
from engine.topology.board import BoardTopology
from engine.topology.registry import get_topology
from telemetry import record_engine_adjudication


def compute_current_builds(
    units: list[Unit],
    ownership: dict[str, PowerId],
    topology: BoardTopology | None = None,
) -> dict[str, Any]:
    """What each power may build or must disband this winter, and its empty home centers."""
    topo = topology or get_topology()
    centers = supply_center_owners(ownership, topology=topo)
    return godip.phase_options(topo, units, centers).adjustments


def compute_open_retreats(
    units: list[Unit], topology: BoardTopology | None = None
) -> dict[str, dict[str, list[str]]]:
    """Every empty neighbor each dislodged unit could go to, by power and unit.

    For a board whose own list of retreats is lost or no longer fits it. Which places a standoff
    or the attacker rules out is not known any more then.
    """
    topo = topology or get_topology()
    open_retreats = godip.phase_options(topo, units, {}).retreats
    return _retreats_by_power(topo, units, open_retreats)


def _retreats_by_power(
    topo: BoardTopology, units: list[Unit], by_unit: dict[str, list[str]]
) -> dict[str, dict[str, list[str]]]:
    """Retreats as `GameState.retreats` holds them, with an entry for every power."""
    result: dict[str, dict[str, list[str]]] = {p: {} for p in sorted(topo.powers)}
    for unit in units:
        if by_unit.get(unit.id):
            result[unit.power][unit.engine_key] = by_unit[unit.id]
    return result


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
    """Resolve a phase: what became of every order, and the board and phase that follow."""
    start_time = time.perf_counter()
    topo = topology or get_topology()
    resolved_year = topo.start_year if year is None else year
    centers = supply_center_owners(ownership, topology=topo)
    if is_setup_turn(season, resolved_year, phase, topo):
        # A Setup turn (#293): an undecided slot builds the map's usual unit for its center.
        orders = fill_unpicked_setup_slots(orders, topo)

    submitted = [orders[u.id] for u in units if u.id in orders]
    if phase == "Adjustments":
        builds = godip.phase_options(topo, units, centers).adjustments
        submitted = counted_adjustments(units, orders, builds)
    outcome = godip.adjudicate(
        topo,
        units,
        submitted,
        centers,
        season,
        resolved_year,
        phase,
        retreats={
            u.id: listed
            for u in units
            if u.is_dislodged
            and (listed := (retreats or {}).get(u.power, {}).get(u.engine_key)) is not None
        },
    )

    ctx = ResolutionContext(units=units, orders=orders, outcome=outcome, topology=topo)
    if phase == "Adjustments":
        resolve_adjustments(ctx)
    elif phase == "Retreats":
        resolve_retreats(ctx)
    else:
        resolve_movement(ctx)

    # Claimed land that is not a supply center only colors the map: the engine never sees it.
    new_ownership: dict[str, PowerId] = {
        prov: pwr
        for prov, pwr in ownership.items()
        if prov in topo.provinces and not topo.provinces[prov].is_supply_center
    }
    new_ownership.update(outcome.supply_centers)
    if phase != "Adjustments":
        claim_occupied_territory(new_ownership, ctx.new_units, topology=topo)

    record_engine_adjudication(
        phase=phase,
        unit_count=len(units),
        order_count=len(orders),
        latency_ms=(time.perf_counter() - start_time) * 1000.0,
    )

    result = SimulationResult(
        resolutions=ctx.resolutions,
        summary=ctx.summary,
        new_units=ctx.new_units,
        new_ownership=new_ownership,
        winner=outcome.winner,
    )
    if outcome.winner:
        # The game ends here, so the calendar stays on the deciding phase.
        result.next_season, result.next_year, result.next_phase = season, resolved_year, phase
        return result
    result.next_season = outcome.next_season
    result.next_year = outcome.next_year
    result.next_phase = outcome.next_phase
    result.builds = outcome.adjustments or {
        p: {"count": 0, "homes": []} for p in sorted(topo.powers)
    }
    result.retreats = _retreats_by_power(
        topo, units, {uid: list(o.retreats) for uid, o in outcome.units.items()}
    )
    return result
