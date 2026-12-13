"""Adversary, secrecy, persistence, and stats tests for final surrender (#797)."""

import os

import jwt
import pytest
from engine.game_record import build_game_record
from engine.global_stats import sum_records
from engine.order_utils import create_default_orders
from engine.phase_timer import start_phase_clock
from engine.topology.registry import get_topology
from fastapi.testclient import TestClient
from main import app
from services.profile_service import aggregate_career_stats_and_history, build_shared_games
from storage import supabase as supabase_mod
from storage.store import GAME_HISTORY, GAME_SUMMARIES, GAMES, PRIVATE_SANDBOXES
from storage.supabase_codec import build_summary_from_row
from tests.integration.storage.helpers import FakeSupabase, _restart_container
from tests.ws_testing import receive_json

client = TestClient(app)
pytestmark = pytest.mark.usefixtures("forget_games_made_by_test")

ALICE_ID = "00000000-0000-0000-0000-000000000a01"
BOB_ID = "00000000-0000-0000-0000-000000000b02"
CAROL_ID = "00000000-0000-0000-0000-000000000c03"
DAVE_ID = "00000000-0000-0000-0000-000000000d04"


def make_jwt(uid: str, email: str) -> str:
    secret = os.getenv("SUPABASE_JWT_SECRET", "k" * 32)
    return jwt.encode(
        {"sub": uid, "email": email, "aud": "authenticated"}, secret, algorithm="HS256"
    )


