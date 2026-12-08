"""Order submission: single orders, batches, build slots, and orders that name nothing real."""

import asyncio
import socket
import threading
import time
from unittest.mock import patch

import httpx
import pytest
import uvicorn
from domain.orders import OrderType
from fastapi.testclient import TestClient
from main import app
from storage import store
from storage.store import GAMES
from tests.integration.api.helpers import (
    _auth_headers,
    _new_game,
    _order_payload,
    _place_unit,
)
from tests.integration.security.helpers import ALICE_ID, BOB_ID, alice_headers, make_jwt

client = TestClient(app)


def test_api_order_updates_finalize_and_unfinalize(sandbox_id):
    """Test order updating, finalizing with warnings, and unfinalizing."""
    # Reset default scenario
    client.post(
        f"/api/scenario?game_id={sandbox_id}",
        json={"scenario_id": "standard_1901", "active_power": "FRANCE"},
    )

    # Update FRA_A_PAR
    order_res = client.post(
        f"/api/order?game_id={sandbox_id}",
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
    )
    assert order_res.status_code == 200
    st = order_res.json()
    assert st["orders"]["FRA_A_PAR"]["target"] == "BUR"

    # Finalize France
    fin_res = client.post(
        f"/api/finalize?game_id={sandbox_id}", json={"power": "FRANCE", "force": True}
    )
    assert fin_res.status_code == 200
    assert "FRANCE" in fin_res.json()["state"]["finalized_powers"]

    # Unfinalize France
    unfin_res = client.post(f"/api/unfinalize?game_id={sandbox_id}", json={"power": "FRANCE"})
    assert unfin_res.status_code == 200
    assert "FRANCE" not in unfin_res.json()["finalized_powers"]


def test_api_clear_all_resets_only_the_named_power_to_defaults(sandbox_id):
    """Clear-all puts a power's units back on hold and withdraws its finalization."""
    client.post(
        f"/api/scenario?game_id={sandbox_id}",
        json={"scenario_id": "standard_1901", "active_power": "FRANCE"},
    )
    for unit_id, power, unit_type, origin, target in (
        ("FRA_A_PAR", "FRANCE", "A", "PAR", "BUR"),
        ("GER_A_MUN", "GERMANY", "A", "MUN", "RUH"),
    ):
        res = client.post(
            f"/api/order?game_id={sandbox_id}",
            json={
                "order": {
                    "unit_id": unit_id,
                    "power": power,
                    "unit_type": unit_type,
                    "origin": origin,
                    "order_type": "MOVE",
                    "target": target,
                    "is_explicit": True,
                }
            },
        )
        assert res.status_code == 200
    client.post(f"/api/finalize?game_id={sandbox_id}", json={"power": "FRANCE", "force": True})

    res = client.post(f"/api/orders/clear-all?game_id={sandbox_id}", json={"power": "FRANCE"})
    assert res.status_code == 200
    st = res.json()
    assert st["orders"]["FRA_A_PAR"]["order_type"] == "HOLD"
    assert st["orders"]["FRA_A_PAR"]["is_explicit"] is False
    assert "FRANCE" not in st["finalized_powers"]
    assert st["orders"]["GER_A_MUN"]["order_type"] == "MOVE"


