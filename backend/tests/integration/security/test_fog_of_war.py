"""Fog of war: another seat's orders never reach you through the game, previews, sandboxes, the socket or history."""

import pytest
from domain.orders import OrderType
from fastapi.testclient import TestClient
from main import app
from storage.store import GAMES
from tests.integration.api.helpers import direct_edit
from tests.integration.security.helpers import (
    ALICE_ID,
    BOB_ID,
    alice_headers,
    assert_plan_hidden,
    auth_headers,
    bob_headers,
    make_jwt,
    secret_plan_match,
    socket_state,
)

client = TestClient(app)


def test_fog_of_war_masks_opponent_orders():
    alice_id = "00000000-0000-0000-0000-000000000001"
    bob_id = "00000000-0000-0000-0000-000000000002"

    res_create = client.post(
        "/api/games",
        json={
            "name": "FoW Match",
            "creator_power": "FRANCE",
            "user_id": alice_id,
            "email": "alice@test.com",
        },
        headers=auth_headers(alice_id, "alice@test.com"),
    )
    gid = res_create.json()["game_id"]

    client.post(
        f"/api/games/{gid}/join",
        json={"power": "GERMANY", "user_id": bob_id, "email": "bob@test.com"},
        headers=auth_headers(bob_id, "bob@test.com"),
    )

    # Alice plots a secret move to Burgundy
    res_order = client.post(
        f"/api/order?game_id={gid}",
        json={
            "order": {
                "unit_id": "FRA_A_PAR",
                "power": "FRANCE",
                "unit_type": "A",
                "origin": "PAR",
                "order_type": "MOVE",
                "target": "BUR",
                "is_explicit": True,
            }
        },
        headers=auth_headers(alice_id, "alice@test.com"),
    )
    assert res_order.status_code == 200

    # Bob views the game state (as GERMANY)
    bob_view = client.get(
        f"/api/game?game_id={gid}&power=GERMANY",
        headers=auth_headers(bob_id, "bob@test.com"),
    ).json()["state"]

    # Bob must see Alice's unit as HOLDing (masked)
    assert bob_view["orders"]["FRA_A_PAR"]["order_type"] == "HOLD"
    assert bob_view["orders"]["FRA_A_PAR"]["target"] is None

    # Alice views the game state (as FRANCE)
    alice_view = client.get(
        f"/api/game?game_id={gid}&power=FRANCE",
        headers=auth_headers(alice_id, "alice@test.com"),
    ).json()["state"]

    # Alice sees her own true move
    assert alice_view["orders"]["FRA_A_PAR"]["order_type"] == "MOVE"
    assert alice_view["orders"]["FRA_A_PAR"]["target"] == "BUR"


def test_naming_a_power_in_get_game_does_not_show_its_orders():
    gid = secret_plan_match()
    for headers in (bob_headers(), {}):
        res = client.get(f"/api/game?game_id={gid}&power=FRANCE", headers=headers)
        assert res.status_code == 200
        assert_plan_hidden(res.json()["state"])

    own = client.get(f"/api/game?game_id={gid}", headers=alice_headers()).json()["state"]
    assert own["orders"]["FRA_A_PAR"]["order_type"] == "MOVE"
    assert own["preview"]["resolutions"]["FRA_A_PAR"]["order_type"] == "MOVE"


def test_turn_preview_is_built_only_from_what_the_viewer_may_see():
    gid = secret_plan_match()
    state = client.get(f"/api/game?game_id={gid}", headers=bob_headers()).json()["state"]
    assert state["preview"]["resolutions"]["FRA_A_PAR"]["order_type"] == "HOLD"

    for headers in (bob_headers(), {}):
        res = client.post(f"/api/simulate?game_id={gid}", headers=headers)
        assert res.status_code == 200
        assert res.json()["resolutions"]["FRA_A_PAR"]["order_type"] == "HOLD"


