"""Default map topology & starting positions loaded from the Map Pack store (replaced by per-game BoardTopology in #481)."""

from domain.board import Power, ProvinceInfo, Unit
from storage.map_store import DEFAULT_MAP_ID, get_map_store

_NODES = get_map_store().get_nodes(DEFAULT_MAP_ID)

PROVINCES: dict[str, ProvinceInfo] = {
    pid: ProvinceInfo(
        id=node.id,
        name=node.name,
        type=node.type,
        is_supply_center=node.is_supply_center,
        home_power=node.home_power,
        coasts=list(node.coasts),
        army_adj=list(node.army_adj),
        fleet_adj={k: [x for x in v if x] for k, v in node.fleet_adj.items()},
    )
    for pid, node in _NODES.provinces.items()
}


def get_initial_1901_units() -> list[Unit]:
    """Return fresh initial units for the default 1901 map."""
    return [
        Unit(
            id=u.id,
            power=u.power,
            unit_type=u.unit_type,
            province=u.province,
            coast=u.coast,
        )
        for u in _NODES.starting_units
    ]


def get_initial_ownership() -> dict[str, Power]:
    """Return initial supply-center ownership keyed by province code."""
    return {
        pid: pinfo.home_power
        for pid, pinfo in PROVINCES.items()
        if pinfo.home_power and pinfo.is_supply_center
    }