def test_api_winter_builds_and_slot_management(sandbox_id):
    """Full API flow into Winter Adjustments preserves game.builds and spawns built units."""
    client.post(
        f"/api/scenario?game_id={sandbox_id}",
        json={"scenario_id": "standard_1901", "active_power": "FRANCE"},
    )

    # Spring 1901: France moves F BRE -> MAO, A MAR -> SPA, A PAR -> GAS
    client.post(
        f"/api/order?game_id={sandbox_id}",
        json={
            "order": {
                "unit_id": "FRA_F_BRE",
                "power": "FRANCE",
                "unit_type": "F",
                "origin": "BRE",
                "order_type": "MOVE",
                "target": "MAO",
                "is_explicit": True,
            }
        },
    )
    client.post(
        f"/api/order?game_id={sandbox_id}",
        json={
            "order": {
                "unit_id": "FRA_A_MAR",
                "power": "FRANCE",
                "unit_type": "A",
                "origin": "MAR",
                "order_type": "MOVE",
                "target": "SPA",
                "is_explicit": True,
            }
        },
    )
    client.post(
        f"/api/order?game_id={sandbox_id}",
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
    )
    res_s1901 = client.post(f"/api/adjudicate?game_id={sandbox_id}").json()
    assert res_s1901["season"] == "Fall"
    assert res_s1901["phase"] == "Movement"

    # Fall 1901: France moves F MAO -> POR, A SPA Holds, A BUR -> BEL
    client.post(
        f"/api/order?game_id={sandbox_id}",
        json={
            "order": {
                "unit_id": "FRA_F_BRE",
                "power": "FRANCE",
                "unit_type": "F",
                "origin": "MAO",
                "order_type": "MOVE",
                "target": "POR",
                "is_explicit": True,
            }
        },
    )
    client.post(
        f"/api/order?game_id={sandbox_id}",
        json={
            "order": {
                "unit_id": "FRA_A_PAR",
                "power": "FRANCE",
                "unit_type": "A",
                "origin": "BUR",
                "order_type": "MOVE",
                "target": "BEL",
                "is_explicit": True,
            }
        },
    )
    res_f1901 = client.post(f"/api/adjudicate?game_id={sandbox_id}").json()
    assert res_f1901["season"] == "Winter"
    assert res_f1901["phase"] == "Adjustments"

    # France now has 6 SCs (PAR, MAR, BRE, SPA, POR, BEL) and 3 units -> count == 3, 3 open homes
    assert res_f1901["builds"]["FRANCE"]["count"] == 3
    assert set(res_f1901["builds"]["FRANCE"]["homes"]) == {"PAR", "MAR", "BRE"}

    # Update BUILD_FRANCE_BRE to build a Fleet
    upd_bre = client.post(
        f"/api/order?game_id={sandbox_id}",
        json={
            "order": {
                "unit_id": "BUILD_FRANCE_BRE",
                "power": "FRANCE",
                "unit_type": "F",
                "origin": "BRE",
                "order_type": "BUILD",
                "is_explicit": True,
            }
        },
    ).json()
    # Critical regression check: updating an order in Adjustments must NOT wipe game.builds!
    assert upd_bre["builds"]["FRANCE"]["count"] == 3
    assert set(upd_bre["builds"]["FRANCE"]["homes"]) == {"PAR", "MAR", "BRE"}

    # A build only happens if it is ordered, so order the other two as armies
    for home in ("PAR", "MAR"):
        client.post(
            f"/api/order?game_id={sandbox_id}",
            json={
                "order": {
                    "unit_id": f"BUILD_FRANCE_{home}",
                    "power": "FRANCE",
                    "unit_type": "A",
                    "origin": home,
                    "order_type": "BUILD",
                    "is_explicit": True,
                }
            },
        )

    # Adjudicate Winter 1901 Adjustments -> Spring 1902 Movement
    res_w1901 = client.post(f"/api/adjudicate?game_id={sandbox_id}").json()
    assert res_w1901["season"] == "Spring"
    assert res_w1901["year"] == 1902
    assert res_w1901["phase"] == "Movement"

    fra_units = [u for u in res_w1901["units"] if u["power"] == "FRANCE"]
    assert len(fra_units) == 6
    assert len({u["id"] for u in fra_units}) == 6


@pytest.mark.parametrize(
    "overrides",
    [
        {"target": "ZZZ"},
        {"target": "BUR; DROP"},
        {"order_type": "SUPPORT", "target": "BUR", "aux_unit_origin": "ZZZ"},
        {"target": "BRE", "target_coast": "NC"},  # Brest has no named coasts
        {"target": "SPA", "target_coast": "EC"},  # Spain has no east coast
        {"target": None, "target_coast": "NC"},
    ],
)
def test_order_naming_a_place_that_does_not_exist_is_refused(overrides):
    game_id = _new_game()

    res = client.post(f"/api/order?game_id={game_id}", json={"order": _order_payload(**overrides)})

    assert res.status_code == 400
    assert GAMES[game_id].orders["FRA_A_PAR"].order_type == OrderType.HOLD


