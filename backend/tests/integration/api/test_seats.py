"""Seats: joining, re-entering, leaving and surrendering."""

import pytest
from fastapi.testclient import TestClient
from main import app
from scenarios.presets import seed_initial_multiplayer_lobbies
from storage.store import GAMES
from tests.integration.api.helpers import (
    _new_game,
    make_auth_headers,
)

client = TestClient(app)


def test_joining_does_not_change_the_power_other_players_see():
    game_id = _new_game("ENGLAND")

    joined = client.post(
        f"/api/games/{game_id}/join",
        json={"power": "RUSSIA", "user_id": "friend", "email": "friend@test.com"},
    )

    assert joined.status_code == 200
    assert joined.json()["state"]["active_power"] == "RUSSIA"
    assert GAMES[game_id].active_power == "ENGLAND"
    assert client.get(f"/api/game?game_id={game_id}").json()["state"]["active_power"] == "ENGLAND"


def test_reentering_a_saved_sandbox_still_switches_its_power():
    game_id = _new_game("ENGLAND")
    saved = client.post(
        f"/api/games/save-sandbox?game_id={game_id}",
        json={"name": "Study", "user_id": "host", "email": "host@test.com"},
    ).json()["game_id"]

    client.post(
        f"/api/games/{saved}/join",
        json={"power": "TURKEY", "user_id": "host", "email": "host@test.com"},
    )

    assert GAMES[saved].active_power == "TURKEY"


@pytest.fixture(autouse=True)
def reset_server():
    seed_initial_multiplayer_lobbies()


def test_leave_waiting_lobby_vacates_power():
    client = TestClient(app)

    # Mediterranean Crisis 1901 is waiting with ITALY claimed
    gid = "mp_med_crisis"
    res = client.post(
        f"/api/games/{gid}/join",
        json={
            "power": "FRANCE",
            "user_id": "user_napoleon",
            "email": "napoleon@fr.gov",
            "display_name": "Napoleon",
        },
    )
    assert res.status_code == 200
    assert "FRANCE" in res.json()["summary"]["participants"]

    # Napoleon leaves the match
    leave_res = client.post(
        f"/api/games/{gid}/leave",
        json={"user_id": "user_napoleon", "email": "napoleon@fr.gov", "power": "FRANCE"},
    )
    assert leave_res.status_code == 200
    assert "FRANCE" not in leave_res.json()["summary"]["participants"]

    # Another player can now claim FRANCE without conflict
    join2_res = client.post(
        f"/api/games/{gid}/join",
        json={
            "power": "FRANCE",
            "user_id": "user_talleyrand",
            "email": "talleyrand@fr.gov",
            "display_name": "Talleyrand",
        },
    )
    assert join2_res.status_code == 200
    assert join2_res.json()["summary"]["participants"]["FRANCE"]["user_id"] == "user_talleyrand"


def test_leave_active_match_resets_orders_to_civil_disorder():
    client = TestClient(app)
    gid = "mp_concert_104"  # Active match: GERMANY and RUSSIA

    # First user (Tsar Nicholas / bot_romanov) sets a MOVE order for RUSSIA
    order_res = client.post(
        f"/api/order?game_id={gid}",
        json={
            "order": {
                "unit_id": "RUS_A_WAR",
                "power": "RUSSIA",
                "unit_type": "A",
                "origin": "WAR",
                "order_type": "MOVE",
                "target": "GAL",
                "is_explicit": True,
            }
        },
    )
    assert order_res.status_code == 200
    assert order_res.json()["orders"]["RUS_A_WAR"]["target"] == "GAL"

    # Finalize Russia orders
    fin_res = client.post(
        f"/api/finalize?game_id={gid}",
        json={"power": "RUSSIA", "force": True},
    )
    assert fin_res.status_code == 200
    assert "RUSSIA" in fin_res.json()["state"]["finalized_powers"]

    # Russian envoy leaves the campaign
    leave_res = client.post(
        f"/api/games/{gid}/leave",
        json={"user_id": "bot_romanov", "email": "tsar@diplomacy.eu", "power": "RUSSIA"},
    )
    assert leave_res.status_code == 200
    updated_state = leave_res.json()["state"]
    updated_summary = leave_res.json()["summary"]

    # Seat vacated
    assert "RUSSIA" not in updated_summary["participants"]
    # Orders unfinalized
    assert "RUSSIA" not in updated_state["finalized_powers"]
    # Units reset to civil disorder (HOLD)
    assert updated_state["orders"]["RUS_A_WAR"]["order_type"] == "HOLD"
    assert updated_state["orders"]["RUS_A_WAR"]["target"] is None


def test_surrender_power_with_and_without_leaving():
    client = TestClient(app)
    gid = "mp_concert_104"

    # Bismarck surrenders without leaving (spectating)
    surr1 = client.post(
        f"/api/games/{gid}/surrender",
        json={"power": "GERMANY", "user_id": "bot_bismarck", "leave": False},
    )
    assert surr1.status_code == 200
    data1 = surr1.json()
    assert "GERMANY" in data1["state"]["surrendered_powers"]
    assert "GERMANY" in data1["summary"]["participants"]
    assert data1["summary"]["participants"]["GERMANY"]["surrendered"] is True

    # Bismarck now surrenders and leaves
    surr2 = client.post(
        f"/api/games/{gid}/surrender",
        json={"power": "GERMANY", "user_id": "bot_bismarck", "leave": True},
    )
    assert surr2.status_code == 200
    data2 = surr2.json()
    assert "GERMANY" not in data2["summary"]["participants"]


