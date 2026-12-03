"""Per-map immutable BoardTopology constructed from a 4-layer Map Pack."""

from dataclasses import dataclass

from domain.board import PowerId, ProvinceInfo, ProvinceType, Unit
from domain.map_pack import MapManifest, NodeLayer, PowerIdentity
from engine.topology.diplomacy_map import register_diplomacy_map


def _split_code(code: str) -> tuple[str, str | None]:
    if "/" in code:
        parts = code.split("/", 1)
        return parts[0].upper(), parts[1].upper()
    return code.upper(), None


def _build_sea_tables(
    provinces: dict[str, ProvinceInfo],
) -> tuple[
    dict[str, frozenset[str]],
    dict[str, frozenset[str]],
    dict[str, tuple[str, ...]],
]:
    seas_by_coast: dict[str, set[str]] = {}
    coasts_by_sea: dict[str, set[str]] = {}
    neighbors_by_sea: dict[str, tuple[str, ...]] = {}
    for sea_id, sea in provinces.items():
        if sea.type != ProvinceType.SEA:
            continue
        coasts_by_sea[sea_id] = set()
        adj_seas: list[str] = []
        for entry in sea.fleet_adj.get("", []):
            base = _split_code(entry)[0]
            prov = provinces.get(base)
            if not prov:
                continue
            if prov.type == ProvinceType.COAST:
                coasts_by_sea[sea_id].add(base)
                seas_by_coast.setdefault(base, set()).add(sea_id)
            elif prov.type == ProvinceType.SEA:
                adj_seas.append(base)
        neighbors_by_sea[sea_id] = tuple(adj_seas)
    return (
        {k: frozenset(v) for k, v in seas_by_coast.items()},
        {k: frozenset(v) for k, v in coasts_by_sea.items()},
        neighbors_by_sea,
    )


@dataclass(frozen=True)
class BoardTopology:
    """Immutable spatial topology, power roster, and engine cache key for one Map Pack."""

    map_id: str
    manifest: MapManifest
    nodes: NodeLayer
    powers: tuple[PowerId, ...]
    power_set: frozenset[PowerId]
    power_identities: dict[PowerId, PowerIdentity]
    provinces: dict[str, ProvinceInfo]
    supply_centers: frozenset[str]
    victory_centers: int
    start_season: str
    start_year: int
    seas_by_coast: dict[str, frozenset[str]]
    coasts_by_sea: dict[str, frozenset[str]]
    sea_neighbors: dict[str, tuple[str, ...]]
    diplomacy_map_name: str

    @classmethod
    def from_map_pack(cls, manifest: MapManifest, nodes: NodeLayer) -> "BoardTopology":
        provinces: dict[str, ProvinceInfo] = {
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
            for pid, node in nodes.provinces.items()
        }
        powers = tuple(p.id for p in nodes.powers)
        power_identities = {p.id: p for p in nodes.powers}
        supply_centers = frozenset(
            pid for pid, pinfo in provinces.items() if pinfo.is_supply_center
        )
        seas_by_coast, coasts_by_sea, sea_neighbors = _build_sea_tables(provinces)
        diplomacy_map_name = register_diplomacy_map(manifest, nodes)
        return cls(
            map_id=manifest.id,
            manifest=manifest,
            nodes=nodes,
            powers=powers,
            power_set=frozenset(powers),
            power_identities=power_identities,
            provinces=provinces,
            supply_centers=supply_centers,
            victory_centers=manifest.victory_centers,
            start_season=manifest.start_season,
            start_year=manifest.start_year,
            seas_by_coast=seas_by_coast,
            coasts_by_sea=coasts_by_sea,
            sea_neighbors=sea_neighbors,
            diplomacy_map_name=diplomacy_map_name,
        )

    def initial_units(self) -> list[Unit]:
        """Return fresh starting units defined by this Map Pack."""
        return [
            Unit(
                id=u.id,
                power=u.power,
                unit_type=u.unit_type,
                province=u.province,
                coast=u.coast,
            )
            for u in self.nodes.starting_units
        ]

    def initial_ownership(self) -> dict[str, PowerId]:
        """Return initial supply-center ownership keyed by province code."""
        return {
            pid: pinfo.home_power
            for pid, pinfo in self.provinces.items()
            if pinfo.home_power and pinfo.is_supply_center
        }

    def province_name(self, code: str | None) -> str:
        """Human-readable name for a province code, falling back to the code itself."""
        if not code:
            return "?"
        prov = self.provinces.get(code)
        return prov.name if prov else code

    def power_name(self, power: PowerId) -> str:
        """Display name for a power on this map, falling back to title-cased ID."""
        ident = self.power_identities.get(power)
        return ident.name if ident else power.replace("_", " ").title()
