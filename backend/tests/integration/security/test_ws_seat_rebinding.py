"""Adversarial WebSocket tests for seat changes: random start, leave, and surrender (#764)."""

import pytest
from fastapi.testclient import TestClient
from main import app
from services import waiting_room
from tests.integration.security.helpers import (
    ALICE_ID,
    BOB_ID,
    alice_headers,
    auth_headers,
    bob_headers,
    make_jwt,
)
from tests.ws_testing import receive_json

CAROL_ID = "00000000-0000-0000-0000-000000000003"
pytestmark = pytest.mark.usefixtures("forget_games_made_by_test")
client = TestClient(app)


def _carol_headers():
    return auth_headers(CAROL_ID, "carol@test.com")


def _drain_until_game_update(ws, predicate):
    for _ in range(10):
        msg = receive_json(ws)
        if msg.get("type") == "game_update" and predicate(msg):
            return msg
    raise AssertionError("Expected matching game_update did not arrive")


@pytest.mark.waiting_room
def test_random_assignment_start_rebinds_existing_websocket_and_hides_old_seat(monkeypatch):
    # Alice creates a random-assignment match without taking a seat yet, then joins the pool.
    create_res = client.post(
        "/api/games",
        json={
            "name": "Random Seat WS",
            "user_id": ALICE_ID,
            "creator_power": None,
            "rules": {
                "assignment": "random",
                "start_unlock": "full",
                "inactive_powers": ["AUSTRIA", "GERMANY", "ITALY", "RUSSIA", "TURKEY"],
            },
        },
        headers=alice_headers(),
    )
    assert create_res.status_code == 200, create_res.text
    gid = create_res.json()["game_id"]
    from storage.store import GAME_SUMMARIES

    assert GAME_SUMMARIES[gid].status == "pregame", GAME_SUMMARIES[gid].status
    assert GAME_SUMMARIES[gid].rules.assignment == "random", GAME_SUMMARIES[gid].rules

    join_alice = client.post(
        f"/api/games/{gid}/join",
        json={"user_id": ALICE_ID},
        headers=alice_headers(),
    )
    assert join_alice.status_code == 200, join_alice.text
    alice_placeholder = next(
        p["power"]
        for p in join_alice.json()["summary"]["participants"].values()
        if p["user_id"] == ALICE_ID
    )

    join_bob = client.post(
        f"/api/games/{gid}/join",
        json={"user_id": BOB_ID},
        headers=bob_headers(),
    )
    assert join_bob.status_code == 200
    bob_placeholder = next(
        p["power"]
        for p in join_bob.json()["summary"]["participants"].values()
        if p["user_id"] == BOB_ID
    )
    assert alice_placeholder != bob_placeholder

    # Force draw_countries to swap their seats so Alice's placeholder goes to Bob.
    def deterministic_swap(summary):
        p_alice = summary.participants.pop(alice_placeholder)
        p_bob = summary.participants.pop(bob_placeholder)
        p_alice.power = bob_placeholder
        p_bob.power = alice_placeholder
        summary.participants[bob_placeholder] = p_alice
        summary.participants[alice_placeholder] = p_bob

    monkeypatch.setattr(waiting_room, "draw_countries", deterministic_swap)

    alice_token = make_jwt(ALICE_ID, "alice@test.com")
    with client.websocket_connect(
        f"/ws/games/{gid}?handshake=1&power={alice_placeholder}"
    ) as ws_alice:
        ws_alice.send_json({"type": "auth", "token": alice_token})
        init_msg = receive_json(ws_alice)
        assert init_msg["type"] == "game_update"

        start_res = client.post(f"/api/games/{gid}/start", headers=alice_headers())
        assert start_res.status_code == 200

        # Bob now holds `alice_placeholder` and submits a secret order on a unit of that power.
        bob_unit = next(
            u for u in start_res.json()["state"]["units"] if u["power"] == alice_placeholder
        )
        # Pick any valid move target from unit_options or simply mark an explicit HOLD/MOVE.
        opts = start_res.json()["state"]["unit_options"].get(bob_unit["id"], {})
        target = opts.get("direct_moves", [None])[0]
        assert target is not None
        order_res = client.post(
            f"/api/order?game_id={gid}",
            json={
                "order": {
                    "unit_id": bob_unit["id"],
                    "power": alice_placeholder,
                    "unit_type": bob_unit["unit_type"],
                    "origin": bob_unit["province"],
                    "order_type": "MOVE",
                    "target": target,
                    "is_explicit": True,
                }
            },
            headers=bob_headers(),
        )
        assert order_res.status_code == 200

        # Alice's existing socket must receive the broadcast with Bob's order masked out.
        upd = _drain_until_game_update(
            ws_alice,
            lambda m: (
                m["summary"]["status"] == "active"
                and m["state"]["state_revision"] >= order_res.json()["state_revision"]
            ),
        )
        assert upd["state"]["orders"][bob_unit["id"]]["order_type"] == "HOLD"
        assert upd["state"]["orders"][bob_unit["id"]].get("target") != target

        # Bob sends private press from his drawn seat (`alice_placeholder`); Alice's open socket
        # (now rebound to `bob_placeholder`) must not receive it.
        # Add a 3rd player? No, private press to an inactive power or self isn't valid, so check
        # Alice's own orders/refresh after Bob's order:
        # Refresh on the same open socket must also mask Bob's seat.
        ws_alice.send_json({"type": "refresh"})
        refreshed = receive_json(ws_alice)
        assert refreshed["type"] == "game_update"
        assert refreshed["state"]["orders"][bob_unit["id"]]["order_type"] == "HOLD"


