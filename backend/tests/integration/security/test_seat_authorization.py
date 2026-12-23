"""Only a seat's holder acts for it: orders, batches, build slots, surrender and leave, timers, passcodes and admin checks."""

import pytest
from domain.orders import OrderType
from fastapi.testclient import TestClient
from main import app
from storage.store import GAME_SUMMARIES, GAMES
from tests.integration.security.helpers import (
    ALICE_ID,
    alice_headers,
    auth_headers,
    bob_headers,
    secret_plan_match,
)

client = TestClient(app)
pytestmark = pytest.mark.usefixtures("forget_games_made_by_test")


def test_seat_authorization_prevents_opponent_order_tampering():
    # Alice creates match as FRANCE
    alice_id = "00000000-0000-0000-0000-000000000001"
    res_create = client.post(
        "/api/games",
        json={
            "name": "Auth Match",
            "creator_power": "FRANCE",
            "user_id": alice_id,
            "email": "alice@test.com",
        },
        headers=auth_headers(alice_id, "alice@test.com"),
    )
    assert res_create.status_code == 200
    gid = res_create.json()["game_id"]

    # Bob joins as GERMANY
    bob_id = "00000000-0000-0000-0000-000000000002"
    res_join = client.post(
        f"/api/games/{gid}/join",
        json={"power": "GERMANY", "user_id": bob_id, "email": "bob@test.com"},
        headers=auth_headers(bob_id, "bob@test.com"),
    )
    assert res_join.status_code == 200

    # Bob attempts to move Alice's French army in Paris
    malicious_order = {
        "unit_id": "FRA_A_PAR",
        "power": "FRANCE",
        "unit_type": "A",
        "origin": "PAR",
        "order_type": "MOVE",
        "target": "PIC",
        "is_explicit": True,
    }
    res_tamper = client.post(
        f"/api/order?game_id={gid}",
        json={"order": malicious_order},
        headers=auth_headers(bob_id, "bob@test.com"),
    )
    assert res_tamper.status_code == 403

    # Unauthenticated attacker attempts to finalize France
    res_unauth = client.post(
        f"/api/finalize?game_id={gid}",
        json={"power": "FRANCE", "force": True},
    )
    assert res_unauth.status_code == 401

    # Bob attempts to finalize France
    res_bob_finalize = client.post(
        f"/api/finalize?game_id={gid}",
        json={"power": "FRANCE", "force": True},
        headers=auth_headers(bob_id, "bob@test.com"),
    )
    assert res_bob_finalize.status_code == 403

    # Alice finalizes France successfully
    res_alice_finalize = client.post(
        f"/api/finalize?game_id={gid}",
        json={"power": "FRANCE", "force": True},
        headers=auth_headers(alice_id, "alice@test.com"),
    )
    assert res_alice_finalize.status_code == 200


