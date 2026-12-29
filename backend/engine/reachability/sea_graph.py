"""The sea zones a convoy can travel through, and the coasts each one touches."""

from collections import defaultdict, deque
from collections.abc import Callable
from weakref import finalize

from diplomacy.utils.convoy_paths import MAX_CONVOY_LENGTH as _MAX_CONVOY_LENGTH
from domain.board import PowerId, ProvinceType, Unit, UnitType
from domain.orders import Order, OrderType
from engine.topology.board import BoardTopology
from engine.topology.registry import get_topology

# Per-topology cache of inclusion-minimal convoy paths keyed by `id(topo)`,
# cleaned up via `weakref.finalize` when the `BoardTopology` is garbage-collected.
_MINIMAL_PATHS_BY_SEA_CACHE: dict[
    int, dict[str, dict[tuple[str, str], tuple[frozenset[str], ...]]]
] = {}


def _compute_minimal_paths(
    topo: BoardTopology,
) -> dict[str, dict[tuple[str, str], tuple[frozenset[str], ...]]]:
    """Compute inclusion-minimal convoy sea paths matching `diplomacy`'s `map.convoy_paths`."""
    by_sea: dict[str, dict[tuple[str, str], list[frozenset[str]]]] = defaultdict(
        lambda: defaultdict(list)
    )

    for start, start_seas in topo.seas_by_coast.items():
        dest_paths: dict[str, list[frozenset[str]]] = {}
        queue: deque[tuple[frozenset[str], str]] = deque((frozenset((s,)), s) for s in start_seas)
        while queue:
            fleets, last = queue.popleft()
            for dest in topo.coasts_by_sea.get(last, ()):
                if dest == start:
                    continue
                existing = dest_paths.get(dest)
                if existing is None:
                    dest_paths[dest] = [fleets]
                elif not any(p.issubset(fleets) for p in existing):
                    existing.append(fleets)
            if len(fleets) >= _MAX_CONVOY_LENGTH:
                continue
            for nb in topo.sea_neighbors.get(last, ()):
                if nb in fleets or nb in start_seas:
                    continue
                # Any chord to an earlier sea zone yields a strict-subset path, so prune early.
                nb_adj = topo.sea_neighbors.get(nb, ())
                if any(f != last and f in nb_adj for f in fleets):
                    continue
                queue.append((fleets | {nb}, nb))

        for dest, paths in dest_paths.items():
            pair = (start, dest)
            for path in paths:
                for sea in path:
                    by_sea[sea][pair].append(path)

    return {
        sea: {pair: tuple(plist) for pair, plist in pairs.items()} for sea, pairs in by_sea.items()
    }


def _get_minimal_paths_by_sea(
    topo: BoardTopology,
) -> dict[str, dict[tuple[str, str], tuple[frozenset[str], ...]]]:
    tid = id(topo)
    cached = _MINIMAL_PATHS_BY_SEA_CACHE.get(tid)
    if cached is None:
        cached = _compute_minimal_paths(topo)
        _MINIMAL_PATHS_BY_SEA_CACHE[tid] = cached
        finalize(topo, _MINIMAL_PATHS_BY_SEA_CACHE.pop, tid, None)
    return cached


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