def test_non_participant_cannot_surrender():
    client = TestClient(app)
    gid = "mp_concert_104"

    res = client.post(
        f"/api/games/{gid}/surrender",
        json={"power": "GERMANY", "user_id": "random_intruder", "leave": True},
    )
    assert res.status_code == 403


def test_claim_surrendered_power_clears_surrender_status():
    client = TestClient(app)
    gid = "mp_concert_104"

    # Surrender and vacate Germany
    client.post(
        f"/api/games/{gid}/surrender",
        json={"power": "GERMANY", "user_id": "bot_bismarck", "leave": True},
    )

    # New player claims Germany
    claim_res = client.post(
        f"/api/games/{gid}/join",
        json={
            "power": "GERMANY",
            "user_id": "user_kaiser",
            "email": "kaiser@berlin.de",
            "display_name": "Wilhelm",
        },
    )
    assert claim_res.status_code == 200
    data = claim_res.json()
    assert "GERMANY" not in data["state"]["surrendered_powers"]
    assert data["summary"]["participants"]["GERMANY"]["display_name"] == "Wilhelm"


def test_reentering_your_own_surrendered_seat_keeps_the_surrender():
    """Opening the game again (a game link, Resume) re-enters the seat through join. A player who
    surrendered and stayed to watch must not take their power back out of Civil Disorder."""
    client = TestClient(app)
    gid = "mp_concert_104"
    surrendered = client.post(
        f"/api/games/{gid}/surrender",
        json={"power": "GERMANY", "user_id": "bot_bismarck", "leave": False},
    ).json()["summary"]["participants"]["GERMANY"]

    again = client.post(
        f"/api/games/{gid}/join",
        json={"power": "GERMANY", "user_id": "bot_bismarck", "display_name": "Bismarck"},
    )
    assert again.status_code == 200
    data = again.json()
    assert "GERMANY" in data["state"]["surrendered_powers"]
    seat = data["summary"]["participants"]["GERMANY"]
    assert seat["surrendered"] is True
    assert seat["surrendered_at"] == surrendered["surrendered_at"]
    assert seat["joined_at"] == surrendered["joined_at"]
    assert "GERMANY" in GAMES[gid].surrendered_powers

    unit = next(u for u in GAMES[gid].units if u.power == "GERMANY")
    refused = client.post(
        f"/api/order?game_id={gid}",
        json={
            "order": {
                "unit_id": unit.id,
                "power": "GERMANY",
                "unit_type": unit.unit_type.value,
                "origin": unit.province,
                "order_type": "HOLD",
                "is_explicit": True,
            },
        },
    )
    assert refused.status_code == 403


def test_leave_saved_sandbox_deletes_it():
    client = TestClient(app)

    # Save a sandbox first
    student = make_auth_headers("user_student", "student@uni.eu")
    save_res = client.post(
        "/api/games/new-sandbox",
        json={"name": "Disposable Study", "display_name": "Student"},
        headers=student,
    )
    assert save_res.status_code == 200
    saved_gid = save_res.json()["game_id"]

    # Leave/delete it
    del_res = client.post(
        f"/api/games/{saved_gid}/leave",
        json={"user_id": "user_student", "email": "student@uni.eu"},
        headers=student,
    )
    assert del_res.status_code == 200

    # Ensure it no longer exists
    get_res = client.get(f"/api/game?game_id={saved_gid}", headers=student)
    assert get_res.status_code == 404


def test_surrendered_power_cannot_submit_orders():
    """A surrendered power is in Civil Disorder: its orders are refused until a player reclaims the seat."""
    client = TestClient(app)
    gid = "mp_concert_104"
    client.post(
        f"/api/games/{gid}/surrender",
        json={"power": "GERMANY", "user_id": "bot_bismarck", "leave": False},
    )
    unit = next(u for u in GAMES[gid].units if u.power == "GERMANY")
    order = {
        "unit_id": unit.id,
        "power": "GERMANY",
        "unit_type": unit.unit_type.value,
        "origin": unit.province,
        "order_type": "HOLD",
        "is_explicit": True,
    }
    single = client.post("/api/order", params={"game_id": gid}, json={"order": order})
    assert single.status_code == 403
    batch = client.post(
        "/api/orders/batch",
        params={"game_id": gid},
        json={"power": "GERMANY", "orders": [order]},
    )
    assert batch.status_code == 403
    for path in ("/api/orders/clear-all", "/api/unfinalize"):
        res = client.post(path, params={"game_id": gid}, json={"power": "GERMANY"})
        assert res.status_code == 403, path
    fin = client.post(
        "/api/finalize", params={"game_id": gid}, json={"power": "GERMANY", "force": True}
    )
    assert fin.status_code == 403


def test_leave_game_bumps_state_revision_once():
    """Leaving a multiplayer match must bump `state_revision` exactly once, not twice."""
    client = TestClient(app)
    create_res = client.post(
        "/api/games",
        json={"name": "Rev Check", "creator_power": "FRANCE", "user_id": "host_rev"},
    )
    assert create_res.status_code == 200
    gid = create_res.json()["game_id"]

    join_res = client.post(
        f"/api/games/{gid}/join",
        json={"power": "GERMANY", "user_id": "guest_ger"},
    )
    assert join_res.status_code == 200
    before_rev = GAMES[gid].state_revision

    leave_res = client.post(
        f"/api/games/{gid}/leave",
        json={"power": "GERMANY", "user_id": "guest_ger"},
    )
    assert leave_res.status_code == 200
    assert GAMES[gid].state_revision == before_rev + 1
    assert leave_res.json()["state"]["state_revision"] == before_rev + 1