def test_build_order_for_unknown_province_is_refused():
    game_id = _new_game()
    payload = _order_payload(
        unit_id="BUILD_FRANCE_ZZZ", origin="ZZZ", order_type="BUILD", target=None
    )

    res = client.post(f"/api/order?game_id={game_id}", json={"order": payload})

    assert res.status_code == 400
    assert "BUILD_FRANCE_ZZZ" not in GAMES[game_id].orders


def test_valid_coast_and_illegal_but_real_moves_are_still_accepted():
    """Drafting a bad move is allowed: the validator flags it and the engine refuses it."""
    game_id = _new_game()

    legal_coast = client.post(
        f"/api/order?game_id={game_id}",
        json={
            "order": _order_payload(
                unit_id="FRA_F_BRE", unit_type="F", origin="BRE", target="SPA", target_coast="NC"
            )
        },
    )
    illegal_move = client.post(
        f"/api/order?game_id={game_id}", json={"order": _order_payload(target="MOS")}
    )

    assert legal_coast.status_code == 200
    assert illegal_move.status_code == 200
    assert any(i["code"] == "ILLEGAL_MOVE" for i in illegal_move.json()["issues"])


def test_incomplete_support_does_not_break_the_game():
    game_id = _new_game()
    payload = _order_payload(order_type="SUPPORT", target=None, aux_unit_origin=None)

    drafted = client.post(f"/api/order?game_id={game_id}", json={"order": payload})

    assert drafted.status_code == 200
    assert any(i["code"] == "ILLEGAL_SUPPORT" for i in drafted.json()["issues"])
    assert client.get(f"/api/game?game_id={game_id}").status_code == 200
    assert (
        client.post(f"/api/adjudicate?game_id={game_id}", headers=_auth_headers()).status_code
        == 200
    )


def test_batch_with_one_bad_order_changes_nothing():
    game_id = _new_game()
    res = client.post(
        f"/api/orders/batch?game_id={game_id}",
        json={
            "power": "FRANCE",
            "orders": [
                _order_payload(),
                _order_payload(unit_id="FRA_A_MAR", origin="MAR", target="ZZZ"),
            ],
        },
    )

    assert res.status_code == 400
    assert GAMES[game_id].orders["FRA_A_PAR"].order_type == OrderType.HOLD


def test_a_coast_on_an_army_order_is_ignored():
    game_id = _new_game()
    _place_unit(game_id, "FRA_A_MAR", "GAS")
    order = _order_payload(unit_id="FRA_A_MAR", origin="GAS", target="SPA", target_coast="NC")

    client.post(f"/api/order?game_id={game_id}", json={"order": order})
    client.post(f"/api/orders/batch?game_id={game_id}", json={"power": "FRANCE", "orders": [order]})
    client.post(f"/api/adjudicate?game_id={game_id}", headers=_auth_headers())

    assert [(u.province, u.coast) for u in GAMES[game_id].units if u.id == "FRA_A_MAR"] == [
        ("SPA", None)
    ]


def test_order_response_includes_security_headers():
    game_id = _new_game()
    res = client.post(f"/api/order?game_id={game_id}", json={"order": _order_payload()})
    assert res.status_code == 200
    assert res.headers["X-Content-Type-Options"] == "nosniff"
    assert res.headers["X-Frame-Options"] == "DENY"
    assert res.headers["Referrer-Policy"] == "strict-origin-when-cross-origin"
    assert res.headers["Permissions-Policy"] == "geolocation=(), camera=(), microphone=()"