def test_set_power_does_not_return_hidden_orders():
    gid = secret_plan_match()
    res = client.post(f"/api/power?game_id={gid}", json={"power": "FRANCE"}, headers=bob_headers())
    assert res.status_code == 200
    assert_plan_hidden(res.json())


def test_only_a_seated_player_moves_a_live_matchs_active_power():
    gid = secret_plan_match()
    before = GAMES[gid].active_power
    res = client.post(f"/api/power?game_id={gid}", json={"power": "TURKEY"})
    assert res.status_code == 401
    assert GAMES[gid].active_power == before


def test_saving_a_live_match_copies_only_what_the_caller_sees():
    gid = secret_plan_match()
    res = client.post(
        f"/api/games/save-sandbox?game_id={gid}",
        json={"name": "Peek", "user_id": BOB_ID, "email": "bob@test.com"},
        headers=bob_headers(),
    )
    assert res.status_code == 200
    copy_id = res.json()["game_id"]
    assert GAMES[copy_id].orders["FRA_A_PAR"].order_type == OrderType.HOLD


def test_private_sandbox_opens_only_for_your_own_seat():
    gid = secret_plan_match()
    for headers, expected in ((bob_headers(), 403), ({}, 401)):
        res = client.post(
            f"/api/sandbox/enter?game_id={gid}", json={"power": "FRANCE"}, headers=headers
        )
        assert res.status_code == expected

    own = client.post(
        f"/api/sandbox/enter?game_id={gid}", json={"power": "GERMANY"}, headers=bob_headers()
    )
    assert own.status_code == 200
    assert own.json()["orders"]["FRA_A_PAR"]["order_type"] == "HOLD"


def test_private_sandbox_only_responds_to_seat_holder_and_never_mutates_match():
    gid = secret_plan_match()
    sandbox_id = client.post(
        f"/api/sandbox/enter?game_id={gid}", json={"power": "GERMANY"}, headers=bob_headers()
    ).json()["game_id"]
    GAMES[sandbox_id].orders["GER_A_BER"] = (
        GAMES[sandbox_id]
        .orders["GER_A_BER"]
        .model_copy(update={"order_type": OrderType.MOVE, "target": "SIL", "is_explicit": True})
    )

    # An unauthenticated caller or another player cannot inspect or mutate Bob's private sandbox.
    for headers, expected in (({}, 401), (alice_headers(), 403)):
        assert (
            client.get(f"/api/game?game_id={sandbox_id}", headers=headers).status_code == expected
        )
        assert (
            client.post(f"/api/adjudicate?game_id={sandbox_id}", headers=headers).status_code
            == expected
        )

    # Exiting (even from an unauthenticated caller or by Bob) never carries sandbox edits into the match.
    assert (
        client.post(
            f"/api/sandbox/exit?game_id={sandbox_id}", json={"power": "GERMANY"}
        ).status_code
        == 200
    )
    assert sandbox_id in GAMES
    assert (
        client.post(
            f"/api/sandbox/exit?game_id={sandbox_id}",
            json={"power": "GERMANY"},
            headers=bob_headers(),
        ).status_code
        == 200
    )
    assert GAMES[gid].orders["GER_A_BER"].order_type == OrderType.HOLD


def test_socket_shows_hidden_orders_only_to_their_seat():
    gid = secret_plan_match()
    assert_plan_hidden(socket_state(f"/ws/games/{gid}?power=FRANCE"))
    assert_plan_hidden(
        socket_state(f"/ws/games/{gid}?power=FRANCE&handshake=1", make_jwt(BOB_ID, "bob@test.com"))
    )
    assert_plan_hidden(socket_state(f"/ws/games/{gid}?power=FRANCE&handshake=1", "not-a-token"))

    own = socket_state(f"/ws/games/{gid}?handshake=1", make_jwt(ALICE_ID, "alice@test.com"))
    assert own["orders"]["FRA_A_PAR"]["order_type"] == "MOVE"