@pytest.mark.parametrize("mode", ["leave", "surrender_leave"])
def test_vacating_seat_revokes_existing_websocket_access(mode: str):
    # Carol hosts (so leaving never deletes the game); Alice takes FRANCE, Bob later takes FRANCE.
    create_res = client.post(
        "/api/games",
        json={"name": f"Vacate WS {mode}", "creator_power": "GERMANY", "user_id": CAROL_ID},
        headers=_carol_headers(),
    )
    assert create_res.status_code == 200
    gid = create_res.json()["game_id"]

    join_alice = client.post(
        f"/api/games/{gid}/join",
        json={"power": "FRANCE", "user_id": ALICE_ID},
        headers=alice_headers(),
    )
    assert join_alice.status_code == 200

    alice_token = make_jwt(ALICE_ID, "alice@test.com")
    with client.websocket_connect(f"/ws/games/{gid}?handshake=1&power=FRANCE") as ws_alice_tab2:
        ws_alice_tab2.send_json({"type": "auth", "token": alice_token})
        init_msg = receive_json(ws_alice_tab2)
        assert init_msg["type"] == "game_update"

        # Alice vacates FRANCE from another tab.
        if mode == "leave":
            vacate = client.post(
                f"/api/games/{gid}/leave",
                json={"power": "FRANCE", "user_id": ALICE_ID},
                headers=alice_headers(),
            )
        else:
            vacate = client.post(
                f"/api/games/{gid}/surrender",
                json={"power": "FRANCE", "user_id": ALICE_ID, "leave": True},
                headers=alice_headers(),
            )
        assert vacate.status_code == 200

        # Bob takes over FRANCE.
        join_bob = client.post(
            f"/api/games/{gid}/join",
            json={"power": "FRANCE", "user_id": BOB_ID},
            headers=bob_headers(),
        )
        assert join_bob.status_code == 200

        # Bob submits a secret move for FRANCE.
        order_res = client.post(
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
            headers=bob_headers(),
        )
        assert order_res.status_code == 200

        # Carol sends private press to FRANCE (Bob), and Bob marks press read.
        press_res = client.post(
            f"/api/press?game_id={gid}",
            json={"power": "GERMANY", "recipients": ["FRANCE"], "body": "Secret treaty"},
            headers=_carol_headers(),
        )
        assert press_res.status_code == 200, press_res.text

        read_res = client.post(
            f"/api/press/read?game_id={gid}",
            json={"power": "FRANCE", "channel": "FRANCE+GERMANY", "seq": 1},
            headers=bob_headers(),
        )
        assert read_res.status_code == 200, read_res.text

        # Now Bob submits another order so we have a guaranteed game_update after press/read.
        order_res2 = client.post(
            f"/api/order?game_id={gid}",
            json={
                "order": {
                    "unit_id": "FRA_A_MAR",
                    "power": "FRANCE",
                    "unit_type": "A",
                    "origin": "MAR",
                    "order_type": "MOVE",
                    "target": "PIE",
                    "is_explicit": True,
                }
            },
            headers=bob_headers(),
        )
        assert order_res2.status_code == 200

        # Drain all messages on Alice's open Tab 2 socket up to order_res2's state_revision:
        # she must never receive Bob's secret orders, private press, or press_read.
        seen_final = False
        for _ in range(15):
            msg = receive_json(ws_alice_tab2)
            assert msg["type"] != "press", f"Leaked private press: {msg}"
            assert msg["type"] != "press_read", f"Leaked press_read: {msg}"
            if msg["type"] == "game_update":
                assert msg["state"]["orders"]["FRA_A_PAR"]["order_type"] == "HOLD"
                assert msg["state"]["orders"]["FRA_A_MAR"]["order_type"] == "HOLD"
                if msg["state"]["state_revision"] >= order_res2.json()["state_revision"]:
                    seen_final = True
                    break
        assert seen_final

        # Refresh on Alice's Tab 2 socket must also see masked state.
        ws_alice_tab2.send_json({"type": "refresh"})
        refreshed = receive_json(ws_alice_tab2)
        assert refreshed["type"] == "game_update"
        assert refreshed["state"]["orders"]["FRA_A_PAR"]["order_type"] == "HOLD"
        assert refreshed["state"]["orders"]["FRA_A_MAR"]["order_type"] == "HOLD"
