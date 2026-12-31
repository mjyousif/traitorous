"""Integration tests for runtime feature flags (`GET /api/features` & Studio publish gate)."""

import json
from pathlib import Path

import features
import pytest
from fastapi.testclient import TestClient
from main import app
from security.auth_rate_limit import STUDIO_PLAYTEST_LIMITER, STUDIO_WRITE_LIMITER
from storage.ephemeral_maps import clear_ephemeral_maps
from tests.integration.api.test_studio_maps import _sample_studio_bundle
from tests.integration.security.helpers import alice_headers, bob_headers

client = TestClient(app)


_AGENT = {
    "name": "Traitorous Copyright Agent",
    "address": "PO Box 1, Springfield, IL 62701, USA",
    "phone": "+1 555 0100",
    "email": "copyright@example.com",
    "designation": "DMCA-1234567",
}


@pytest.fixture(autouse=True)
def agent_file(monkeypatch: pytest.MonkeyPatch, tmp_path: Path):
    """Point the DMCA agent at a temp file, unregistered (all null) to start with."""
    path = tmp_path / "copyright_agent.json"
    path.write_text(json.dumps({key: None for key in _AGENT}), encoding="utf-8")
    monkeypatch.setattr(features, "COPYRIGHT_AGENT_PATH", path)
    monkeypatch.delenv("ENABLE_AERO_THEME", raising=False)
    return path


_WRITE_ENDPOINTS = [
    ("POST", "/api/studio/maps"),
    ("PUT", "/api/studio/maps/custom_test"),
    ("DELETE", "/api/studio/maps/custom_test"),
    ("POST", "/api/studio/maps/custom_test/publish"),
]