def _menger_two_disjoint_paths(
    starts: frozenset[str],
    ends: frozenset[str],
    via_sea: str,
    component: set[str],
    sea_adj: dict[str, tuple[str, ...]],
) -> bool:
    """Menger's 2-vertex-disjoint paths from `via_sea`: one to `starts`, one to `ends`."""
    cap: dict[tuple[str, str], int] = defaultdict(int)
    adj: dict[str, set[str]] = defaultdict(set)

    def add_edge(u: str, v: str, c: int = 1) -> None:
        cap[(u, v)] += c
        adj[u].add(v)
        adj[v].add(u)

    src, snk, goal_a, goal_b = "_SRC", "_SNK", "_A", "_B"
    add_edge(src, f"{via_sea}:out", 2)
    add_edge(goal_a, snk, 1)
    add_edge(goal_b, snk, 1)

    for s in component:
        if s != via_sea:
            add_edge(f"{s}:in", f"{s}:out", 1)
        if s in starts:
            add_edge(f"{s}:out", goal_a, 1)
        if s in ends:
            add_edge(f"{s}:out", goal_b, 1)
        for nb in sea_adj.get(s, ()):
            if nb in component and nb != via_sea:
                add_edge(f"{s}:out", f"{nb}:in", 1)

    for _ in range(2):
        parent: dict[str, str | None] = {src: None}
        q = deque([src])
        while q and snk not in parent:
            cur = q.popleft()
            for nxt in adj[cur]:
                if nxt not in parent and cap[(cur, nxt)] > 0:
                    parent[nxt] = cur
                    q.append(nxt)
        if snk not in parent:
            return False
        node = snk
        while (prev := parent[node]) is not None:
            cap[(prev, node)] -= 1
            cap[(node, prev)] += 1
            node = prev
    return True


def build_sea_path_checker(
    via_sea: str,
    allowed_seas: set[str],
    topology: BoardTopology | None = None,
) -> Callable[[str, str], bool]:
    """Return a cached `(origin_coast, target_coast) -> bool` checker for inclusion-minimal convoy paths via `via_sea`."""
    if via_sea not in allowed_seas:
        return lambda _o, _t: False

    topo = topology or get_topology()
    by_pair = _get_minimal_paths_by_sea(topo).get(via_sea)
    if not by_pair:
        return lambda _o, _t: False

    allowed = frozenset(allowed_seas)
    reachable_pairs = {pair for pair, paths in by_pair.items() if any(p <= allowed for p in paths)}
    return lambda origin_coast, target_coast: (origin_coast, target_coast) in reachable_pairs


def has_theoretical_convoy_path(
    origin_coast: str,
    target_coast: str,
    via_sea: str,
    topology: BoardTopology | None = None,
) -> bool:
    """True when `via_sea` lies on at least one inclusion-minimal map convoy path from `origin_coast` to `target_coast`."""
    if origin_coast == target_coast:
        return False
    topo = topology or get_topology()
    by_pair = _get_minimal_paths_by_sea(topo).get(via_sea)
    return bool(by_pair and (origin_coast, target_coast) in by_pair)


def has_sea_path_through(
    origin_coast: str,
    target_coast: str,
    via_sea: str,
    allowed_seas: set[str],
    topology: BoardTopology | None = None,
) -> bool:
    """True when an inclusion-minimal convoy path in `allowed_seas` from `origin_coast` to `target_coast` visits `via_sea`."""
    if origin_coast == target_coast or via_sea not in allowed_seas:
        return False
    topo = topology or get_topology()
    by_pair = _get_minimal_paths_by_sea(topo).get(via_sea)
    if not by_pair:
        return False
    paths = by_pair.get((origin_coast, target_coast))
    if not paths:
        return False
    allowed = frozenset(allowed_seas)
    return any(p <= allowed for p in paths)


def has_simple_sea_path_through(
    origin_coast: str,
    target_coast: str,
    via_sea: str,
    allowed_seas: set[str],
    topology: BoardTopology | None = None,
) -> bool:
    """True when any simple path of `allowed_seas` from `origin_coast` to `target_coast` visits `via_sea`."""
    if origin_coast == target_coast or via_sea not in allowed_seas:
        return False
    topo = topology or get_topology()
    starts = topo.seas_by_coast.get(origin_coast, frozenset()) & allowed_seas
    ends = topo.seas_by_coast.get(target_coast, frozenset()) & allowed_seas
    if not starts or not ends:
        return False
    if via_sea in starts and via_sea in ends:
        return True
    if via_sea in starts:
        return bool(connected_seas({via_sea}, allowed_seas, topology=topo) & ends)
    if via_sea in ends:
        return bool(connected_seas({via_sea}, allowed_seas, topology=topo) & starts)
    return _menger_two_disjoint_paths(
        starts,
        ends,
        via_sea,
        connected_seas({via_sea}, allowed_seas, topology=topo),
        topo.sea_neighbors,
    )
