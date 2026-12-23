"""Regression tests for C1 and H1–H7 API security hardening fixes."""

import json
import math
from pathlib import Path

import main as main_mod
import pytest
from api.maps import _art_url
from domain.board import UnitType
from domain.game_state import ClockMode, TimerStage
from domain.map_pack import ArtLayerRef
from domain.orders import Order, OrderType
from engine.phase_timer import start_phase_clock
from storage import supabase
from storage.map_store import LocalFileMapStore
from storage.store import GAME_SUMMARIES, GAMES, SupabaseUnavailable
from tests.integration.security.helpers import (
    ALICE_ID,
    BOB_ID,
    alice_headers,
    auth_headers,
    bob_headers,
    client,
    secret_plan_match,
)

pytestmark = pytest.mark.usefixtures("forget_games_made_by_test")

CAROL_ID = "00000000-0000-0000-0000-00000000c420"


def _carol_headers() -> dict:
    return auth_headers(CAROL_ID, "carol@test.com")


def _sample_studio_bundle(map_id: str = "sec_audit_map") -> dict:
    return {
        "manifest": {
            "schemaVersion": 1,
            "id": map_id,
            "version": "1.0.0",
            "name": "Sec Audit Map",
            "viewBox": {"x": 0, "y": 0, "width": 400, "height": 300},
            "victoryCenters": 2,
            "startSeason": "Spring",
            "startYear": 1901,
            "layers": {
                "nodes": "nodes.json",
                "geometry": "geometry.json",
                "style": "style.json",
                "art": {},
            },
        },
        "nodes": {
            "powers": [
                {"id": "ALPHA", "name": "Alpha", "shortName": "Alpha", "adjective": "Alpha"},
                {"id": "BETA", "name": "Beta", "shortName": "Beta", "adjective": "Beta"},
            ],
            "provinces": {
                "ALP": {
                    "id": "ALP",
                    "name": "Alp",
                    "type": "COAST",
                    "isSupplyCenter": True,
                    "homePower": "ALPHA",
                    "coasts": [],
                    "armyAdj": ["BET"],
                    "fleetAdj": {"": ["BET"]},
                },
                "BET": {
                    "id": "BET",
                    "name": "Bet",
                    "type": "COAST",
                    "isSupplyCenter": True,
                    "homePower": "BETA",
                    "coasts": [],
                    "armyAdj": ["ALP"],
                    "fleetAdj": {"": ["ALP"]},
                },
            },
            "startingUnits": [],
        },
        "geometry": {
            "provinces": {
                "ALP": {"path": "M0 0 L10 0 L10 10 Z"},
                "BET": {"path": "M20 0 L30 0 L30 10 Z"},
            }
        },
        "style": {
            "theme": {},
            "typography": {},
            "powers": {
                "ALPHA": {
                    "color": "#111111",
                    "fillColor": "#222222",
                    "borderColor": "#333333",
                    "lightBg": "#eeeeee",
                },
                "BETA": {
                    "color": "#444444",
                    "fillColor": "#555555",
                    "borderColor": "#666666",
                    "lightBg": "#dddddd",
                },
            },
            "provinces": {
                "ALP": {"unit": [5, 5]},
                "BET": {"unit": [25, 5]},
            },
        },
    }