def test_features_defaults_to_public_studio_and_gated_publish(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv("ENABLE_MAP_STUDIO", raising=False)
    res = client.get("/api/features")
    assert res.status_code == 200
    assert res.json() == {
        "map_studio": True,
        "map_studio_publish": False,
        "aero_theme": False,
        "copyright_agent": None,
    }
    assert res.headers.get("cache-control") == "no-store"


@pytest.mark.parametrize("raw_value", [None, "", "false", "0", "no", "off", "maybe"])
@pytest.mark.parametrize("method,path", _WRITE_ENDPOINTS)
def test_studio_write_endpoints_return_403_when_flag_disabled(
    monkeypatch: pytest.MonkeyPatch,
    raw_value: str | None,
    method: str,
    path: str,
):
    if raw_value is None:
        monkeypatch.delenv("ENABLE_MAP_STUDIO", raising=False)
    else:
        monkeypatch.setenv("ENABLE_MAP_STUDIO", raw_value)

    feat_res = client.get("/api/features")
    assert feat_res.status_code == 200
    assert feat_res.json() == {
        "map_studio": True,
        "map_studio_publish": False,
        "aero_theme": False,
        "copyright_agent": None,
    }

    kwargs = {"json": _sample_studio_bundle("custom_test")} if method in ("POST", "PUT") else {}
    res = client.request(method, path, headers=alice_headers(), **kwargs)
    assert res.status_code == 403


def test_studio_authoring_remains_public_when_publish_flag_disabled(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.delenv("ENABLE_MAP_STUDIO", raising=False)
    res = client.get("/api/studio/maps", headers=alice_headers())
    assert res.status_code == 200
    assert "templates" in res.json()


def test_unpublish_remains_allowed_when_flag_disabled(monkeypatch: pytest.MonkeyPatch):
    """Authors can always revert a published map back to private even with the flag off."""
    monkeypatch.delenv("ENABLE_MAP_STUDIO", raising=False)
    res = client.post("/api/studio/maps/does_not_exist/unpublish", headers=alice_headers())
    assert res.status_code == 404


def test_ephemeral_playtest_works_while_writes_are_gated(monkeypatch: pytest.MonkeyPatch):
    """Guests and signed-in users can playtest unsaved drafts in memory without persisting."""
    clear_ephemeral_maps()
    STUDIO_PLAYTEST_LIMITER.reset()
    STUDIO_WRITE_LIMITER.reset()
    monkeypatch.delenv("ENABLE_MAP_STUDIO", raising=False)
    try:
        bundle = _sample_studio_bundle("ephemeral_test")

        # Guest ephemeral playtest works without auth or saving.
        guest_res = client.post("/api/studio/maps/playtest", json=bundle)
        assert guest_res.status_code == 200, guest_res.text
        guest_map_id = guest_res.json()["state"]["map_id"]
        assert guest_map_id.startswith("playtest_")
        assert client.get(f"/api/maps/{guest_map_id}").status_code == 200

        # Signed-in user ephemeral playtest is private to its author.
        alice_res = client.post("/api/studio/maps/playtest", json=bundle, headers=alice_headers())
        assert alice_res.status_code == 200, alice_res.text
        alice_map_id = alice_res.json()["state"]["map_id"]
        assert alice_map_id.startswith("playtest_")
        assert client.get(f"/api/maps/{alice_map_id}", headers=alice_headers()).status_code == 200
        assert client.get(f"/api/maps/{alice_map_id}", headers=bob_headers()).status_code == 404
        assert client.get(f"/api/maps/{alice_map_id}").status_code == 404

        # Ephemeral maps never appear in public or studio listings.
        public_ids = {m["id"] for m in client.get("/api/maps").json()}
        assert guest_map_id not in public_ids
        assert alice_map_id not in public_ids
        studio_listing = client.get("/api/studio/maps", headers=alice_headers()).json()
        listed_ids = {m["id"] for m in studio_listing["myMaps"] + studio_listing["templates"]}
        assert guest_map_id not in listed_ids
        assert alice_map_id not in listed_ids

        # Ephemeral maps cannot be used to create multiplayer games.
        game_res = client.post(
            "/api/games",
            json={"name": "Blocked", "map_id": alice_map_id},
            headers=alice_headers(),
        )
        assert game_res.status_code == 404

        # Invalid bundles are rejected with 422.
        invalid = _sample_studio_bundle("invalid_playtest")
        invalid["nodes"]["powers"] = []
        assert client.post("/api/studio/maps/playtest", json=invalid).status_code == 422
    finally:
        clear_ephemeral_maps()


def test_ephemeral_playtest_never_evicts_other_users_and_cleans_guest_sandboxes(
    monkeypatch: pytest.MonkeyPatch,
):
    """Per-owner eviction protects others' maps; full global cap returns 503; guests replace."""
    from api.studio_guards import reset_ephemeral_sandbox_tracker
    from storage import ephemeral_maps
    from storage.store import GAMES

    clear_ephemeral_maps()
    reset_ephemeral_sandbox_tracker()
    STUDIO_PLAYTEST_LIMITER.reset()
    monkeypatch.delenv("ENABLE_MAP_STUDIO", raising=False)
    monkeypatch.setattr(ephemeral_maps, "MAX_EPHEMERAL_MAPS", 2)
    monkeypatch.setattr(ephemeral_maps, "MAX_EPHEMERAL_MAPS_PER_OWNER", 1)
    try:
        bundle = _sample_studio_bundle("evict_test")
        alice_first = client.post("/api/studio/maps/playtest", json=bundle, headers=alice_headers())
        assert alice_first.status_code == 200
        alice_map_1 = alice_first.json()["state"]["map_id"]

        # Guest fills the second global slot.
        guest_first = client.post("/api/studio/maps/playtest", json=bundle)
        assert guest_first.status_code == 200
        guest_game_1 = guest_first.json()["state"]["game_id"]
        guest_map_1 = guest_first.json()["state"]["map_id"]
        assert guest_game_1 in GAMES

        # Bob cannot evict Alice or Guest when the global cap is full.
        bob_res = client.post("/api/studio/maps/playtest", json=bundle, headers=bob_headers())
        assert bob_res.status_code == 503
        assert alice_map_1 in ephemeral_maps.active_ephemeral_map_ids()
        assert guest_map_1 in ephemeral_maps.active_ephemeral_map_ids()

        # Alice replaces only her own entry; Guest's map stays alive.
        alice_second = client.post(
            "/api/studio/maps/playtest", json=bundle, headers=alice_headers()
        )
        assert alice_second.status_code == 200
        alice_map_2 = alice_second.json()["state"]["map_id"]
        active = ephemeral_maps.active_ephemeral_map_ids()
        assert alice_map_1 not in active
        assert alice_map_2 in active
        assert guest_map_1 in active

        # Guest's second playtest replaces the first guest sandbox instead of piling up in GAMES.
        guest_second = client.post("/api/studio/maps/playtest", json=bundle)
        assert guest_second.status_code == 200
        guest_game_2 = guest_second.json()["state"]["game_id"]
        assert guest_game_1 not in GAMES
        assert guest_game_2 in GAMES
    finally:
        clear_ephemeral_maps()
        reset_ephemeral_sandbox_tracker()
        STUDIO_PLAYTEST_LIMITER.reset()


def test_guest_ephemeral_quota_reserves_slots_for_signed_in_users(
    monkeypatch: pytest.MonkeyPatch,
):
    """Guests hitting MAX_GUEST_EPHEMERAL_MAPS get 503 while signed-in users can still playtest."""
    from api.studio_guards import reset_ephemeral_sandbox_tracker
    from storage import ephemeral_maps

    clear_ephemeral_maps()
    reset_ephemeral_sandbox_tracker()
    STUDIO_PLAYTEST_LIMITER.reset()
    monkeypatch.delenv("ENABLE_MAP_STUDIO", raising=False)
    monkeypatch.setattr(ephemeral_maps, "MAX_EPHEMERAL_MAPS", 2)
    monkeypatch.setattr(ephemeral_maps, "MAX_GUEST_EPHEMERAL_MAPS", 1)
    try:
        bundle = _sample_studio_bundle("guest_quota_test")
        g1 = client.post("/api/studio/maps/playtest", json=bundle)
        assert g1.status_code == 200

        # A different guest (separate IP key) is blocked by the shared guest quota.
        with pytest.raises(ephemeral_maps.EphemeralMapCapacityError):
            ephemeral_maps.register_ephemeral_map(
                ephemeral_maps.StudioMapBundle.model_validate(bundle),
                author_id=None,
                owner_key="ip:203.0.113.10",
            )

        # A signed-in user can still claim the reserved slot.
        alice_res = client.post("/api/studio/maps/playtest", json=bundle, headers=alice_headers())
        assert alice_res.status_code == 200
    finally:
        clear_ephemeral_maps()
        reset_ephemeral_sandbox_tracker()
        STUDIO_PLAYTEST_LIMITER.reset()


@pytest.mark.parametrize("raw_value", ["1", "true", "TRUE", "yes", "on", " True "])
def test_studio_flag_truthy_values_enable_publish(monkeypatch: pytest.MonkeyPatch, raw_value: str):
    monkeypatch.setenv("ENABLE_MAP_STUDIO", raw_value)

    feat_res = client.get("/api/features")
    assert feat_res.status_code == 200
    assert feat_res.json() == {
        "map_studio": True,
        "map_studio_publish": True,
        "aero_theme": False,
        "copyright_agent": None,
    }

    # Publish passes the feature flag gate and reaches the store lookup (404 for unknown id).
    pub_res = client.post("/api/studio/maps/does_not_exist/publish", headers=alice_headers())
    assert pub_res.status_code == 404


@pytest.mark.parametrize(
    "raw_value,enabled",
    [("true", True), (" ON ", True), ("1", True), ("", False), ("false", False), ("maybe", False)],
)
def test_aero_theme_flag_is_read_on_its_own(
    monkeypatch: pytest.MonkeyPatch, raw_value: str, enabled: bool
):
    monkeypatch.delenv("ENABLE_MAP_STUDIO", raising=False)
    monkeypatch.setenv("ENABLE_AERO_THEME", raw_value)
    body = client.get("/api/features").json()
    assert body["aero_theme"] is enabled
    assert body["map_studio"] is True
    assert body["map_studio_publish"] is False


def test_public_maps_remain_available_when_studio_disabled(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("ENABLE_MAP_STUDIO", "false")
    res = client.get("/api/maps")
    assert res.status_code == 200
    map_ids = {m["id"] for m in res.json()}
    assert {"europe_1901", "ancient_greece"}.issubset(map_ids)


def test_repo_agent_file_is_valid_json_with_every_field():
    raw = json.loads(Path(features.__file__).with_name("copyright_agent.json").read_text("utf-8"))
    assert set(_AGENT) <= set(raw)


def test_incomplete_or_missing_dmca_agent_counts_as_none(
    monkeypatch: pytest.MonkeyPatch, agent_file: Path, tmp_path: Path
):
    for override in (
        {"address": None},
        {"phone": "   "},
        {"email": "not-an-email"},
        {"designation": "1234567"},
        {"designation": "DMCA-12"},
        {"name": 7},
    ):
        agent_file.write_text(json.dumps({**_AGENT, **override}), encoding="utf-8")
        assert client.get("/api/features").json()["copyright_agent"] is None, override
    monkeypatch.setattr(features, "COPYRIGHT_AGENT_PATH", tmp_path / "missing.json")
    assert client.get("/api/features").json()["copyright_agent"] is None


def test_registered_dmca_agent_is_published_and_does_not_enable_studio_publish(
    monkeypatch: pytest.MonkeyPatch, agent_file: Path
):
    monkeypatch.delenv("ENABLE_MAP_STUDIO", raising=False)
    agent_file.write_text(
        json.dumps({**_AGENT, "email": " copyright@example.com "}), encoding="utf-8"
    )
    assert client.get("/api/features").json() == {
        "map_studio": True,
        "map_studio_publish": False,
        "aero_theme": False,
        "copyright_agent": _AGENT,
    }
