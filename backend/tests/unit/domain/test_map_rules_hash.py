"""Unit tests for canonical Map Pack rules fingerprinting."""

from domain.map_pack import MapManifest, NodeLayer
from domain.map_rules_hash import compute_map_rules_hash


def _sample_manifest(**overrides) -> MapManifest:
    data = {
        "schemaVersion": 1,
        "id": "hash_test",
        "version": "1.0.0",
        "name": "Hash Test",
        "viewBox": {"x": 0, "y": 0, "width": 400, "height": 300},
        "victoryCenters": 3,
        "startSeason": "Spring",
        "startYear": 431,
        "layers": {
            "nodes": "nodes.json",
            "geometry": "geometry.json",
            "style": "style.json",
            "art": {},
        },
    }
    data.update(overrides)
    return MapManifest.model_validate(data)


def _sample_nodes(*, reverse: bool = False, victory_sc: bool = True) -> NodeLayer:
    powers = [
        {"id": "ATHENS", "name": "Athens", "shortName": "Athens", "adjective": "Athenian"},
        {"id": "SPARTA", "name": "Sparta", "shortName": "Sparta", "adjective": "Spartan"},
    ]
    provinces = {
        "ATH": {
            "id": "ATH",
            "name": "Attica",
            "type": "COAST",
            "isSupplyCenter": victory_sc,
            "homePower": "ATHENS",
            "coasts": [],
            "armyAdj": ["COR", "BOE"] if reverse else ["BOE", "COR"],
            "fleetAdj": {"": ["BOE"]},
        },
        "BOE": {
            "id": "BOE",
            "name": "Boeotia",
            "type": "COAST",
            "isSupplyCenter": True,
            "homePower": None,
            "coasts": [],
            "armyAdj": ["ATH"],
            "fleetAdj": {"": ["ATH"]},
        },
        "COR": {
            "id": "COR",
            "name": "Corinth",
            "type": "LAND",
            "isSupplyCenter": True,
            "homePower": "SPARTA",
            "coasts": [],
            "armyAdj": ["ATH"],
            "fleetAdj": {},
        },
    }
    units = [
        {"id": "U1", "power": "ATHENS", "unitType": "A", "province": "ATH", "coast": None},
        {"id": "U2", "power": "SPARTA", "unitType": "A", "province": "COR", "coast": None},
    ]
    if reverse:
        powers = list(reversed(powers))
        provinces = dict(reversed(list(provinces.items())))
        units = list(reversed(units))
    return NodeLayer.model_validate(
        {"powers": powers, "provinces": provinces, "startingUnits": units}
    )


def test_rules_hash_ignores_cosmetic_manifest_fields_and_key_order():
    base = compute_map_rules_hash(_sample_manifest(), _sample_nodes())
    reordered = compute_map_rules_hash(
        _sample_manifest(
            name="Renamed Theater",
            version="1.2.3",
            viewBox={"x": 10, "y": 10, "width": 800, "height": 600},
        ),
        _sample_nodes(reverse=True),
    )
    assert base == reordered


def test_rules_hash_changes_on_rule_or_node_mutations():
    base = compute_map_rules_hash(_sample_manifest(), _sample_nodes())
    assert base != compute_map_rules_hash(_sample_manifest(victoryCenters=4), _sample_nodes())
    assert base != compute_map_rules_hash(_sample_manifest(startYear=432), _sample_nodes())
    assert base != compute_map_rules_hash(_sample_manifest(), _sample_nodes(victory_sc=False))