def test_private_match_socket_admits_seated_players_without_the_passcode():
    from starlette.websockets import WebSocketDisconnect

    gid = secret_plan_match(private=True)
    own = socket_state(f"/ws/games/{gid}?handshake=1", make_jwt(BOB_ID, "bob@test.com"))
    assert own["orders"]["GER_A_BER"]["order_type"] == "HOLD"

    with pytest.raises(WebSocketDisconnect) as refused:
        socket_state(f"/ws/games/{gid}?handshake=1", None)
    assert refused.value.code == 4403

    assert_plan_hidden(socket_state(f"/ws/games/{gid}?handshake=1", None, "Secret1901"))


def test_turn_history_never_shows_the_current_turns_orders():
    gid = secret_plan_match()
    # Nothing has resolved, so Alice's plan is in no history entry.
    assert client.get(f"/api/history?game_id={gid}", headers=bob_headers()).json() == []

    assert client.post(f"/api/adjudicate?game_id={gid}", headers=alice_headers()).status_code == 200
    # Alice plans her fall move; Bob must not see it.
    res = client.post(
        f"/api/order?game_id={gid}",
        json={
            "order": {
                "unit_id": "FRA_A_PAR",
                "power": "FRANCE",
                "unit_type": "A",
                "origin": "BUR",
                "order_type": "MOVE",
                "target": "MUN",
                "is_explicit": True,
            }
        },
        headers=alice_headers(),
    )
    assert res.status_code == 200, res.text

    for headers in (bob_headers(), {}):
        entries = client.get(f"/api/history?game_id={gid}", headers=headers).json()
        assert [(e["season"], e["phase"]) for e in entries] == [("Spring", "Movement")]
        # The resolved spring move is public now.
        past = client.get(f"/api/history/0?game_id={gid}", headers=headers).json()
        assert past["orders"]["FRA_A_PAR"]["target"] == "BUR"
        assert past["resolution"]["resolutions"]["FRA_A_PAR"]["succeeded"] is True
        assert client.get(f"/api/history/1?game_id={gid}", headers=headers).status_code == 404
        french_targets = {o["target"] for o in past["orders"].values() if o["power"] == "FRANCE"}
        assert "MUN" not in french_targets
        # Stats endpoint counts only the resolved Spring move, never Alice's live Fall plan.
        stats = client.get(f"/api/history/stats?game_id={gid}", headers=headers).json()
        assert stats["turns_resolved"] == 1
        assert stats["powers"]["FRANCE"]["moves_succeeded"] == 1
        assert stats["attack_matrix"]["FRANCE"]["GERMANY"] == 0


def test_turn_history_of_a_private_sandbox_is_owner_only():
    gid = secret_plan_match()
    sandbox_id = client.post(
        f"/api/sandbox/enter?game_id={gid}", json={"power": "FRANCE"}, headers=alice_headers()
    ).json()["game_id"]
    # Alice steps her private copy forward, so its history holds her live plan.
    client.post(f"/api/adjudicate?game_id={sandbox_id}", headers=alice_headers())

    for headers, expected in ((bob_headers(), 403), ({}, 401)):
        assert (
            client.get(f"/api/history?game_id={sandbox_id}", headers=headers).status_code
            == expected
        )
        assert (
            client.get(f"/api/history/0?game_id={sandbox_id}", headers=headers).status_code
            == expected
        )
        assert (
            client.get(f"/api/history/stats?game_id={sandbox_id}", headers=headers).status_code
            == 404
        )

    assert (
        len(client.get(f"/api/history?game_id={sandbox_id}", headers=alice_headers()).json()) == 1
    )
    assert (
        client.get(f"/api/history/0?game_id={sandbox_id}", headers=alice_headers()).status_code
        == 200
    )
    assert (
        client.get(f"/api/history/stats?game_id={sandbox_id}", headers=alice_headers()).status_code
        == 404
    )


