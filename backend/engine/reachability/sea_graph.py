"""The sea zones a convoy can travel through, and the coasts each one touches."""

from collections import deque
from collections.abc import Callable

from domain.board import PowerId, ProvinceType, Unit, UnitType
from domain.orders import Order, OrderType
from engine.topology.board import BoardTopology
from engine.topology.registry import get_topology


def sea_neighbors(sea: str, topology: BoardTopology | None = None) -> tuple[str, ...]:
    """Sea zones a fleet in `sea` touches."""
    topo = topology or get_topology()
    return topo.sea_neighbors.get(sea, ())


def stationed_sea_fleets(
    units: list[Unit],
    topology: BoardTopology | None = None,
) -> dict[str, Unit]:
    """Fleets that can convoy this phase, by the sea zone they hold."""
    provinces = (topology or get_topology()).provinces
    return {
        u.province: u
        for u in units
        if u.unit_type == UnitType.FLEET
        and not u.is_dislodged
        and provinces.get(u.province)
        and provinces[u.province].type == ProvinceType.SEA
    }


def connected_seas(
    start: set[str],
    allowed: set[str],
    topology: BoardTopology | None = None,
) -> set[str]:
    """Every sea zone in `allowed` linked to `start` through other zones in `allowed`."""
    topo = topology or get_topology()
    seen = {s for s in start if s in allowed}
    queue = deque(seen)
    while queue:
        for nxt in topo.sea_neighbors.get(queue.popleft(), ()):
            if nxt in allowed and nxt not in seen:
                seen.add(nxt)
                queue.append(nxt)
    return seen


def coasts_touching(
    seas: set[str],
    topology: BoardTopology | None = None,
) -> set[str]:
    """Coastal provinces bordering any of `seas`."""
    topo = topology or get_topology()
    out: set[str] = set()
    for sea in seas:
        out |= topo.coasts_by_sea.get(sea, frozenset())
    return out


def has_stationed_convoy_path(
    origin_coast: str,
    target_coast: str,
    sea_fleets: set[str],
    topology: BoardTopology | None = None,
) -> bool:
    """True when stationed `sea_fleets` form a connected sea path between `origin_coast` and `target_coast`."""
    if origin_coast == target_coast or not sea_fleets:
        return False
    topo = topology or get_topology()
    starts = topo.seas_by_coast.get(origin_coast, frozenset()) & sea_fleets
    ends = topo.seas_by_coast.get(target_coast, frozenset()) & sea_fleets
    return bool(starts and ends and (connected_seas(starts, sea_fleets, topology=topo) & ends))


def _is_convoying_pair(order: Order | None, army_origin: str, army_target: str) -> bool:
    return bool(
        order
        and order.order_type == OrderType.CONVOY
        and order.aux_unit_origin == army_origin
        and order.target == army_target
    )


def has_active_convoy_chain(
    army_origin: str,
    army_target: str,
    units: list[Unit],
    orders: dict[str, Order],
    power: PowerId | None = None,
    topology: BoardTopology | None = None,
) -> bool:
    """True when a connected chain of sea fleets is ordered to CONVOY `army_origin -> army_target`."""
    topo = topology or get_topology()
    convoying = {
        sea
        for sea, u in stationed_sea_fleets(units, topology=topo).items()
        if (power is None or u.power == power)
        and _is_convoying_pair(orders.get(u.id), army_origin, army_target)
    }
    return has_stationed_convoy_path(army_origin, army_target, convoying, topology=topo)


def has_potential_convoy_chain(
    army_origin: str,
    army_target: str,
    units: list[Unit],
    orders: dict[str, Order],
    army_power: PowerId,
    topology: BoardTopology | None = None,
) -> bool:
    """True when friendly convoying fleets plus any present foreign sea fleets connect `origin -> target`."""
    topo = topology or get_topology()
    convoying = {
        sea
        for sea, u in stationed_sea_fleets(units, topology=topo).items()
        if u.power != army_power or _is_convoying_pair(orders.get(u.id), army_origin, army_target)
    }
    return has_stationed_convoy_path(army_origin, army_target, convoying, topology=topo)


def build_sea_path_checker(
    via_sea: str,
    allowed_seas: set[str],
    topology: BoardTopology | None = None,
) -> Callable[[str, str], bool]:
    """Return a check of whether a fleet in `via_sea` can help carry an army from one coast to
    another: some route through `allowed_seas` visits it, and no sea twice, however long it is.

    Such a route is two ways out of `via_sea`, one to each coast, that share no other sea. By
    Menger's theorem there are two unless one sea lies on every way to both coasts.
    """
    if via_sea not in allowed_seas:
        return lambda _origin, _target: False
    topo = topology or get_topology()
    linked = connected_seas({via_sea}, allowed_seas, topology=topo)
    # Each coast in reach, with the seas that every way to it crosses.
    crossed: dict[str, set[str]] = {c: set() for c in coasts_touching(linked, topology=topo)}
    for sea in linked - {via_sea}:
        without = connected_seas({via_sea}, linked - {sea}, topology=topo)
        for coast in crossed.keys() - coasts_touching(without, topology=topo):
            crossed[coast].add(sea)
    return lambda origin, target: (
        origin != target
        and origin in crossed
        and target in crossed
        and crossed[origin].isdisjoint(crossed[target])
    )


def has_sea_path_through(
    origin_coast: str,
    target_coast: str,
    via_sea: str,
    allowed_seas: set[str],
    topology: BoardTopology | None = None,
) -> bool:
    """True when some convoy route in `allowed_seas` between the two coasts visits `via_sea`."""
    check = build_sea_path_checker(via_sea, allowed_seas, topology=topology)
    return check(origin_coast, target_coast)


def has_theoretical_convoy_path(
    origin_coast: str,
    target_coast: str,
    via_sea: str,
    topology: BoardTopology | None = None,
) -> bool:
    """True when `via_sea` would be on some convoy route between the two coasts if every sea held
    a fleet."""
    topo = topology or get_topology()
    return has_sea_path_through(
        origin_coast, target_coast, via_sea, set(topo.sea_neighbors), topology=topo
    )