def test_csp_removes_supabase_wildcard_when_url_configured(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://myproj.supabase.co")
    csp = main_mod._content_security_policy().decode()
    assert "https://*.supabase.co" not in csp
    assert "wss://*.supabase.co" not in csp
    assert "https://myproj.supabase.co wss://myproj.supabase.co" in csp


def test_art_url_blocks_external_svg_and_http_images():
    assert (
        _art_url("m1", ArtLayerRef(kind="svg", asset="https://evil.supabase.co/x.svg"), "1") is None
    )
    assert _art_url("m1", ArtLayerRef(kind="svg", asset="//evil.example/x.svg"), "1") is None
    assert _art_url("m1", ArtLayerRef(kind="svg", asset="/api/maps/other/art/x.svg"), "1") is None
    assert (
        _art_url("m1", ArtLayerRef(kind="image", asset="http://evil.example/bg.png"), "1") is None
    )
    safe_img = _art_url("m1", ArtLayerRef(kind="image", asset="https://cdn.example/bg.webp"), "1")
    assert safe_img is not None and safe_img.asset == "https://cdn.example/bg.webp"
    local_svg = _art_url("m1", ArtLayerRef(kind="svg", asset="art/bg.svg"), "v1")
    assert local_svg is not None and local_svg.asset == "/api/maps/m1/art/bg.svg?v=v1"


def test_studio_rejects_external_svg_and_http_image_refs(monkeypatch, tmp_path: Path):
    import api.studio as studio_mod

    monkeypatch.setenv("ENABLE_MAP_STUDIO", "true")
    store = LocalFileMapStore(tmp_path)
    monkeypatch.setattr(studio_mod, "get_map_store", lambda: store)

    bad_svg = _sample_studio_bundle("bad_svg_map")
    bad_svg["manifest"]["layers"]["art"]["background"] = {
        "kind": "svg",
        "asset": "https://evil.supabase.co/storage/v1/object/public/x/payload.svg",
    }
    assert client.post("/api/studio/maps", json=bad_svg, headers=alice_headers()).status_code == 400

    bad_flag = _sample_studio_bundle("bad_flag_map")
    bad_flag["style"]["powers"]["ALPHA"]["flag"] = {
        "kind": "svg",
        "asset": "https://evil.supabase.co/flag.svg",
    }
    assert (
        client.post("/api/studio/maps", json=bad_flag, headers=alice_headers()).status_code == 400
    )

    bad_http_img = _sample_studio_bundle("bad_http_img_map")
    bad_http_img["manifest"]["layers"]["art"]["background"] = {
        "kind": "image",
        "asset": "http://insecure.example/bg.png",
    }
    assert (
        client.post("/api/studio/maps", json=bad_http_img, headers=alice_headers()).status_code
        == 400
    )


def test_draft_map_art_requires_owner(monkeypatch, tmp_path: Path):
    import api.maps as maps_mod
    import api.studio as studio_mod

    monkeypatch.setenv("ENABLE_MAP_STUDIO", "true")
    store = LocalFileMapStore(maps_dir=tmp_path / "maps", custom_dir=tmp_path / "custom")
    monkeypatch.setattr(studio_mod, "get_map_store", lambda: store)
    monkeypatch.setattr(maps_mod, "get_map_store", lambda: store)

    bundle = _sample_studio_bundle("private_draft_art")
    res = client.post("/api/studio/maps", json=bundle, headers=alice_headers())
    assert res.status_code == 201, res.text

    art_file = tmp_path / "custom" / "private_draft_art" / "art" / "bg.svg"
    art_file.parent.mkdir(parents=True, exist_ok=True)
    art_file.write_text('<svg xmlns="http://www.w3.org/2000/svg"></svg>', encoding="utf-8")

    # Unauthenticated and non-owner Bob receive 404.
    assert client.get("/api/maps/private_draft_art/art/bg.svg").status_code == 404
    assert (
        client.get("/api/maps/private_draft_art/art/bg.svg", headers=bob_headers()).status_code
        == 404
    )
    # Author Alice receives 200 with private, no-store.
    owner_res = client.get("/api/maps/private_draft_art/art/bg.svg", headers=alice_headers())
    assert owner_res.status_code == 200
    assert owner_res.headers.get("cache-control") == "private, no-store"


def test_delete_orphan_game_without_summary_fails_closed():
    gid = secret_plan_match()
    del GAME_SUMMARIES[gid]

    for hdrs in ({}, alice_headers(), bob_headers()):
        res = client.delete(f"/api/games/{gid}", headers=hdrs)
        assert res.status_code == 403
    assert gid in GAMES


def test_timer_player_actions_fail_closed_without_summary_and_check_auth_first():
    gid = secret_plan_match()
    GAMES[gid].timer_settings.mode = ClockMode.LIVE
    start_phase_clock(GAMES[gid], ["FRANCE", "GERMANY"], 9_999_999_999.0)
    assert GAMES[gid].timer is not None
    GAMES[gid].timer.stage = TimerStage.VOTING

    # Carol does not hold FRANCE's seat: gets 403 even on a wrong stage (extend expects RUNNING).
    res_wrong_stage = client.post(
        f"/api/games/{gid}/timer/extend?game_id={gid}",
        json={"power": "FRANCE", "active": True},
        headers=_carol_headers(),
    )
    assert res_wrong_stage.status_code == 403

    # Drop summary: every timer action fails closed with 403.
    del GAME_SUMMARIES[gid]
    for path, body in (
        (f"/api/games/{gid}/timer/vote", {"power": "FRANCE", "choice": "15"}),
        (f"/api/games/{gid}/timer/extend", {"power": "FRANCE", "active": True}),
        (f"/api/games/{gid}/timer/pause", {"power": "FRANCE", "active": True}),
        (f"/api/games/{gid}/timer/ready", {"power": "FRANCE", "active": True}),
    ):
        for hdrs in ({}, alice_headers(), bob_headers()):
            res = client.post(path, json=body, headers=hdrs)
            assert res.status_code == 403, (path, res.status_code)


def test_join_refuses_mid_match_seat_hopping_in_active_game():
    gid = secret_plan_match()
    summary = GAME_SUMMARIES[gid]
    assert summary.status == "active"

    # Alice holds FRANCE; trying to jump to open seat RUSSIA must be rejected with 409.
    res = client.post(
        f"/api/games/{gid}/join",
        json={"power": "RUSSIA"},
        headers=alice_headers(),
    )
    assert res.status_code == 409
    assert GAME_SUMMARIES[gid].participants["FRANCE"].user_id == ALICE_ID
    assert "RUSSIA" not in GAME_SUMMARIES[gid].participants
    assert GAME_SUMMARIES[gid].participants["GERMANY"].user_id == BOB_ID


def test_adjudicate_masks_orders_when_turn_advances_before_lock(monkeypatch):
    import api.admin_utils as admin_utils_mod

    gid = secret_plan_match()
    game = GAMES[gid]

    async def advance_during_profile_load(_user_id):
        # Simulate another request resolving the turn and Bob submitting a secret move on the new turn.
        game.season = "Fall"
        game.orders["GER_A_BER"] = Order(
            unit_id="GER_A_BER",
            power="GERMANY",
            unit_type=UnitType.ARMY,
            origin="BER",
            order_type=OrderType.MOVE,
            target="SIL",
        )

    monkeypatch.setattr(admin_utils_mod, "ensure_profile_loaded", advance_during_profile_load)

    res = client.post(f"/api/adjudicate?game_id={gid}", headers=alice_headers())
    assert res.status_code == 200, res.text
    # Alice holds FRANCE; Bob's secret GERMANY move MUST be masked.
    assert res.json()["orders"]["GER_A_BER"]["order_type"] == "HOLD"


def test_admin_status_returns_404_on_missing_and_503_on_outage(monkeypatch):
    res_missing = client.get("/api/admin/status?game_id=no_such_game_xyz", headers=alice_headers())
    assert res_missing.status_code == 404

    async def fail_load(_gid):
        raise SupabaseUnavailable("down")

    monkeypatch.setattr(supabase, "is_persistence_enabled", lambda: True)
    monkeypatch.setattr(supabase, "load_game_from_db", fail_load)
    res_down = client.get("/api/admin/status?game_id=mp_cold_down", headers=alice_headers())
    assert res_down.status_code == 503


def test_admin_timer_deadline_rejects_nan_and_infinity():
    gid = secret_plan_match()
    GAMES[gid].timer_settings.mode = ClockMode.LONG
    start_phase_clock(GAMES[gid], ["FRANCE", "GERMANY"], 9_999_999_999.0)
    assert GAMES[gid].timer is not None
    original_deadline = GAMES[gid].timer.deadline

    for payload in (
        '{"deadline": NaN}',
        '{"seconds_left": Infinity}',
        '{"adjust_seconds": NaN}',
    ):
        # Confirm payload is valid JSON containing non-finite float.
        assert not math.isfinite(next(iter(json.loads(payload).values())))
        res = client.post(
            f"/api/admin/timer/deadline?game_id={gid}",
            content=payload,
            headers={**alice_headers(), "Content-Type": "application/json"},
        )
        assert res.status_code == 422, (payload, res.status_code, res.text)
        assert GAMES[gid].timer.deadline == original_deadline
