"""Integration tests for `/api/studio/maps/*` authoring, secrecy, playtest, and publishing."""

import base64
from pathlib import Path

import pytest
from domain.ids import DEFAULT_MAP_ID
from engine.topology.registry import clear_topology_cache
from fastapi.testclient import TestClient
from main import app
from storage import map_store as map_store_mod
from storage.map_store import LocalFileMapStore
from tests.integration.security.helpers import alice_headers, bob_headers

client = TestClient(app)


@pytest.fixture(autouse=True)
def enable_map_studio_flag(monkeypatch: pytest.MonkeyPatch):
    """Enable the Map & Nation Creator Studio feature flag for studio integration tests."""
    monkeypatch.setenv("ENABLE_MAP_STUDIO", "true")


def _sample_studio_bundle(map_id: str = "studio_aegean") -> dict:
    return {
        "manifest": {
            "schemaVersion": 1,
            "id": map_id,
            "version": "1.0.0",
            "name": "Studio Aegean",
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
        },
        "nodes": {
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
                    "coasts": [],
                    "armyAdj": ["BOE"],
                    "fleetAdj": {"": ["BOE", "AEG"]},
                },
                "BOE": {
                    "id": "BOE",
                    "name": "Boeotia",
                    "type": "COAST",
                    "isSupplyCenter": True,
                    "homePower": None,
                    "coasts": [],
                    "armyAdj": ["ATH", "COR"],
                    "fleetAdj": {"": ["ATH", "COR", "AEG"]},
                },
                "COR": {
                    "id": "COR",
                    "name": "Corinth",
                    "type": "COAST",
                    "isSupplyCenter": True,
                    "homePower": "SPARTA",
                    "coasts": [],
                    "armyAdj": ["BOE"],
                    "fleetAdj": {"": ["BOE", "AEG"]},
                },
                "AEG": {
                    "id": "AEG",
                    "name": "Aegean Sea",
                    "type": "SEA",
                    "isSupplyCenter": False,
                    "homePower": None,
                    "coasts": [],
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
                    "coast": None,
                },
                {
                    "id": "SPA_F_COR",
                    "power": "SPARTA",
                    "unitType": "F",
                    "province": "COR",
                    "coast": None,
                },
            ],
        },
        "geometry": {
            "provinces": {
                "ATH": {"path": "M0,0 L150,0 L150,150 L0,150 Z"},
                "BOE": {"path": "M150,0 L280,0 L280,150 L150,150 Z"},
                "COR": {"path": "M280,0 L400,0 L400,150 L280,150 Z"},
                "AEG": {"path": "M0,150 L400,150 L400,300 L0,300 Z"},
            },
            "impassableShapes": [],
        },
        "style": {
            "theme": {
                "parchment": "#efd3b0",
                "neutralFill": "#f4d7b5",
                "neutralHoverFill": "#fffbeb",
                "seaFill": "#9ec5d6",
                "defaultFillOpacity": 0.5,
                "defaultHoverOpacity": 0.7,
                "defaultShiftOpacity": 0.55,
                "renderNativeBorders": True,
            },
            "typography": {
                t: {
                    "fontStyle": "normal",
                    "fontWeight": 700,
                    "uppercase": False,
                    "halo": True,
                }
                for t in ("LAND", "COAST", "SEA", "IMPASSABLE")
            },
            "powers": {
                "ATHENS": {
                    "color": "#2563eb",
                    "fillColor": "#60a5fa",
                    "borderColor": "#1d4ed8",
                    "lightBg": "#dbeafe",
                },
                "SPARTA": {
                    "color": "#dc2626",
                    "fillColor": "#f87171",
                    "borderColor": "#b91c1c",
                    "lightBg": "#fee2e2",
                },
            },
            "provinces": {
                "ATH": {"unit": [75, 75], "star": [55, 55]},
                "BOE": {"unit": [215, 75], "star": [195, 55]},
                "COR": {"unit": [340, 75], "star": [320, 55]},
                "AEG": {"unit": [200, 225]},
            },
            "coastTags": [],
        },
        "openings": {"openings": []},
    }