def test_turn_history_of_a_private_match_needs_the_passcode():
    gid = secret_plan_match(private=True)
    client.post(f"/api/adjudicate?game_id={gid}", headers=alice_headers())

    for path in (
        f"/api/history?game_id={gid}",
        f"/api/history/0?game_id={gid}",
        f"/api/history/stats?game_id={gid}",
    ):
        assert client.get(path).status_code == 403
        assert client.get(path, headers={"X-Passcode": "wrong"}).status_code == 403
        assert client.get(path, headers={"X-Passcode": "Secret1901"}).status_code == 200
        # The passcode is read from the header only: a URL ends up in request logs.
        assert client.get(f"{path}&passcode=Secret1901").status_code == 403
        # Seated players need no passcode, as with GET /api/game.
        assert client.get(path, headers=alice_headers()).status_code == 200


def test_supporting_foreign_unit_never_leaks_and_allows_finalization():
    gid = secret_plan_match()
    # Alice (France) has secretly ordered FRA_A_PAR -> BUR.
    # Bob (Germany) orders Munich to support France's Paris army to Burgundy,
    # and assigns Berlin and Kiel to HOLD so there are no unassigned unit warnings:
    client.post(
        f"/api/order?game_id={gid}",
        json={
            "order": {
                "unit_id": "GER_A_BER",
                "power": "GERMANY",
                "unit_type": "A",
                "origin": "BER",
                "order_type": "HOLD",
                "is_explicit": True,
            }
        },
        headers=bob_headers(),
    )
    client.post(
        f"/api/order?game_id={gid}",
        json={
            "order": {
                "unit_id": "GER_F_KIE",
                "power": "GERMANY",
                "unit_type": "F",
                "origin": "KIE",
                "order_type": "HOLD",
                "is_explicit": True,
            }
        },
        headers=bob_headers(),
    )
    res = client.post(
        f"/api/order?game_id={gid}",
        json={
            "order": {
                "unit_id": "GER_A_MUN",
                "power": "GERMANY",
                "unit_type": "A",
                "origin": "MUN",
                "order_type": "SUPPORT",
                "aux_unit_origin": "PAR",
                "target": "BUR",
                "is_explicit": True,
            }
        },
        headers=bob_headers(),
    )
    assert res.status_code == 200
    bob_state = res.json()

    # Bob's issues must NOT leak whether Paris matched or what Paris is doing
    for issue in bob_state["issues"]:
        assert issue["severity"] == "info"
        assert "currently" not in issue["message"]

    # Bob can finalize his orders directly without being blocked by confirmation
    fin_res = client.post(
        f"/api/finalize?game_id={gid}",
        json={"power": "GERMANY", "force": False},
        headers=bob_headers(),
    )
    assert fin_res.status_code == 200
    assert fin_res.json()["finalized"] is True
    assert fin_res.json()["requires_confirmation"] is False


