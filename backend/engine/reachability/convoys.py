"""Where convoys can carry armies: for an army, and for a fleet choosing whom to carry."""

from domain.board import ProvinceType, Unit, UnitType
from domain.game_state import ConvoyReach
from domain.orders import Order, OrderType
from engine.reachability.sea_graph import (
    build_sea_path_checker,
    coasts_touching,
    connected_seas,
)
from engine.topology.board import BoardTopology
from engine.topology.registry import get_topology
from engine.validator.convoys import has_active_convoy_chain


def _is_coastal(province: str, topology: BoardTopology) -> bool:
    prov = topology.provinces.get(province)
    return bool(prov and prov.type == ProvinceType.COAST)


def army_convoy_reach(
    army: Unit,
    sea_fleets: set[str],
    topology: BoardTopology | None = None,
) -> set[str]:
    """
    Coastal provinces a chain through the fleets in `sea_fleets` could carry a coastal army to.

    Pass `sea_fleets` without a fleet's sea zone to ask where the army could go if that fleet
    did not convoy, as when the fleet would be supporting the move instead (a fleet cannot both
    convoy an army and support it).
    """
    topo = topology or get_topology()
    starts = set(topo.seas_by_coast.get(army.province, frozenset()))
    reachable = coasts_touching(connected_seas(starts, sea_fleets, topology=topo), topology=topo)
    reachable.discard(army.province)
    return reachable


def army_convoy_destinations(
    army: Unit,
    units: list[Unit],
    orders: dict[str, Order],
    sea_fleets: set[str],
    topology: BoardTopology | None = None,
) -> tuple[list[str], list[str]]:
    """
    Return (active, potential) convoy destinations for a coastal army.
    """
    topo = topology or get_topology()
    if army.unit_type != UnitType.ARMY or army.is_dislodged or not _is_coastal(army.province, topo):
        return [], []

    reachable = army_convoy_reach(army, sea_fleets, topology=topo)

    ordered_targets = {
        o.target
        for o in orders.values()
        if o.order_type == OrderType.CONVOY
        and o.power == army.power
        and o.aux_unit_origin == army.province
        and o.target
        and o.origin in sea_fleets
    }
    active = {
        t
        for t in ordered_targets
        if t in reachable
        and has_active_convoy_chain(
            army.province, t, units, orders, power=army.power, topology=topo
        )
    }
    potential = reachable - active
    return sorted(active), sorted(potential)


def own_fleet_convoy_destinations(
    army: Unit,
    units: list[Unit],
    sea_fleets: set[str],
    topology: BoardTopology | None = None,
) -> list[str]:
    """
    Coastal provinces the army's own power could convoy it to with its own fleets alone.
    """
    topo = topology or get_topology()
    if army.unit_type != UnitType.ARMY or army.is_dislodged or not _is_coastal(army.province, topo):
        return []
    own_seas = {
        u.province
        for u in units
        if u.unit_type == UnitType.FLEET
        and not u.is_dislodged
        and u.power == army.power
        and u.province in sea_fleets
    }
    starts = set(topo.seas_by_coast.get(army.province, frozenset()))
    reachable = coasts_touching(connected_seas(starts, own_seas, topology=topo), topology=topo)
    reachable.discard(army.province)
    return sorted(reachable)


def fleet_convoy_options(
    fleet: Unit,
    units: list[Unit],
    orders: dict[str, Order],
    sea_fleets: set[str],
    topology: BoardTopology | None = None,
) -> tuple[ConvoyReach | None, dict[str, ConvoyReach]]:
    """
    For a fleet in a sea zone, the coastal armies it can help carry and where to.
    """
    if fleet.unit_type != UnitType.FLEET or fleet.is_dislodged or fleet.province not in sea_fleets:
        return None, {}

    topo = topology or get_topology()
    own_sea = fleet.province
    own_coasts = topo.coasts_by_sea.get(own_sea, frozenset())
    component = connected_seas({own_sea}, sea_fleets, topology=topo)
    component_coasts = coasts_touching(component, topology=topo)
    can_reach_via = build_sea_path_checker(own_sea, sea_fleets, topology=topo)

    other_power_convoys = {
        (o.aux_unit_origin, o.target)
        for uid, o in orders.items()
        if uid != fleet.id
        and o.power == fleet.power
        and o.order_type == OrderType.CONVOY
        and o.aux_unit_origin
        and o.target
    }

    direct_armies: list[str] = []
    chained_armies: list[str] = []
    targets: dict[str, ConvoyReach] = {}
    armies = sorted(
        (u for u in units if u.unit_type == UnitType.ARMY and not u.is_dislodged),
        key=lambda u: u.province,
    )
    sorted_component_coasts = sorted(component_coasts)
    for army in armies:
        origin = army.province
        if not _is_coastal(origin, topo) or origin not in component_coasts:
            continue

        direct_targets: list[str] = []
        chained_targets: list[str] = []
        origin_touches_own = origin in own_coasts
        for candidate in sorted_component_coasts:
            if candidate == origin or not can_reach_via(origin, candidate):
                continue
            if (origin, candidate) in other_power_convoys:
                hypothetical = Order(
                    unit_id=fleet.id,
                    power=fleet.power,
                    unit_type=UnitType.FLEET,
                    origin=own_sea,
                    order_type=OrderType.CONVOY,
                    aux_unit_origin=origin,
                    target=candidate,
                    is_explicit=True,
                )
                is_direct = has_active_convoy_chain(
                    origin,
                    candidate,
                    units,
                    {**orders, fleet.id: hypothetical},
                    power=fleet.power,
                    topology=topo,
                )
            else:
                is_direct = origin_touches_own and candidate in own_coasts
            if is_direct:
                direct_targets.append(candidate)
            else:
                chained_targets.append(candidate)

        if not direct_targets and not chained_targets:
            continue

        if origin in own_coasts:
            direct_armies.append(origin)
        else:
            chained_armies.append(origin)
        targets[origin] = ConvoyReach(direct=direct_targets, chained=chained_targets)

    return ConvoyReach(direct=direct_armies, chained=chained_armies), targets