@pytest.fixture()
def isolated_map_store(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    repo_maps = Path(__file__).resolve().parents[4] / "maps"
    store = LocalFileMapStore(maps_dir=repo_maps, custom_dir=tmp_path / "custom_maps")
    monkeypatch.setattr(map_store_mod, "get_map_store", lambda: store)
    import api.maps as maps_api
    import api.studio as studio_api

    monkeypatch.setattr(maps_api, "get_map_store", lambda: store)
    monkeypatch.setattr(studio_api, "get_map_store", lambda: store)
    clear_topology_cache()
    yield store
    clear_topology_cache()


def test_studio_two_user_lifecycle_playtest_and_multiplayer_host(
    isolated_map_store, forget_games_made_by_test
):
    bundle = _sample_studio_bundle("studio_aegean")

    # Guest cannot create a draft
    assert client.post("/api/studio/maps", json=bundle).status_code == 401

    # Alice creates a private draft
    create_res = client.post("/api/studio/maps", json=bundle, headers=alice_headers())
    assert create_res.status_code == 201
    assert create_res.json()["meta"]["isPublic"] is False

    # Draft is invisible in public /api/maps and inaccessible to Bob
    assert not any(m["id"] == "studio_aegean" for m in client.get("/api/maps").json())
    assert client.get("/api/maps/studio_aegean", headers=bob_headers()).status_code == 404
    assert client.get("/api/studio/maps/studio_aegean", headers=bob_headers()).status_code == 404
    assert (
        client.put("/api/studio/maps/studio_aegean", json=bundle, headers=bob_headers()).status_code
        == 403
    )

    # Bundled europe_1901 cannot be mutated
    assert (
        client.delete(f"/api/studio/maps/{DEFAULT_MAP_ID}", headers=alice_headers()).status_code
        == 403
    )

    # Alice uploads a custom SVG flag and validates
    svg_b64 = base64.b64encode(
        b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 40"><rect width="60" height="40" fill="#2563eb"/></svg>'
    ).decode("ascii")
    upload_res = client.post(
        "/api/studio/maps/studio_aegean/assets",
        json={
            "assetPath": "flags/athens.svg",
            "contentType": "image/svg+xml",
            "contentBase64": svg_b64,
        },
        headers=alice_headers(),
    )
    assert upload_res.status_code == 200
    assert upload_res.json()["url"] == "/api/maps/studio_aegean/art/flags/athens.svg"

    bundle["style"]["powers"]["ATHENS"]["flag"] = {
        "kind": "svg",
        "asset": "art/flags/athens.svg",
    }
    assert (
        client.put(
            "/api/studio/maps/studio_aegean", json=bundle, headers=alice_headers()
        ).status_code
        == 200
    )

    val_res = client.post("/api/studio/maps/validate", json=bundle)
    assert val_res.status_code == 200
    assert val_res.json()["valid"] is True

    # Playtest in Sandbox and adjudicate a real move on the custom draft
    pt_res = client.post("/api/studio/maps/studio_aegean/playtest", headers=alice_headers())
    assert pt_res.status_code == 200
    pt_data = pt_res.json()
    gid = pt_data["state"]["game_id"]
    assert pt_data["state"]["map_id"] == "studio_aegean"
    assert pt_data["state"]["year"] == 431

    order_res = client.post(
        "/api/order",
        params={"game_id": gid},
        json={
            "order": {
                "unit_id": "ATH_A_ATH",
                "power": "ATHENS",
                "unit_type": "A",
                "origin": "ATH",
                "order_type": "MOVE",
                "target": "BOE",
            }
        },
        headers=alice_headers(),
    )
    assert order_res.status_code == 200

    adj_res = client.post(
        "/api/adjudicate",
        params={"game_id": gid},
        headers=alice_headers(),
    )
    assert adj_res.status_code == 200
    assert adj_res.json()["season"] == "Fall"
    assert any(u["id"] == "ATH_A_ATH" and u["province"] == "BOE" for u in adj_res.json()["units"])

    # Publish and host a multiplayer game on the published custom map
    pub_res = client.post("/api/studio/maps/studio_aegean/publish", headers=alice_headers())
    assert pub_res.status_code == 200
    assert pub_res.json()["summary"]["isPublic"] is True
    assert any(m["id"] == "studio_aegean" for m in client.get("/api/maps").json())

    # Bob can now read the published map and join Alice's custom-map game
    assert client.get("/api/maps/studio_aegean", headers=bob_headers()).status_code == 200
    host_res = client.post(
        "/api/games",
        json={
            "name": "Peloponnesian League",
            "map_id": "studio_aegean",
            "creator_power": "ATHENS",
            "user_id": "alice",
            "display_name": "Alice",
        },
        headers=alice_headers(),
    )
    assert host_res.status_code == 200
    mp_gid = host_res.json()["game_id"]
    assert host_res.json()["map_id"] == "studio_aegean"

    join_res = client.post(
        f"/api/games/{mp_gid}/join",
        json={"power": "SPARTA", "user_id": "bob", "display_name": "Bob"},
        headers=bob_headers(),
    )
    assert join_res.status_code == 200
    assert join_res.json()["state"]["map_id"] == "studio_aegean"


def test_studio_stores_and_serves_rewritten_svg(isolated_map_store):
    """What a map stores is the markup written from its parsed elements, not the text sent."""
    bundle = _sample_studio_bundle("studio_clean")
    tag = {"id": "NC", "text": "NC", "svg": "<!-- note --><text>NC</text>"}
    bundle["style"]["coastTags"] = [tag]
    base = "/api/studio/maps"
    created = client.post(base, json=bundle, headers=alice_headers())
    assert created.status_code == 201
    updated = client.put(f"{base}/studio_clean", json=bundle, headers=alice_headers())
    assert updated.status_code == 200
    served = client.get("/api/maps/studio_clean/style", headers=alice_headers())
    for style in (created.json()["style"], updated.json()["style"], served.json()):
        assert [t["svg"] for t in style["coastTags"]] == ["<text>NC</text>"]

    svg = b'<svg xmlns="http://www.w3.org/2000/svg"><!-- note --><g /></svg>'
    upload = {
        "assetPath": "defs.svg",
        "contentType": "image/svg+xml",
        "contentBase64": base64.b64encode(svg).decode("ascii"),
    }
    sent = client.post(f"{base}/studio_clean/assets", json=upload, headers=alice_headers())
    assert sent.status_code == 200
    art = client.get("/api/maps/studio_clean/art/defs.svg", headers=alice_headers())
    assert art.content == b'<svg xmlns="http://www.w3.org/2000/svg"><g /></svg>'

    tag["svg"] = "<style>.a{fill:red}</style>"
    refused = client.put(f"{base}/studio_clean", json=bundle, headers=alice_headers())
    assert refused.status_code == 400


def test_studio_rules_lock_and_safe_published_updates(
    isolated_map_store, forget_games_made_by_test, monkeypatch: pytest.MonkeyPatch
):
    import copy

    import api.studio_guards as studio_guards
    from storage.supabase_http import SupabaseUnavailable

    bundle = _sample_studio_bundle("studio_lock_test")

    # Alice creates & publishes a map; with 0 multiplayer matches it stays unlocked
    assert client.post("/api/studio/maps", json=bundle, headers=alice_headers()).status_code == 201
    assert (
        client.post(
            "/api/studio/maps/studio_lock_test/publish", headers=alice_headers()
        ).status_code
        == 200
    )

    # Solo sandbox playtest does NOT lock rules
    pt_res = client.post("/api/studio/maps/studio_lock_test/playtest", headers=alice_headers())
    assert pt_res.status_code == 200
    unlocked_detail = client.get(
        "/api/studio/maps/studio_lock_test", headers=alice_headers()
    ).json()
    assert unlocked_detail["meta"]["rulesLocked"] is False

    # Node/rule edit still works while 0 multiplayer matches exist
    tweaked = copy.deepcopy(bundle)
    tweaked["manifest"]["victoryCenters"] = 2
    assert (
        client.put(
            "/api/studio/maps/studio_lock_test", json=tweaked, headers=alice_headers()
        ).status_code
        == 200
    )

    # Invalid update to an already-published map is rejected with 422
    broken = copy.deepcopy(tweaked)
    broken["geometry"]["provinces"].pop("AEG")
    assert (
        client.put(
            "/api/studio/maps/studio_lock_test", json=broken, headers=alice_headers()
        ).status_code
        == 422
    )

    # Hosting a real multiplayer match locks the map's rules and blocks deletion
    host_res = client.post(
        "/api/games",
        json={
            "name": "Locked League",
            "map_id": "studio_lock_test",
            "creator_power": "ATHENS",
            "user_id": "alice",
            "display_name": "Alice",
        },
        headers=alice_headers(),
    )
    assert host_res.status_code == 200

    alice_detail = client.get("/api/studio/maps/studio_lock_test", headers=alice_headers()).json()
    assert alice_detail["meta"]["rulesLocked"] is True

    # Non-owner Bob never receives lock state about Alice's map
    bob_detail = client.get("/api/studio/maps/studio_lock_test", headers=bob_headers()).json()
    assert bob_detail["meta"]["rulesLocked"] is False
    assert (
        client.put(
            "/api/studio/maps/studio_lock_test", json=tweaked, headers=bob_headers()
        ).status_code
        == 403
    )

    # Cosmetic update (display name / border style) succeeds in place
    cosmetic = copy.deepcopy(tweaked)
    cosmetic["manifest"]["name"] = "Studio Lock Test Remastered"
    cosmetic["style"]["theme"]["seaFill"] = "#77b5cc"
    cosmetic_res = client.put(
        "/api/studio/maps/studio_lock_test", json=cosmetic, headers=alice_headers()
    )
    assert cosmetic_res.status_code == 200
    assert cosmetic_res.json()["meta"]["rulesLocked"] is True

    # Node/rule change is rejected with 409 RULES_LOCKED
    rule_edit = copy.deepcopy(cosmetic)
    rule_edit["nodes"]["provinces"]["BOE"]["name"] = "New Boeotia"
    lock_res = client.put(
        "/api/studio/maps/studio_lock_test", json=rule_edit, headers=alice_headers()
    )
    assert lock_res.status_code == 409
    assert lock_res.headers.get("X-Studio-Error") == "RULES_LOCKED"

    # Hard delete is blocked with 409 MAP_IN_USE, while unpublish still works
    del_res = client.delete("/api/studio/maps/studio_lock_test", headers=alice_headers())
    assert del_res.status_code == 409
    assert del_res.headers.get("X-Studio-Error") == "MAP_IN_USE"
    unpub_res = client.post("/api/studio/maps/studio_lock_test/unpublish", headers=alice_headers())
    assert unpub_res.status_code == 200
    assert unpub_res.json()["summary"]["isPublic"] is False
    assert unpub_res.json()["summary"]["rulesLocked"] is True

    # Usage-check outage fails closed with 503 instead of silently allowing mutation
    def _boom(_map_id: str) -> bool:
        raise SupabaseUnavailable("down")

    monkeypatch.setattr(studio_guards, "has_multiplayer_games", _boom)
    assert (
        client.delete("/api/studio/maps/studio_lock_test", headers=alice_headers()).status_code
        == 503
    )


def test_studio_art_upload_round_trip_preserves_canonical_refs(isolated_map_store):
    """Studio keeps canonical art/ paths across PUT/GET/PUT and resolves them on public /api/maps."""
    bundle = _sample_studio_bundle("studio_art_rt")
    assert client.post("/api/studio/maps", json=bundle, headers=alice_headers()).status_code == 201

    png_b64 = base64.b64encode(
        b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15c4\x00\x00\x00\rIDATx\x9cc`\x00\x00\x00\x02\x00\x01H\xaf\xa4q\x00\x00\x00\x00IEND\xaeB`\x82"
    ).decode("ascii")
    bg_up = client.post(
        "/api/studio/maps/studio_art_rt/assets",
        json={"assetPath": "background.png", "contentType": "image/png", "contentBase64": png_b64},
        headers=alice_headers(),
    )
    assert bg_up.status_code == 200
    assert bg_up.json()["assetPath"] == "art/background.png"

    svg_b64 = base64.b64encode(
        b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 40"><rect width="60" height="40" fill="#dc2626"/></svg>'
    ).decode("ascii")
    flag_up = client.post(
        "/api/studio/maps/studio_art_rt/assets",
        json={
            "assetPath": "flags/athens.svg",
            "contentType": "image/svg+xml",
            "contentBase64": svg_b64,
        },
        headers=alice_headers(),
    )
    assert flag_up.status_code == 200
    assert flag_up.json()["assetPath"] == "art/flags/athens.svg"

    bundle["manifest"]["layers"]["art"]["background"] = {
        "kind": "image",
        "asset": bg_up.json()["assetPath"],
    }
    bundle["style"]["powers"]["ATHENS"]["flag"] = {
        "kind": "svg",
        "asset": flag_up.json()["assetPath"],
    }
    put1 = client.put("/api/studio/maps/studio_art_rt", json=bundle, headers=alice_headers())
    assert put1.status_code == 200
    assert put1.json()["manifest"]["layers"]["art"]["background"]["asset"] == "art/background.png"
    assert put1.json()["style"]["powers"]["ATHENS"]["flag"]["asset"] == "art/flags/athens.svg"

    fetched = client.get("/api/studio/maps/studio_art_rt", headers=alice_headers())
    assert fetched.status_code == 200
    assert (
        fetched.json()["manifest"]["layers"]["art"]["background"]["asset"] == "art/background.png"
    )
    assert fetched.json()["style"]["powers"]["ATHENS"]["flag"]["asset"] == "art/flags/athens.svg"

    # Re-saving the fetched Studio bundle succeeds with 200 (even with legacy /api/maps/<id>/art/ URLs)
    resave_payload = {
        k: fetched.json()[k] for k in ("manifest", "nodes", "geometry", "style", "openings")
    }
    put2 = client.put(
        "/api/studio/maps/studio_art_rt", json=resave_payload, headers=alice_headers()
    )
    assert put2.status_code == 200

    # Public /api/maps/{id} still resolves both to versioned /api/maps/{id}/art/* URLs
    pub_manifest = client.get("/api/maps/studio_art_rt", headers=alice_headers())
    assert pub_manifest.status_code == 200
    assert (
        "/api/maps/studio_art_rt/art/background.png"
        in pub_manifest.json()["layers"]["art"]["background"]["asset"]
    )
    assert (
        "/api/maps/studio_art_rt/art/flags/athens.svg"
        in pub_manifest.json()["layers"]["flags"]["ATHENS"]["asset"]
    )