def _h(uid: str, email: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {make_jwt(uid, email)}"}


def _create_three_player_match(*, is_private: bool = False, passcode: str | None = None) -> str:
    body: dict = {
        "name": "Final Surrender Match",
        "creator_power": "FRANCE",
        "user_id": ALICE_ID,
        "display_name": "Alice",
        "is_private": is_private,
        "rules": {"timer_mode": "per_phase", "phase_minutes": 10},
    }
    if passcode:
        body["passcode"] = passcode
    res = client.post("/api/games", json=body, headers=_h(ALICE_ID, "alice@test.com"))
    assert res.status_code == 200, res.text
    gid = res.json()["game_id"]

    join_extra = {"passcode": passcode} if passcode else {}
    assert (
        client.post(
            f"/api/games/{gid}/join",
            json={"power": "GERMANY", "user_id": BOB_ID, "display_name": "Bob", **join_extra},
            headers=_h(BOB_ID, "bob@test.com"),
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/games/{gid}/join",
            json={"power": "ENGLAND", "user_id": CAROL_ID, "display_name": "Carol", **join_extra},
            headers=_h(CAROL_ID, "carol@test.com"),
        ).status_code
        == 200
    )
    return gid


def test_leave_retired_and_release_seat_refused_on_live_match():
    gid = _create_three_player_match()
    assert (
        client.post(
            f"/api/games/{gid}/leave",
            json={"power": "GERMANY", "user_id": BOB_ID},
            headers=_h(BOB_ID, "bob@test.com"),
        ).status_code
        == 404
    )
    rel = client.post(
        f"/api/games/{gid}/release-seat",
        json={"power": "GERMANY", "user_id": BOB_ID},
        headers=_h(BOB_ID, "bob@test.com"),
    )
    assert rel.status_code == 409
    assert "surrender" in rel.json()["detail"].lower()


def test_surrender_evicts_ephemeral_sandbox_but_keeps_saved_sandbox():
    gid = _create_three_player_match()
    sbx = client.post(
        f"/api/sandbox/enter?game_id={gid}",
        json={"power": "GERMANY"},
        headers=_h(BOB_ID, "bob@test.com"),
    )
    assert sbx.status_code == 200
    sbx_id = sbx.json()["game_id"]
    assert sbx_id in PRIVATE_SANDBOXES

    saved = client.post(
        "/api/games/new-sandbox",
        json={"name": "Bob Study", "display_name": "Bob"},
        headers=_h(BOB_ID, "bob@test.com"),
    )
    assert saved.status_code == 200
    saved_id = saved.json()["game_id"]

    surr = client.post(
        f"/api/games/{gid}/surrender",
        json={"power": "GERMANY", "user_id": BOB_ID},
        headers=_h(BOB_ID, "bob@test.com"),
    )
    assert surr.status_code == 200
    assert sbx_id not in PRIVATE_SANDBOXES
    assert sbx_id not in GAMES
    assert saved_id in GAMES


def test_surrendered_player_adversary_matrix_and_replacement_clock():
    gid = _create_three_player_match(is_private=True, passcode="secret123")
    bob_hdrs = _h(BOB_ID, "bob@test.com")
    alice_hdrs = _h(ALICE_ID, "alice@test.com")
    dave_hdrs = _h(DAVE_ID, "dave@test.com")

    # Seed public and private press, and start the phase clock before Bob surrenders.
    start_phase_clock(GAMES[gid], ["FRANCE", "GERMANY", "ENGLAND"], 1000.0)
    assert (
        client.post(
            f"/api/press?game_id={gid}",
            json={"power": "FRANCE", "body": "Public dispatch", "recipients": []},
            headers=alice_hdrs,
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/press?game_id={gid}",
            json={"power": "FRANCE", "body": "Secret to Germany", "recipients": ["GERMANY"]},
            headers=alice_hdrs,
        ).status_code
        == 200
    )

    # Bob holds a WebSocket connection on GERMANY before surrendering.
    bob_token = make_jwt(BOB_ID, "bob@test.com")
    with client.websocket_connect(f"/ws/games/{gid}?handshake=1&power=GERMANY") as ws_bob:
        ws_bob.send_json({"type": "auth", "token": bob_token})
        assert receive_json(ws_bob)["type"] == "game_update"

        # Bob surrenders GERMANY.
        surr = client.post(
            f"/api/games/{gid}/surrender",
            json={"power": "GERMANY", "user_id": BOB_ID},
            headers=bob_hdrs,
        )
        assert surr.status_code == 200
        # Surrender response itself is masked for a spectator (no foreign moves).
        assert "GERMANY" not in surr.json()["summary"]["participants"]
        assert "GERMANY" in surr.json()["state"]["surrendered_powers"]

        # Bob's existing socket receives a spectator-masked update.
        after_surr = receive_json(ws_bob)
        assert after_surr["type"] == "game_update"
        assert after_surr["state"]["orders"] == {
            k: o.model_dump(mode="json")
            for k, o in create_default_orders(
                GAMES[gid].units, GAMES[gid].phase, GAMES[gid].builds
            ).items()
        }

        # Bob cannot rejoin GERMANY or another open seat (ITALY).
        for target in ("GERMANY", "ITALY"):
            res = client.post(
                f"/api/games/{gid}/join",
                json={"power": target, "user_id": BOB_ID, "passcode": "secret123"},
                headers=bob_hdrs,
            )
            assert res.status_code == 403

        # Dave claims the freed GERMANY seat and joins the clock at once.
        claim = client.post(
            f"/api/games/{gid}/join",
            json={
                "power": "GERMANY",
                "user_id": DAVE_ID,
                "display_name": "Dave",
                "passcode": "secret123",
            },
            headers=dave_hdrs,
        )
        assert claim.status_code == 200
        assert "GERMANY" not in claim.json()["state"]["surrendered_powers"]
        # Clock immediately counts Dave (FRANCE, ENGLAND, GERMANY -> 3 active).
        assert GAMES[gid].timer is not None
        assert GAMES[gid].timer.players == ["FRANCE", "ENGLAND", "GERMANY"]
        assert GAMES[gid].timer.extensions_needed == 3

        # Dave submits a secret order for GERMANY; Bob's existing socket must not see it.
        ger_unit = next(u for u in GAMES[gid].units if u.power == "GERMANY")
        ger_move = {
            "unit_id": ger_unit.id,
            "power": "GERMANY",
            "unit_type": ger_unit.unit_type.value,
            "origin": ger_unit.province,
            "order_type": "MOVE",
            "target": "MUN" if ger_unit.province != "MUN" else "RUH",
            "is_explicit": True,
        }
        assert (
            client.post(
                f"/api/order?game_id={gid}", json={"order": ger_move}, headers=dave_hdrs
            ).status_code
            == 200
        )
        ws_msg = receive_json(ws_bob)
        assert ws_msg["state"]["orders"][ger_unit.id]["order_type"] == "HOLD"

    # Dave also surrenders; Bob STILL cannot rejoin GERMANY.
    assert (
        client.post(
            f"/api/games/{gid}/surrender",
            json={"power": "GERMANY", "user_id": DAVE_ID},
            headers=dave_hdrs,
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/games/{gid}/join",
            json={"power": "GERMANY", "user_id": BOB_ID, "passcode": "secret123"},
            headers=bob_hdrs,
        ).status_code
        == 403
    )

    # Bob tries orders, batch, finalize, unfinalize, draw, press send, sandbox/enter -> all 403.
    fra_unit = next(u for u in GAMES[gid].units if u.power == "FRANCE")
    for pwr, unit in (("GERMANY", ger_unit), ("FRANCE", fra_unit)):
        order = {
            "unit_id": unit.id,
            "power": pwr,
            "unit_type": unit.unit_type.value,
            "origin": unit.province,
            "order_type": "HOLD",
            "is_explicit": True,
        }
        assert (
            client.post(
                f"/api/order?game_id={gid}", json={"order": order}, headers=bob_hdrs
            ).status_code
            == 403
        )
        assert (
            client.post(
                f"/api/orders/batch?game_id={gid}",
                json={"power": pwr, "orders": [order]},
                headers=bob_hdrs,
            ).status_code
            == 403
        )
        assert (
            client.post(
                f"/api/finalize?game_id={gid}",
                json={"power": pwr, "force": True},
                headers=bob_hdrs,
            ).status_code
            == 403
        )
        assert (
            client.post(
                f"/api/unfinalize?game_id={gid}",
                json={"power": pwr},
                headers=bob_hdrs,
            ).status_code
            == 403
        )
        assert (
            client.post(
                f"/api/games/{gid}/draw/propose",
                json={"power": pwr, "powers": ["FRANCE", "ENGLAND"]},
                headers=bob_hdrs,
            ).status_code
            == 403
        )
        assert (
            client.post(
                f"/api/press?game_id={gid}",
                json={"power": pwr, "body": "Sneaky", "recipients": []},
                headers=bob_hdrs,
            ).status_code
            == 403
        )
        assert (
            client.post(
                f"/api/sandbox/enter?game_id={gid}",
                json={"power": pwr},
                headers=bob_hdrs,
            ).status_code
            == 403
        )

    # Banned (including unlifted surrender) players lose the private-match passcode bypass,
    # but can still spectate with the passcode and see only public press and masked orders.
    assert client.get(f"/api/game?game_id={gid}&power=FRANCE", headers=bob_hdrs).status_code == 403
    view_res = client.get(
        f"/api/game?game_id={gid}&power=FRANCE",
        headers={**bob_hdrs, "X-Passcode": "secret123"},
    )
    assert view_res.status_code == 200
    press_res = client.get(
        f"/api/press?game_id={gid}",
        headers={**bob_hdrs, "X-Passcode": "secret123"},
    )
    assert press_res.status_code == 200
    assert [m["body"] for m in press_res.json()["messages"]] == ["Public dispatch"]

    # New WebSocket claiming ?power=GERMANY or ?power=FRANCE still gets spectator-masked state.
    assert (
        client.post(
            f"/api/order?game_id={gid}",
            json={
                "order": {
                    "unit_id": fra_unit.id,
                    "power": "FRANCE",
                    "unit_type": fra_unit.unit_type.value,
                    "origin": fra_unit.province,
                    "order_type": "MOVE",
                    "target": "BUR",
                    "is_explicit": True,
                }
            },
            headers=alice_hdrs,
        ).status_code
        == 200
    )
    with client.websocket_connect(f"/ws/games/{gid}?handshake=1&power=FRANCE") as ws_new:
        ws_new.send_json({"type": "auth", "token": bob_token, "passcode": "secret123"})
        snap = receive_json(ws_new)
        assert snap["state"]["orders"][fra_unit.id]["order_type"] == "HOLD"


def test_surrendered_host_keeps_host_powers_and_can_lift_ban():
    gid = _create_three_player_match()
    alice_hdrs = _h(ALICE_ID, "alice@test.com")
    bob_hdrs = _h(BOB_ID, "bob@test.com")

    # Host Alice surrenders FRANCE.
    assert (
        client.post(
            f"/api/games/{gid}/surrender",
            json={"power": "FRANCE", "user_id": ALICE_ID},
            headers=alice_hdrs,
        ).status_code
        == 200
    )
    # Surrendered host still keeps host/admin powers.
    admin_status = client.get(f"/api/admin/status?game_id={gid}", headers=alice_hdrs)
    assert admin_status.status_code == 200
    assert admin_status.json()["is_creator"] is True

    # Bob (not host) cannot lift Alice's ban.
    assert (
        client.post(
            f"/api/games/{gid}/unban",
            json={"target_user_id": ALICE_ID},
            headers=bob_hdrs,
        ).status_code
        == 403
    )

    # Alice (host) lifts her own ban and can rejoin.
    lifted = client.post(
        f"/api/games/{gid}/unban",
        json={"target_user_id": ALICE_ID},
        headers=alice_hdrs,
    )
    assert lifted.status_code == 200
    rejoin = client.post(
        f"/api/games/{gid}/join",
        json={"power": "FRANCE", "user_id": ALICE_ID, "display_name": "Alice"},
        headers=alice_hdrs,
    )
    assert rejoin.status_code == 200


def test_persistence_roundtrip_and_legacy_surrendered_stay_row_migration(monkeypatch):
    fake = FakeSupabase()
    fake.profiles[ALICE_ID] = "Alice"
    fake.profiles[BOB_ID] = "Bob"
    fake.profiles[CAROL_ID] = "Carol"
    monkeypatch.setattr(supabase_mod, "is_persistence_enabled", lambda: True)
    monkeypatch.setattr(supabase_mod, "resolve_game_db_id", fake.resolve_db_id)
    monkeypatch.setattr(supabase_mod, "save_game_to_db", fake.save)
    monkeypatch.setattr(supabase_mod, "load_game_from_db", fake.load)
    monkeypatch.setattr(supabase_mod, "load_all_summaries_from_db", fake.load_all)

    gid = _create_three_player_match()
    assert (
        client.post(
            f"/api/games/{gid}/surrender",
            json={"power": "GERMANY", "user_id": BOB_ID},
            headers=_h(BOB_ID, "bob@test.com"),
        ).status_code
        == 200
    )
    assert any(r["surrendered"] and r["left_at"] is not None for r in fake.participants[gid])

    # Restart container: Bob's ban persists and Bob cannot rejoin.
    _restart_container(gid)
    assert (
        client.post(
            f"/api/games/{gid}/join",
            json={"power": "GERMANY", "user_id": BOB_ID},
            headers=_h(BOB_ID, "bob@test.com"),
        ).status_code
        == 403
    )

    # Legacy DB row with surrendered=true and left_at=null decodes as surrendered-and-out.
    decoded = build_summary_from_row(
        {
            "room_code": "mp_legacy",
            "name": "Legacy",
            "game_type": "PUBLIC",
            "status": "active",
            "map_id": "standard",
            "created_at": "2026-12-01T00:00:00+00:00",
            "game_participants": [
                {
                    "power": "FRANCE",
                    "user_id": ALICE_ID,
                    "joined_at": "2026-12-01T00:00:00+00:00",
                    "left_at": None,
                    "surrendered": False,
                },
                {
                    "power": "GERMANY",
                    "user_id": BOB_ID,
                    "joined_at": "2026-12-01T00:00:00+00:00",
                    "left_at": None,
                    "surrendered": True,
                    "surrendered_at": "2026-12-02T00:00:00+00:00",
                },
            ],
        }
    )
    assert decoded is not None
    assert "GERMANY" not in decoded.participants
    assert "GERMANY" in decoded.surrendered_powers
    assert len(decoded.surrendered_participants) == 1
    assert decoded.surrendered_participants[0].user_id == BOB_ID


def test_surrender_counts_in_profile_history_and_global_stats():
    gid = _create_three_player_match()
    # Bob surrenders GERMANY; Dave takes GERMANY and later France wins solo.
    assert (
        client.post(
            f"/api/games/{gid}/surrender",
            json={"power": "GERMANY", "user_id": BOB_ID},
            headers=_h(BOB_ID, "bob@test.com"),
        ).status_code
        == 200
    )
    game = GAMES[gid]
    summary = GAME_SUMMARIES[gid]
    # Mark France as the 18-SC solo winner after Bob's surrender.
    topo = get_topology(game.map_id)
    for p in list(topo.supply_centers)[:18]:
        game.ownership[p] = "FRANCE"
    game.winner = "FRANCE"
    summary.winner = "FRANCE"
    summary.status = "completed"

    # Bob's profile history and shared games still count his surrender.
    stats, page = aggregate_career_stats_and_history(BOB_ID, {gid: summary}, {})
    assert stats.games_played == 1
    assert page.items[0].result == "Surrendered"
    shared = build_shared_games(ALICE_ID, BOB_ID, {gid: summary})
    assert len(shared) == 1
    assert shared[0].outcome == "Surrendered"

    # Global stats record counts GERMANY as surrendered.
    record = build_game_record(GAME_HISTORY.get(gid, []), game, summary)
    ger_rec = next(p for p in record.powers if p.power == "GERMANY")
    assert ger_rec.outcome == "surrendered"
    sums = sum_records([record])
    ger_sum = next(p for p in sums.powers if p.power == "GERMANY")
    assert ger_sum.surrendered == 1
