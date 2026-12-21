"""Deterministic canonical hash of gameplay-critical Map Pack rules."""

import hashlib
import json

from domain.map_pack import MapManifest, NodeLayer


def compute_map_rules_hash(manifest: MapManifest, nodes: NodeLayer) -> str:
    """Return a SHA-256 hex digest covering everything that affects match rules or board state.

    Includes `victoryCenters`, `startSeason`, `startYear`, powers, provinces (type, SC flag,
    homePower, coasts, symmetric army/fleet adjacencies), and `startingUnits`. Excludes
    cosmetic layers (`geometry`, `style`, `art`, `openings`), display `name`, `viewBox`, and
    `version` so borders, art, and labels can be improved on live maps without unlocking rules.
    """
    payload = {
        "victoryCenters": manifest.victory_centers,
        "startSeason": manifest.start_season,
        "startYear": manifest.start_year,
        "powers": sorted(
            (
                {
                    "id": p.id,
                    "name": p.name,
                    "shortName": p.short_name,
                    "adjective": p.adjective,
                }
                for p in nodes.powers
            ),
            key=lambda p: p["id"],
        ),
        "provinces": {
            pid: {
                "id": prov.id,
                "name": prov.name,
                "type": prov.type.value,
                "isSupplyCenter": prov.is_supply_center,
                "homePower": prov.home_power,
                "coasts": sorted(prov.coasts),
                "armyAdj": sorted(prov.army_adj),
                "fleetAdj": {k: sorted(v) for k, v in sorted(prov.fleet_adj.items())},
            }
            for pid, prov in sorted(nodes.provinces.items())
        },
        "startingUnits": sorted(
            (
                {
                    "id": u.id,
                    "power": u.power,
                    "unitType": u.unit_type.value,
                    "province": u.province,
                    "coast": u.coast,
                }
                for u in nodes.starting_units
            ),
            key=lambda u: u["id"],
        ),
    }
    encoded = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()