def test_mixed_multi_fleet_secret_convoy_never_leaks_via_http_or_socket():
    """Two-player test: Bob's secret convoy order never promotes Alice's unit_options over HTTP or WS."""
    gid = secret_plan_match()
    # Place France A PIC + F MAO, and Germany F ENG (forming a 2-fleet ENG -> MAO bridge to SPA)
    r = direct_edit(
        gid,
        alice_headers(),
        place=[("FRANCE", "A", "PIC"), ("FRANCE", "F", "MAO"), ("GERMANY", "F", "ENG")],
    )
    assert r.status_code == 200

    # Bob (Germany) secretly orders GER_F_ENG to convoy FRA_A_PIC -> SPA (and LON)
    bob_convoy = client.post(
        f"/api/order?game_id={gid}",
        json={
            "order": {
                "unit_id": "GER_F_ENG",
                "power": "GERMANY",
                "unit_type": "F",
                "origin": "ENG",
                "order_type": "CONVOY",
                "aux_unit_origin": "PIC",
                "target": "SPA",
                "is_explicit": True,
            }
        },
        headers=bob_headers(),
    )
    assert bob_convoy.status_code == 200

    # Alice (France) orders FRA_F_MAO to convoy FRA_A_PIC -> SPA
    alice_convoy = client.post(
        f"/api/order?game_id={gid}",
        json={
            "order": {
                "unit_id": "FRA_F_MAO",
                "power": "FRANCE",
                "unit_type": "F",
                "origin": "MAO",
                "order_type": "CONVOY",
                "aux_unit_origin": "PIC",
                "target": "SPA",
                "is_explicit": True,
            }
        },
        headers=alice_headers(),
    )
    assert alice_convoy.status_code == 200
    alice_http = alice_convoy.json()

    # Over HTTP (POST /api/order & GET /api/game) and WebSocket, SPA must NOT appear in active_convoys for Alice!
    assert alice_http["unit_options"]["FRA_A_PIC"]["active_convoys"] == []
    assert "SPA" in alice_http["unit_options"]["FRA_A_PIC"]["potential_convoys"]

    alice_get = client.get(f"/api/game?game_id={gid}", headers=alice_headers()).json()["state"]
    assert alice_get["unit_options"]["FRA_A_PIC"]["active_convoys"] == []
    assert alice_get["unit_options"]["FRA_F_MAO"]["convoy_targets"]["PIC"]["direct"] == []

    alice_ws = socket_state(f"/ws/games/{gid}?handshake=1", make_jwt(ALICE_ID, "alice@test.com"))
    assert alice_ws["unit_options"]["FRA_A_PIC"]["active_convoys"] == []
    assert "SPA" in alice_ws["unit_options"]["FRA_A_PIC"]["potential_convoys"]