def test_surrender_and_leave_idor_protection():
    alice_id = "00000000-0000-0000-0000-000000000001"
    bob_id = "00000000-0000-0000-0000-000000000002"

    res_create = client.post(
        "/api/games",
        json={
            "name": "IDOR Match",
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

    # Bob tries to surrender Alice's France
    res_surrender = client.post(
        f"/api/games/{gid}/surrender",
        json={"power": "FRANCE", "user_id": bob_id},
        headers=auth_headers(bob_id, "bob@test.com"),
    )
    assert res_surrender.status_code == 403

    # Retired /leave route is gone
    res_leave = client.post(
        f"/api/games/{gid}/leave",
        json={"power": "FRANCE", "user_id": bob_id},
        headers=auth_headers(bob_id, "bob@test.com"),
    )
    assert res_leave.status_code == 404

    # France is still occupied by Alice
    summary = GAME_SUMMARIES[gid]
    assert "FRANCE" in summary.participants
    assert summary.participants["FRANCE"].user_id == alice_id


def test_private_game_passcode_enforced():
    alice_id = "00000000-0000-0000-0000-000000000001"
    res_create = client.post(
        "/api/games",
        json={
            "name": "Secret Campaign",
            "creator_power": "FRANCE",
            "user_id": alice_id,
            "email": "alice@test.com",
            "is_private": True,
            "passcode": "supersecretpassword",
        },
        headers=auth_headers(alice_id, "alice@test.com"),
    )
    assert res_create.status_code == 200
    gid = res_create.json()["game_id"]

    # Request without passcode is forbidden
    res_no_pw = client.get(f"/api/game?game_id={gid}")
    assert res_no_pw.status_code == 403

    # Request with wrong passcode is forbidden
    res_bad_pw = client.get(f"/api/game?game_id={gid}", headers={"X-Passcode": "wrongpassword"})
    assert res_bad_pw.status_code == 403

    # Request with correct passcode succeeds
    res_good_pw = client.get(
        f"/api/game?game_id={gid}", headers={"X-Passcode": "supersecretpassword"}
    )
    assert res_good_pw.status_code == 200


def test_timer_action_authorization():
    alice_id = "00000000-0000-0000-0000-000000000001"
    bob_id = "00000000-0000-0000-0000-000000000002"

    res_create = client.post(
        "/api/games",
        json={
            "name": "Timer Match",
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

    # Bob (non-host) cannot start the timer
    res_start = client.post(
        f"/api/games/{gid}/timer/start",
        headers=auth_headers(bob_id, "bob@test.com"),
    )
    assert res_start.status_code == 403

    # Alice (host) starts the timer -> enters VOTING
    res_alice_start = client.post(
        f"/api/games/{gid}/timer/start",
        headers=auth_headers(alice_id, "alice@test.com"),
    )
    assert res_alice_start.status_code == 200

    # Bob cannot vote on behalf of FRANCE
    res_bob_vote = client.post(
        f"/api/games/{gid}/timer/vote",
        json={"power": "FRANCE", "choice": "15"},
        headers=auth_headers(bob_id, "bob@test.com"),
    )
    assert res_bob_vote.status_code == 403

    # Unauthenticated user cannot vote on behalf of FRANCE
    res_unauth_vote = client.post(
        f"/api/games/{gid}/timer/vote",
        json={"power": "FRANCE", "choice": "15"},
    )
    assert res_unauth_vote.status_code == 401


def test_a_batch_cannot_order_another_powers_units():
    gid = secret_plan_match()
    res = client.post(
        f"/api/orders/batch?game_id={gid}",
        json={
            "power": "GERMANY",
            "orders": [
                {
                    "unit_id": "FRA_A_PAR",
                    "power": "GERMANY",
                    "unit_type": "A",
                    "origin": "PAR",
                    "order_type": "HOLD",
                    "is_explicit": True,
                }
            ],
        },
        headers=bob_headers(),
    )
    assert res.status_code == 403
    assert GAMES[gid].orders["FRA_A_PAR"].order_type == OrderType.MOVE


def test_a_build_slot_belongs_to_the_power_it_names():
    gid = secret_plan_match()
    res = client.post(
        f"/api/order?game_id={gid}",
        json={
            "order": {
                "unit_id": "BUILD_FRANCE_PAR",
                "power": "GERMANY",
                "unit_type": "A",
                "origin": "PAR",
                "order_type": "BUILD",
                "is_explicit": True,
            }
        },
        headers=bob_headers(),
    )
    assert res.status_code == 403
    assert "BUILD_FRANCE_PAR" not in GAMES[gid].orders


def test_nobody_orders_an_empty_seat():
    gid = secret_plan_match()
    order = {
        "order": {
            "unit_id": "RUS_A_MOS",
            "power": "RUSSIA",
            "unit_type": "A",
            "origin": "MOS",
            "order_type": "MOVE",
            "target": "UKR",
            "is_explicit": True,
        }
    }
    for headers in (bob_headers(), {}):
        assert (
            client.post(f"/api/order?game_id={gid}", json=order, headers=headers).status_code == 403
        )
    assert GAMES[gid].orders["RUS_A_MOS"].order_type == OrderType.HOLD


def test_admin_check_fails_closed_for_a_game_that_is_not_loaded():
    from fastapi import HTTPException
    from security.secrecy import verify_admin_access

    with pytest.raises(HTTPException) as denied:
        verify_admin_access("mp_never_loaded", None)
    assert denied.value.status_code == 404


@pytest.mark.parametrize("creator_id", [None, ""])
def test_delete_game_fails_closed_when_creator_id_missing(creator_id):
    gid = secret_plan_match()
    summary = GAME_SUMMARIES[gid]
    summary.creator_id = creator_id

    res_unauth = client.delete(f"/api/games/{gid}")
    assert res_unauth.status_code == 401
    assert gid in GAMES and gid in GAME_SUMMARIES

    res_bob = client.delete(f"/api/games/{gid}", headers=bob_headers())
    assert res_bob.status_code == 403
    assert gid in GAMES and gid in GAME_SUMMARIES


def test_delete_game_guest_creator_denied_when_guest_seats_disallowed(monkeypatch):
    monkeypatch.setattr("api.games.guest_seats_allowed", lambda: False)
    gid = secret_plan_match()
    GAME_SUMMARIES[gid].creator_id = "guest"

    res_unauth = client.delete(f"/api/games/{gid}")
    assert res_unauth.status_code == 401
    assert gid in GAMES and gid in GAME_SUMMARIES

    res_bob = client.delete(f"/api/games/{gid}", headers=bob_headers())
    assert res_bob.status_code == 403
    assert gid in GAMES and gid in GAME_SUMMARIES


def test_solo_sandbox_requires_auth_when_guest_seats_disallowed(monkeypatch):
    """Issue #857: unauthenticated callers cannot mint, export, or resume solo sandboxes on hosted servers."""
    public_gid = secret_plan_match()
    persisted: list[str] = []

    async def fake_persist(gid: str):
        persisted.append(gid)

    monkeypatch.setattr("security.secrecy.guest_seats_allowed", lambda: False)
    monkeypatch.setattr("api.solo_sandbox_helpers.persist_game", fake_persist)

    before_games = set(GAMES)
    before_summaries = set(GAME_SUMMARIES)

    # Create fresh draft without auth
    res_create = client.post("/api/games/solo-sandbox")
    assert res_create.status_code == 401
    assert set(GAMES) == before_games
    assert set(GAME_SUMMARIES) == before_summaries
    assert persisted == []

    # Export public match into draft without auth
    res_export = client.post(f"/api/games/solo-sandbox?source_game_id={public_gid}")
    assert res_export.status_code == 401
    assert set(GAMES) == before_games
    assert set(GAME_SUMMARIES) == before_summaries
    assert persisted == []

    # Resume draft without auth
    res_resume = client.post("/api/games/solo-sandbox?resume_game_id=solo_deadbeef")
    assert res_resume.status_code == 401
    assert set(GAMES) == before_games
    assert set(GAME_SUMMARIES) == before_summaries
    assert persisted == []


def test_solo_sandbox_allows_signed_in_user_when_guest_seats_disallowed(monkeypatch):
    """Signed-in callers can still create/export solo sandboxes on hosted servers; rivals cannot resume them."""
    public_gid = secret_plan_match()
    monkeypatch.setattr("security.secrecy.guest_seats_allowed", lambda: False)

    # Alice creates a draft sandbox
    r_alice = client.post("/api/games/solo-sandbox", headers=alice_headers())
    assert r_alice.status_code == 200
    alice_gid = r_alice.json()["state"]["game_id"]

    # Bob cannot resume Alice's draft; gets a fresh one of his own instead
    r_bob = client.post(
        f"/api/games/solo-sandbox?resume_game_id={alice_gid}",
        headers=bob_headers(),
    )
    assert r_bob.status_code == 200
    assert r_bob.json()["state"]["game_id"] != alice_gid

    # Alice can export a public match into her draft sandbox
    r_export = client.post(
        f"/api/games/solo-sandbox?source_game_id={public_gid}",
        headers=alice_headers(),
    )
    assert r_export.status_code == 200
    assert r_export.json()["state"]["game_id"].startswith("solo_")


def test_delete_saved_sandbox_requires_owner():
    """Bob and unauthenticated callers cannot delete Alice's saved sandbox."""
    save_res = client.post(
        "/api/games/new-sandbox",
        json={"name": "Alice Study", "display_name": "Alice"},
        headers=alice_headers(),
    )
    assert save_res.status_code == 200
    sbx_id = save_res.json()["game_id"]

    assert client.delete(f"/api/games/{sbx_id}").status_code == 401
    assert client.delete(f"/api/games/{sbx_id}", headers=bob_headers()).status_code == 403
    assert sbx_id in GAMES and sbx_id in GAME_SUMMARIES

    assert client.delete(f"/api/games/{sbx_id}", headers=alice_headers()).status_code == 200
    assert sbx_id not in GAMES


def test_delete_unloaded_saved_sandbox_requires_owner(monkeypatch):
    """Ownership is still enforced when a saved sandbox must be loaded from Supabase first."""
    from domain.game_state import MultiplayerGameSummary
    from scenarios.presets import build_scenario
    from storage import supabase
    from storage.supabase import LoadedGame

    sbx_id = "solo_unloaded_owner_check"
    state = build_scenario("standard_1901", "FRANCE", sbx_id)
    summary = MultiplayerGameSummary(
        game_id=sbx_id,
        name="Cold Sandbox",
        status="active",
        creator_id=ALICE_ID,
        created_by="",
        created_at="2026-12-23T00:00:00Z",
        is_sandbox=True,
    )

    async def fake_load(gid: str):
        if gid == sbx_id:
            return LoadedGame(state=state, summary=summary, history=None, passcode=None)
        return None

    async def fake_delete(gid: str) -> bool:
        return True

    monkeypatch.setattr(supabase, "is_persistence_enabled", lambda: True)
    monkeypatch.setattr("api.games.load_saved_game", fake_load)
    monkeypatch.setattr(supabase, "delete_game_from_db", fake_delete)

    assert client.delete(f"/api/games/{sbx_id}").status_code == 401
    assert client.delete(f"/api/games/{sbx_id}", headers=bob_headers()).status_code == 403
    assert client.delete(f"/api/games/{sbx_id}", headers=alice_headers()).status_code == 200


def test_delete_private_sandbox_requires_seat_owner():
    """Bob and unauthenticated callers cannot delete Alice's private hypothetical copy."""
    gid = secret_plan_match()
    enter = client.post(
        f"/api/sandbox/enter?game_id={gid}",
        json={"power": "FRANCE"},
        headers=alice_headers(),
    )
    assert enter.status_code == 200
    sbx_id = enter.json()["game_id"]

    assert client.delete(f"/api/games/{sbx_id}").status_code == 403
    assert client.delete(f"/api/games/{sbx_id}", headers=bob_headers()).status_code == 403
    assert sbx_id in GAMES

    assert client.delete(f"/api/games/{sbx_id}", headers=alice_headers()).status_code == 200
    assert sbx_id not in GAMES


def test_delete_multiplayer_game_allowed_only_in_pregame_lobby():
    """Hosts may delete an unstarted pregame lobby, never an active, paused, or finished match."""
    # Active match (started with Alice and Bob)
    active_gid = secret_plan_match()
    assert client.delete(f"/api/games/{active_gid}", headers=alice_headers()).status_code == 409
    assert active_gid in GAMES

    # Dropped back to waiting after starting
    GAME_SUMMARIES[active_gid].status = "waiting"
    assert client.delete(f"/api/games/{active_gid}", headers=alice_headers()).status_code == 409
    assert active_gid in GAMES

    # Completed match
    GAME_SUMMARIES[active_gid].status = "completed"
    assert client.delete(f"/api/games/{active_gid}", headers=alice_headers()).status_code == 409
    assert active_gid in GAMES

    # Unstarted pregame lobby: Bob cannot delete, Alice can
    lobby = client.post(
        "/api/games",
        json={"name": "Disposable Lobby", "power": "FRANCE"},
        headers=alice_headers(),
    )
    assert lobby.status_code == 200
    lobby_gid = lobby.json()["game_id"]
    GAME_SUMMARIES[lobby_gid].status = "pregame"
    assert client.delete(f"/api/games/{lobby_gid}", headers=bob_headers()).status_code == 403
    assert client.delete(f"/api/games/{lobby_gid}", headers=alice_headers()).status_code == 200
    assert lobby_gid not in GAMES
