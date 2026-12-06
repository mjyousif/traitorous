"""Integration test for custom non-European map matches, lobby map_id, and /api/maps ETag caching."""

import json
from pathlib import Path

from domain.ids import DEFAULT_MAP_ID
from engine.topology.registry import clear_topology_cache
from fastapi.testclient import TestClient
from main import app
from storage import map_store as map_store_mod
from tests.integration.security.helpers import alice_headers, bob_headers

client = TestClient(app)


def _write_custom_map(maps_dir: Path, map_id: str = "aegean_int") -> None:
    root = maps_dir / map_id
    (root / "art").mkdir(parents=True, exist_ok=True)
    (root / "art" / "bg.svg").write_text(
        "<svg xmlns='http://www.w3.org/2000/svg'/>", encoding="utf-8"
    )

    (root / "manifest.json").write_text(
        json.dumps(
            {
                "schemaVersion": 1,
                "id": map_id,
                "version": "1.0.0",
                "name": "Aegean Test",
                "viewBox": {"x": 0, "y": 0, "width": 400, "height": 300},
                "victoryCenters": 3,
                "startSeason": "Spring",
                "startYear": 431,
                "layers": {
                    "nodes": "nodes.json",
                    "geometry": "geometry.json",
                    "style": "style.json",
                    "art": {"background": {"kind": "svg", "asset": "art/bg.svg"}},
                },
            }
        ),
        encoding="utf-8",
    )
    (root / "nodes.json").write_text(
        json.dumps(
            {
                "powers": [
                    {
                        "id": "ATHENS",
                        "name": "Athens",
                        "shortName": "Athens",
                        "adjective": "Athenian",
                    },
                    {
                        "id": "SPARTA",
                        "name": "Sparta",
                        "shortName": "Sparta",
                        "adjective": "Spartan",
                    },
                ],
                "provinces": {
                    "ATH": {
                        "id": "ATH",
                        "name": "Attica",
                        "type": "COAST",
                        "isSupplyCenter": True,
                        "homePower": "ATHENS",
                        "armyAdj": ["COR", "BOE"],
                        "fleetAdj": {"": ["COR", "BOE", "AEG"]},
                    },
                    "BOE": {
                        "id": "BOE",
                        "name": "Boeotia",
                        "type": "COAST",
                        "isSupplyCenter": True,
                        "armyAdj": ["ATH", "COR"],
                        "fleetAdj": {"": ["ATH", "COR", "AEG"]},
                    },
                    "COR": {
                        "id": "COR",
                        "name": "Corinth",
                        "type": "COAST",
                        "isSupplyCenter": True,
                        "homePower": "SPARTA",
                        "armyAdj": ["ATH", "BOE"],
                        "fleetAdj": {"": ["ATH", "BOE", "AEG"]},
                    },
                    "AEG": {
                        "id": "AEG",
                        "name": "Aegean Sea",
                        "type": "SEA",
                        "armyAdj": [],
                        "fleetAdj": {"": ["ATH", "BOE", "COR"]},
                    },
                },
                "startingUnits": [
                    {
                        "id": "ATH_A_ATH",
                        "power": "ATHENS",
                        "unitType": "A",
                        "province": "ATH",
                    },
                    {
                        "id": "SPA_A_COR",
                        "power": "SPARTA",
                        "unitType": "A",
                        "province": "COR",
                    },
                ],
            }
        ),
        encoding="utf-8",
    )
    (root / "geometry.json").write_text(
        json.dumps(
            {
                "provinces": {
                    pid: {"path": "M0,0 L10,0 L10,10 Z"} for pid in ("ATH", "BOE", "COR", "AEG")
                },
                "impassableShapes": [],
            }
        ),
        encoding="utf-8",
    )
    typo = {"fontStyle": "normal", "fontWeight": 600, "uppercase": False, "halo": False}
    p_style = {
        "color": "#2563eb",
        "fillColor": "#60a5fa",
        "borderColor": "#1d4ed8",
        "lightBg": "#dbeafe",
        "uiColor": "#3b82f6",
    }
    (root / "style.json").write_text(
        json.dumps(
            {
                "theme": {
                    "parchment": "#f4ead5",
                    "neutralFill": "#dfd3b8",
                    "neutralHoverFill": "#d2c3a2",
                    "seaFill": "#bdd7ea",
                    "defaultFillOpacity": 0.6,
                    "defaultHoverOpacity": 0.72,
                    "defaultShiftOpacity": 0.8,
                },
                "typography": {"LAND": typo, "COAST": typo, "SEA": typo, "IMPASSABLE": typo},
                "powers": {"ATHENS": p_style, "SPARTA": {**p_style, "color": "#dc2626"}},
                "provinces": {pid: {"unit": [50, 50]} for pid in ("ATH", "BOE", "COR", "AEG")},
                "coastTags": [],
            }
        ),
        encoding="utf-8",
    )