def test_custom_map_fog_of_war_masks_orders_and_press(
    tmp_path, monkeypatch, forget_games_made_by_test
):
    """Custom maps enforce the same per-seat order masking and press secrecy."""
    import json

    from engine.topology.registry import clear_topology_cache
    from storage import map_store as map_store_mod

    root = tmp_path / "fow_custom"
    root.mkdir()
    (root / "manifest.json").write_text(
        json.dumps(
            {
                "schemaVersion": 1,
                "id": "fow_custom",
                "version": "1.0.0",
                "name": "FoW Custom",
                "viewBox": {"x": 0, "y": 0, "width": 200, "height": 200},
                "victoryCenters": 2,
                "startSeason": "Spring",
                "startYear": 1066,
                "layers": {
                    "nodes": "nodes.json",
                    "geometry": "geometry.json",
                    "style": "style.json",
                    "art": {},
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
                        "id": "NORMAN",
                        "name": "Normans",
                        "shortName": "Normans",
                        "adjective": "Norman",
                    },
                    {"id": "SAXON", "name": "Saxons", "shortName": "Saxons", "adjective": "Saxon"},
                    {
                        "id": "VIKING",
                        "name": "Vikings",
                        "shortName": "Vikings",
                        "adjective": "Viking",
                    },
                ],
                "provinces": {
                    "HAS": {
                        "id": "HAS",
                        "name": "Hastings",
                        "type": "COAST",
                        "isSupplyCenter": True,
                        "homePower": "NORMAN",
                        "armyAdj": ["LON"],
                        "fleetAdj": {"": ["LON"]},
                    },
                    "LON": {
                        "id": "LON",
                        "name": "London",
                        "type": "COAST",
                        "isSupplyCenter": True,
                        "homePower": "SAXON",
                        "armyAdj": ["HAS", "YOR"],
                        "fleetAdj": {"": ["HAS", "YOR"]},
                    },
                    "YOR": {
                        "id": "YOR",
                        "name": "York",
                        "type": "COAST",
                        "isSupplyCenter": True,
                        "homePower": "VIKING",
                        "armyAdj": ["LON"],
                        "fleetAdj": {"": ["LON"]},
                    },
                },
                "startingUnits": [
                    {"id": "NOR_A_HAS", "power": "NORMAN", "unitType": "A", "province": "HAS"},
                    {"id": "SAX_A_LON", "power": "SAXON", "unitType": "A", "province": "LON"},
                    {"id": "VIK_A_YOR", "power": "VIKING", "unitType": "A", "province": "YOR"},
                ],
            }
        ),
        encoding="utf-8",
    )
    typo = {"fontStyle": "normal", "fontWeight": 600, "uppercase": False, "halo": False}
    pstyle = {"color": "#111"}
    (root / "geometry.json").write_text(
        json.dumps(
            {
                "provinces": {p: {"path": "M0,0 L1,1 Z"} for p in ("HAS", "LON", "YOR")},
                "impassableShapes": [],
            }
        ),
        encoding="utf-8",
    )
    (root / "style.json").write_text(
        json.dumps(
            {
                "theme": {
                    "parchment": "#eee",
                    "neutralFill": "#ddd",
                    "neutralHoverFill": "#ccc",
                    "seaFill": "#abc",
                    "defaultFillOpacity": 0.6,
                    "defaultHoverOpacity": 0.7,
                    "defaultShiftOpacity": 0.8,
                },
                "typography": {"LAND": typo, "COAST": typo, "SEA": typo, "IMPASSABLE": typo},
                "powers": {"NORMAN": pstyle, "SAXON": pstyle, "VIKING": pstyle},
                "provinces": {p: {"unit": [10, 10]} for p in ("HAS", "LON", "YOR")},
                "coastTags": [],
            }
        ),
        encoding="utf-8",
    )

    monkeypatch.setenv("MAPS_DIR", str(tmp_path))
    monkeypatch.setenv("MAP_STORE_BACKEND", "local")
    map_store_mod.get_map_store.cache_clear()
    clear_topology_cache()
    try:
        gid = client.post(
            "/api/games",
            json={"name": "1066", "map_id": "fow_custom", "creator_power": "NORMAN"},
            headers=alice_headers(),
        ).json()["game_id"]
        assert (
            client.post(
                f"/api/games/{gid}/join", json={"power": "SAXON"}, headers=bob_headers()
            ).status_code
            == 200
        )

        assert (
            client.post(
                f"/api/order?game_id={gid}",
                json={
                    "order": {
                        "unit_id": "NOR_A_HAS",
                        "power": "NORMAN",
                        "unit_type": "A",
                        "origin": "HAS",
                        "order_type": "MOVE",
                        "target": "LON",
                        "is_explicit": True,
                    }
                },
                headers=alice_headers(),
            ).status_code
            == 200
        )

        bob_view = client.get(f"/api/game?game_id={gid}", headers=bob_headers()).json()["state"]
        assert bob_view["orders"]["NOR_A_HAS"]["order_type"] == "HOLD"
        assert bob_view["orders"]["NOR_A_HAS"]["target"] is None

        # Private press from NORMAN -> SAXON is invisible to VIKING / outsiders
        assert (
            client.post(
                f"/api/press?game_id={gid}",
                json={"power": "NORMAN", "body": "Secret 1066 pact", "recipients": ["SAXON"]},
                headers=alice_headers(),
            ).status_code
            == 200
        )
        carol_headers = auth_headers("00000000-0000-0000-0000-00000000c420", "carol@test.com")
        assert (
            client.post(
                f"/api/games/{gid}/join", json={"power": "VIKING"}, headers=carol_headers
            ).status_code
            == 200
        )
        carol_press = [
            m
            for m in client.get(f"/api/press?game_id={gid}", headers=carol_headers).json()[
                "messages"
            ]
            if not m.get("event_kind")
        ]
        assert carol_press == []
        bob_press = [
            m
            for m in client.get(f"/api/press?game_id={gid}", headers=bob_headers()).json()[
                "messages"
            ]
            if not m.get("event_kind")
        ]
        assert [m["body"] for m in bob_press] == ["Secret 1066 pact"]
    finally:
        monkeypatch.undo()
        map_store_mod.get_map_store.cache_clear()
        clear_topology_cache()
