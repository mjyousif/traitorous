"""Integration tests for `/api/studio/maps/*` authoring, secrecy, playtest, and publishing."""

from pathlib import Path

import pytest
from domain.ids import DEFAULT_MAP_ID
from engine.topology.registry import clear_topology_cache
from fastapi.testclient import TestClient
from main import app
from storage import map_store as map_store_mod
from storage.map_store import LocalFileMapStore
from tests.integration.security.helpers import ALICE_ID, alice_headers, bob_headers

client = TestClient(app)

_FLAG_DESIGN = {
    "pattern": "nordic-cross",
    "primaryColor": "#2563eb",
    "secondaryColor": "#f8fafc",
    "tertiaryColor": "#1e293b",
    "emblem": "star",
    "emblemColor": "#fbbf24",
}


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
                },
                "SPARTA": {
                    "color": "#dc2626",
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

    # Alice designs a flag and validates
    bundle["style"]["powers"]["ATHENS"]["flagDesign"] = _FLAG_DESIGN
    assert (
        client.put(
            "/api/studio/maps/studio_aegean", json=bundle, headers=alice_headers()
        ).status_code
        == 200
    )

    # Signed-out Studio users can still validate drafts (rate-limited per IP against anonymous bursts)
    import api.studio as studio_api

    studio_api.STUDIO_VALIDATE_LIMITER.reset()
    anon_val = client.post("/api/studio/maps/validate", json=bundle)
    assert anon_val.status_code == 200
    assert anon_val.json()["valid"] is True

    val_res = client.post("/api/studio/maps/validate", json=bundle, headers=alice_headers())
    assert val_res.status_code == 200
    assert val_res.json()["valid"] is True

    # Draft cannot be used by non-authors via sandboxes/scenarios or hosted as a match by anyone
    bob_eu = client.post(
        "/api/games/new-sandbox",
        json={"map_id": DEFAULT_MAP_ID, "name": "bob_eu"},
        headers=bob_headers(),
    )
    assert bob_eu.status_code == 200
    bob_sbx = bob_eu.json()["game_id"]
    assert (
        client.post(
            "/api/games/new-sandbox",
            json={"map_id": "studio_aegean", "name": "probe"},
            headers=bob_headers(),
        ).status_code
        == 404
    )
    assert (
        client.post(
            "/api/games/solo-sandbox",
            params={"map_id": "studio_aegean"},
            headers=bob_headers(),
        ).status_code
        == 404
    )
    assert (
        client.post(
            "/api/scenario",
            params={"game_id": bob_sbx},
            json={"scenario_id": "studio_aegean_start", "map_id": "studio_aegean"},
            headers=bob_headers(),
        ).status_code
        == 404
    )
    for hdrs in (alice_headers(), bob_headers()):
        assert (
            client.post(
                "/api/games",
                json={"name": "Draft Match", "map_id": "studio_aegean", "creator_power": "ATHENS"},
                headers=hdrs,
            ).status_code
            == 404
        )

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

    # Raw authorId UUID is visible only to the owner, scrubbed for everyone else
    anon_templates = client.get("/api/studio/maps").json()["templates"]
    aegean_anon = next(t for t in anon_templates if t["id"] == "studio_aegean")
    assert aegean_anon["authorId"] is None
    bob_detail = client.get("/api/studio/maps/studio_aegean", headers=bob_headers()).json()
    assert bob_detail["meta"]["authorId"] is None
    alice_detail = client.get("/api/studio/maps/studio_aegean", headers=alice_headers()).json()
    assert alice_detail["meta"]["authorId"] == ALICE_ID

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


def test_studio_has_no_file_upload(isolated_map_store):
    bundle = _sample_studio_bundle("studio_no_upload")
    assert client.post("/api/studio/maps", json=bundle, headers=alice_headers()).status_code == 201
    res = client.post(
        "/api/studio/maps/studio_no_upload/assets",
        json={
            "assetPath": "background.svg",
            "contentType": "image/svg+xml",
            "contentBase64": "PHN2Zy8+",
        },
        headers=alice_headers(),
    )
    assert res.status_code in (404, 405)


def test_studio_keeps_art_a_map_already_has(isolated_map_store):
    """A map whose art was uploaded before uploads were removed still saves and serves it."""
    bundle = _sample_studio_bundle("studio_art_rt")
    assert client.post("/api/studio/maps", json=bundle, headers=alice_headers()).status_code == 201
    flag = b'<svg xmlns="http://www.w3.org/2000/svg"><g /></svg>'
    isolated_map_store.upload_art_asset("studio_art_rt", "background.png", b"png")
    isolated_map_store.upload_art_asset("studio_art_rt", "flags/athens.svg", flag)

    # A served address is stored as the canonical path.
    bundle["manifest"]["layers"]["art"]["background"] = {
        "kind": "image",
        "asset": "/api/maps/studio_art_rt/art/background.png?v=1",
    }
    bundle["style"]["powers"]["ATHENS"]["flag"] = {"kind": "svg", "asset": "art/flags/athens.svg"}
    url = "/api/studio/maps/studio_art_rt"
    assert client.put(url, json=bundle, headers=alice_headers()).status_code == 200

    fetched = client.get(url, headers=alice_headers()).json()
    assert fetched["manifest"]["layers"]["art"]["background"]["asset"] == "art/background.png"
    assert fetched["style"]["powers"]["ATHENS"]["flag"]["asset"] == "art/flags/athens.svg"
    resave = {k: fetched[k] for k in ("manifest", "nodes", "geometry", "style", "openings")}
    assert client.put(url, json=resave, headers=alice_headers()).status_code == 200

    layers = client.get("/api/maps/studio_art_rt", headers=alice_headers()).json()["layers"]
    assert "/api/maps/studio_art_rt/art/background.png" in layers["art"]["background"]["asset"]
    served = client.get(layers["flags"]["ATHENS"]["asset"], headers=alice_headers())
    assert served.content == flag


def test_studio_round_trips_the_crop_and_flag_design(isolated_map_store):
    """What Studio needs to reopen a map is saved with it, and players get the flag design."""
    bundle = _sample_studio_bundle("studio_crop")
    crop = {
        "bbox": {"minLon": -10, "minLat": 30, "maxLon": 40, "maxLat": 48},
        "resolution": "50m",
        "maxVertices": 3600,
        "layers": ["rivers", "borders"],
    }
    bundle["geometry"]["crop"] = crop
    bundle["style"]["powers"]["ATHENS"]["flagDesign"] = _FLAG_DESIGN
    assert client.post("/api/studio/maps", json=bundle, headers=alice_headers()).status_code == 201

    fetched = client.get("/api/studio/maps/studio_crop", headers=alice_headers()).json()
    assert fetched["geometry"]["crop"] == crop
    style = client.get("/api/maps/studio_crop/style", headers=alice_headers()).json()
    assert style["powers"]["ATHENS"]["flagDesign"] == _FLAG_DESIGN


@pytest.mark.parametrize(
    "layer,patch",
    [
        ("flag", {"primaryColor": '"/><script>alert(1)</script>'}),
        ("flag", {"emblemColor": "url(https://evil.example/x)"}),
        ("flag", {"pattern": "<g/>"}),
        ("crop", {"resolution": "../secret"}),
        ("crop", {"maxVertices": 10_000_000}),
        ("crop", {"bbox": {"minLon": 40, "minLat": 30, "maxLon": -10, "maxLat": 48}}),
    ],
)
def test_studio_refuses_unsafe_flag_designs_and_crops(isolated_map_store, layer: str, patch: dict):
    bundle = _sample_studio_bundle("studio_unsafe")
    if layer == "flag":
        bundle["style"]["powers"]["ATHENS"]["flagDesign"] = {**_FLAG_DESIGN, **patch}
    else:
        bundle["geometry"]["crop"] = {
            "bbox": {"minLon": -10, "minLat": 30, "maxLon": 40, "maxLat": 48},
            "resolution": "50m",
            "maxVertices": 3600,
            "layers": [],
            **patch,
        }
    res = client.post("/api/studio/maps", json=bundle, headers=alice_headers())
    assert res.status_code == 422


def test_unauthenticated_playtest_returns_404_for_draft_and_missing(isolated_map_store):
    bundle = _sample_studio_bundle("studio_secret_draft")
    assert client.post("/api/studio/maps", json=bundle, headers=alice_headers()).status_code == 201

    draft_res = client.post("/api/studio/maps/studio_secret_draft/playtest")
    missing_res = client.post("/api/studio/maps/does_not_exist_slug/playtest")
    assert draft_res.status_code == 404
    assert missing_res.status_code == 404


def test_unauthenticated_validate_is_rate_limited(isolated_map_store):
    import api.studio as studio_api

    bundle = _sample_studio_bundle("studio_rate_check")
    studio_api.STUDIO_VALIDATE_LIMITER.reset()
    try:
        for _ in range(studio_api.STUDIO_VALIDATE_LIMITER.limit):
            assert client.post("/api/studio/maps/validate", json=bundle).status_code == 200
        assert client.post("/api/studio/maps/validate", json=bundle).status_code == 429
        # Signed-in creators are not blocked by the anonymous per-IP validation cap.
        assert (
            client.post(
                "/api/studio/maps/validate", json=bundle, headers=alice_headers()
            ).status_code
            == 200
        )
    finally:
        studio_api.STUDIO_VALIDATE_LIMITER.reset()


def test_studio_skins_round_trip_and_strip_art(isolated_map_store):
    bundle = _sample_studio_bundle("studio_styled")
    bundle["manifest"]["skins"] = [
        {
            "id": "table",
            "name": "Map Table",
            "art": {"background": {"kind": "image", "asset": "art/skins/table/background.webp"}},
            "style": {"theme": {"seaFill": "#0b1a26"}},
        },
        {"id": "classic", "name": "Classic"},
    ]
    bundle["manifest"]["defaultSkin"] = "table"

    create_res = client.post("/api/studio/maps", json=bundle, headers=alice_headers())
    assert create_res.status_code == 201
    created = create_res.json()
    assert [s["id"] for s in created["manifest"]["skins"]] == ["table", "classic"]
    assert created["manifest"]["defaultSkin"] == "table"
    assert created["manifest"]["skins"][0]["art"]["background"] is None

    studio_res = client.get("/api/studio/maps/studio_styled", headers=alice_headers())
    assert studio_res.status_code == 200
    assert [s["id"] for s in studio_res.json()["manifest"]["skins"]] == ["table", "classic"]
    assert studio_res.json()["manifest"]["defaultSkin"] == "table"
    assert studio_res.json()["manifest"]["skins"][0]["art"]["background"] is None

    map_res = client.get("/api/maps/studio_styled", headers=alice_headers())
    assert map_res.status_code == 200
    assert [s["id"] for s in map_res.json()["skins"]] == ["table", "classic"]
    assert map_res.json()["defaultSkin"] == "table"
    assert map_res.json()["skins"][0]["art"]["background"] is None


def test_playtest_is_rate_limited_for_signed_in_and_guest():
    import api.studio as studio_api
    from storage.ephemeral_maps import clear_ephemeral_maps

    bundle = _sample_studio_bundle("studio_playtest_limit")
    studio_api.STUDIO_PLAYTEST_LIMITER.reset()
    clear_ephemeral_maps()
    try:
        for _ in range(studio_api.STUDIO_PLAYTEST_LIMITER.limit):
            assert (
                client.post(
                    "/api/studio/maps/playtest", json=bundle, headers=alice_headers()
                ).status_code
                == 200
            )
        assert (
            client.post(
                "/api/studio/maps/playtest", json=bundle, headers=alice_headers()
            ).status_code
            == 429
        )
        # Saved-map playtest shares the same per-caller limiter.
        assert (
            client.post(
                "/api/studio/maps/studio_playtest_limit/playtest", headers=alice_headers()
            ).status_code
            == 429
        )
    finally:
        studio_api.STUDIO_PLAYTEST_LIMITER.reset()
        clear_ephemeral_maps()


def test_oversized_studio_bundle_is_rejected_with_413(isolated_map_store):
    import api.studio_guards as studio_guards

    oversized = _sample_studio_bundle("studio_huge")
    oversized["manifest"]["name"] = "x" * (studio_guards.MAX_STUDIO_BUNDLE_BYTES + 100)
    assert client.post("/api/studio/maps/validate", json=oversized).status_code == 413
    assert client.post("/api/studio/maps/playtest", json=oversized).status_code == 413


def test_per_user_saved_map_cap(isolated_map_store, monkeypatch: pytest.MonkeyPatch):
    import api.studio_guards as studio_guards

    monkeypatch.setattr(studio_guards, "MAX_STUDIO_MAPS_PER_USER", 1)
    first = client.post(
        "/api/studio/maps",
        json=_sample_studio_bundle("studio_cap_one"),
        headers=alice_headers(),
    )
    assert first.status_code == 201
    second = client.post(
        "/api/studio/maps",
        json=_sample_studio_bundle("studio_cap_two"),
        headers=alice_headers(),
    )
    assert second.status_code == 400
    assert "maximum" in second.json()["detail"].lower()