def test_order_returns_before_background_persist_and_does_not_stall_keepalive():
    game_id = _new_game()
    persist_started = threading.Event()
    persist_finished = threading.Event()

    async def slow_persist(gid: str) -> None:
        persist_started.set()
        await asyncio.sleep(0.35)
        persist_finished.set()

    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]

    config = uvicorn.Config(app, host="127.0.0.1", port=port, log_level="error")
    server = uvicorn.Server(config)
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()

    try:
        deadline = time.monotonic() + 5.0
        while not server.started and time.monotonic() < deadline:
            time.sleep(0.02)

        with (
            patch.object(store, "persist_game", side_effect=slow_persist),
            httpx.Client(base_url=f"http://127.0.0.1:{port}", timeout=5.0) as http,
        ):
            t0 = time.perf_counter()
            r1 = http.post(f"/api/order?game_id={game_id}", json={"order": _order_payload()})
            t1 = time.perf_counter()
            # Second request reuses the keep-alive socket while slow_persist is still sleeping.
            r2 = http.post(
                f"/api/order?game_id={game_id}",
                json={"order": _order_payload(target="PIC")},
            )
            t2 = time.perf_counter()

        assert r1.status_code == 200
        assert r2.status_code == 200
        assert r1.headers["x-content-type-options"] == "nosniff"
        assert (t1 - t0) < 0.25
        assert (t2 - t1) < 0.25
        assert persist_started.wait(timeout=2.0)
        assert persist_finished.wait(timeout=2.0)
    finally:
        server.should_exit = True
        thread.join(timeout=5.0)


def test_two_player_order_background_broadcast_preserves_fog_of_war():
    created = client.post(
        "/api/games",
        json={
            "name": "Bg Broadcast FoW",
            "creator_power": "FRANCE",
            "user_id": ALICE_ID,
            "email": "alice@test.com",
        },
        headers=alice_headers(),
    )
    gid = created.json()["game_id"]
    client.post(
        f"/api/games/{gid}/join",
        json={"power": "GERMANY", "user_id": BOB_ID, "email": "bob@test.com"},
        headers={"Authorization": f"Bearer {make_jwt(BOB_ID, 'bob@test.com')}"},
    )

    with client.websocket_connect(f"/ws/games/{gid}?handshake=1&power=GERMANY") as bob_ws:
        bob_ws.send_json({"type": "auth", "token": make_jwt(BOB_ID, "bob@test.com")})
        initial = bob_ws.receive_json()
        assert initial["type"] == "game_update"

        res = client.post(
            f"/api/order?game_id={gid}",
            json={"order": _order_payload()},
            headers=alice_headers(),
        )
        assert res.status_code == 200
        assert res.json()["orders"]["FRA_A_PAR"]["order_type"] == "MOVE"
        assert res.json()["orders"]["FRA_A_PAR"]["target"] == "BUR"

        bob_push = bob_ws.receive_json()
        assert bob_push["type"] == "game_update"
        assert bob_push["state"]["orders"]["FRA_A_PAR"]["order_type"] == "HOLD"
        assert bob_push["state"]["orders"]["FRA_A_PAR"]["target"] is None


@pytest.mark.usefixtures("forget_games_made_by_test")
@pytest.mark.parametrize("order_type", ["BUILD", "RETREAT", "WAIVE", "DISBAND"])
def test_an_order_type_the_phase_does_not_take_is_refused(order_type):
    game_id = _new_game()
    payload = _order_payload(
        order_type=order_type, target="BUR" if order_type == "RETREAT" else None
    )
    res = client.post(f"/api/order?game_id={game_id}", json={"order": payload})
    assert res.status_code == 422
    assert GAMES[game_id].orders["FRA_A_PAR"].order_type == "HOLD"
    batch = client.post(
        f"/api/orders/batch?game_id={game_id}", json={"power": "FRANCE", "orders": [payload]}
    )
    assert batch.status_code == 422


@pytest.mark.usefixtures("forget_games_made_by_test")
def test_an_oversized_order_field_is_refused_without_being_echoed():
    game_id = _new_game()
    res = client.post(
        f"/api/order?game_id={game_id}", json={"order": _order_payload(target="B" * 100_000)}
    )
    assert res.status_code == 422
    assert len(res.text) < 500


@pytest.mark.usefixtures("forget_games_made_by_test")
def test_a_batch_has_a_size_limit():
    game_id = _new_game()
    orders = [_order_payload(order_type="HOLD", target=None)] * 201
    res = client.post(
        f"/api/orders/batch?game_id={game_id}", json={"power": "FRANCE", "orders": orders}
    )
    assert res.status_code == 422