def test_custom_map_match_creation_browse_mine_and_etag_304(
    tmp_path: Path, monkeypatch, forget_games_made_by_test
):
    _write_custom_map(tmp_path, "aegean_int")
    monkeypatch.setenv("MAPS_DIR", str(tmp_path))
    monkeypatch.setenv("MAP_STORE_BACKEND", "local")
    map_store_mod.get_map_store.cache_clear()
    clear_topology_cache()
    try:
        # /api/maps ETag + 304 Not Modified
        manifest_res = client.get("/api/maps/aegean_int")
        assert manifest_res.status_code == 200
        etag = manifest_res.headers.get("etag")
        assert etag
        cached_res = client.get("/api/maps/aegean_int", headers={"If-None-Match": etag})
        assert cached_res.status_code == 304

        nodes_res = client.get("/api/maps/aegean_int/nodes")
        assert nodes_res.status_code == 200
        assert (
            client.get(
                "/api/maps/aegean_int/nodes", headers={"If-None-Match": nodes_res.headers["etag"]}
            ).status_code
            == 304
        )

        # Create campaign using custom map_id
        res = client.post(
            "/api/games",
            json={"name": "Peloponnesian War", "map_id": "aegean_int", "creator_power": "ATHENS"},
            headers=alice_headers(),
        )
        assert res.status_code == 200
        created = res.json()
        gid = created["game_id"]
        assert created["map_id"] == "aegean_int"
        assert created["year"] == 431
        game_res = client.get(f"/api/game?game_id={gid}", headers=alice_headers())
        assert game_res.status_code == 200
        assert len(game_res.json()["state"]["units"]) == 2

        # Browse before Sparta is claimed: filter open countries=SPARTA & year=431
        browse_res = client.get(
            "/api/games/browse", params={"countries": "SPARTA", "seats": "open", "year": 431}
        )
        assert browse_res.status_code == 200
        rows = [r for r in browse_res.json()["games"] if r["game_id"] == gid]
        assert len(rows) == 1
        assert rows[0]["map_id"] == "aegean_int"

        join_res = client.post(
            f"/api/games/{gid}/join", json={"power": "SPARTA"}, headers=bob_headers()
        )
        assert join_res.status_code == 200

        mine_res = client.get("/api/games/mine", headers=alice_headers())
        assert mine_res.status_code == 200
        my_rows = [r for r in mine_res.json() if r["game_id"] == gid]
        assert len(my_rows) == 1 and my_rows[0]["map_id"] == "aegean_int"

        # Invalid map_id cleanly returns 404
        bad_res = client.post(
            "/api/games",
            json={"name": "Missing", "map_id": "nonexistent_map", "creator_power": "ATHENS"},
            headers=alice_headers(),
        )
        assert bad_res.status_code == 404
    finally:
        monkeypatch.undo()
        map_store_mod.get_map_store.cache_clear()
        clear_topology_cache()
        get_res = client.get(f"/api/maps/{DEFAULT_MAP_ID}")
        assert get_res.status_code == 200
