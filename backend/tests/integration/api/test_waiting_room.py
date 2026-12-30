"""The waiting room (#292): a new match stays closed until its host presses Start.

Players claim and leave seats there; nothing that plays a turn works until the start. Only the
host starts the game or removes a player, a player removed twice stays out until the start, and
the host role passes on when the host leaves.
"""

import pytest
from domain.game_state import MultiplayerGameSummary
from storage.store import GAME_SUMMARIES, GAMES
from tests.integration.security.helpers import (
    ALICE_ID,
    BOB_ID,
    auth_headers,
    client,
)

pytestmark = [pytest.mark.waiting_room, pytest.mark.usefixtures("forget_games_made_by_test")]

CAROL_ID = "00000000-0000-0000-0000-0000000ca201"
DAVE_ID = "00000000-0000-0000-0000-00000000da7e"
PLAYERS = {
    ALICE_ID: "FRANCE",
    BOB_ID: "GERMANY",
    CAROL_ID: "ENGLAND",
    DAVE_ID: "ITALY",
}


def headers(user_id: str) -> dict:
    return auth_headers(user_id, f"{user_id[-4:]}@test.com")


def new_game(rules: dict | None = None) -> str:
    """Alice hosts as France."""
    res = client.post(
        "/api/games",
        json={"name": "Congress", "creator_power": "FRANCE", "rules": rules or {}},
        headers=headers(ALICE_ID),
    )
    assert res.status_code == 200, res.text
    return res.json()["game_id"]


def join(gid: str, user_id: str, power: str | None = None):
    return client.post(
        f"/api/games/{gid}/join",
        json={"power": power or PLAYERS[user_id]},
        headers=headers(user_id),
    )


def start(gid: str, user_id: str = ALICE_ID):
    return client.post(f"/api/games/{gid}/start", headers=headers(user_id))


def kick(gid: str, power: str, user_id: str = ALICE_ID):
    return client.post(f"/api/games/{gid}/kick", json={"power": power}, headers=headers(user_id))


def ban(gid: str, power: str, user_id: str = ALICE_ID):
    return client.post(f"/api/games/{gid}/ban", json={"power": power}, headers=headers(user_id))


def unban(gid: str, target_user_id: str, user_id: str = ALICE_ID):
    return client.post(
        f"/api/games/{gid}/unban",
        json={"target_user_id": target_user_id},
        headers=headers(user_id),
    )


def summary(gid: str) -> MultiplayerGameSummary:
    return GAME_SUMMARIES[gid]


def test_a_new_game_waits_for_its_host():
    gid = new_game()
    assert join(gid, BOB_ID).status_code == 200

    assert summary(gid).status == "pregame"
    listed = next(g for g in client.get("/api/games").json() if g["game_id"] == gid)
    assert listed["status"] == "pregame"


def test_nothing_that_plays_a_turn_works_before_the_start():
    gid = new_game()
    assert join(gid, BOB_ID).status_code == 200
    order = {
        "unit_id": "FRA_A_PAR",
        "power": "FRANCE",
        "unit_type": "A",
        "origin": "PAR",
        "order_type": "MOVE",
        "target": "BUR",
        "is_explicit": True,
    }
    alice = headers(ALICE_ID)
    refused = [
        client.post(f"/api/order?game_id={gid}", json={"order": order}, headers=alice),
        client.post(
            f"/api/orders/batch?game_id={gid}",
            json={"power": "FRANCE", "orders": [order]},
            headers=alice,
        ),
        client.post(f"/api/finalize?game_id={gid}", json={"power": "FRANCE"}, headers=alice),
        client.post(f"/api/adjudicate?game_id={gid}", headers=alice),
        client.post(f"/api/games/{gid}/timer/start", headers=alice),
        client.post(f"/api/sandbox/enter?game_id={gid}", json={"power": "FRANCE"}, headers=alice),
        client.post(
            f"/api/games/{gid}/surrender",
            json={"power": "FRANCE", "user_id": ALICE_ID},
            headers=alice,
        ),
    ]

    assert [r.status_code for r in refused] == [409] * len(refused), [r.text for r in refused]
    assert GAMES[gid].orders["FRA_A_PAR"].order_type == "HOLD"


def test_only_the_host_starts_and_only_with_two_players():
    gid = new_game()
    assert start(gid).status_code == 409  # Alice alone
    assert join(gid, BOB_ID).status_code == 200

    assert start(gid, BOB_ID).status_code == 403
    assert summary(gid).status == "pregame"

    res = start(gid)
    assert res.status_code == 200, res.text
    assert res.json()["summary"]["status"] == "active"
    assert summary(gid).status == "active"
    assert start(gid).status_code == 409  # Already started

    moved = client.post(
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
        headers=headers(ALICE_ID),
    )
    assert moved.status_code == 200, moved.text


def test_a_full_table_rule_waits_for_every_country():
    gid = new_game({"start_unlock": "full"})
    assert join(gid, BOB_ID).status_code == 200

    res = start(gid)
    assert res.status_code == 409
    assert "every country" in res.json()["detail"]

    for power in ("ENGLAND", "ITALY", "AUSTRIA", "RUSSIA", "TURKEY"):
        summary(gid).participants[power] = (
            summary(gid)
            .participants["GERMANY"]
            .model_copy(update={"power": power, "user_id": f"seat_{power.lower()}"})
        )
    assert start(gid).status_code == 200


def test_a_full_table_counts_only_the_countries_in_play():
    gid = new_game({"start_unlock": "full", "inactive_powers": ["ITALY", "TURKEY", "RUSSIA"]})
    assert join(gid, BOB_ID).status_code == 200
    assert join(gid, CAROL_ID).status_code == 200

    res = start(gid)
    assert res.status_code == 409
    assert "(3 of 4)" in res.json()["detail"]

    assert join(gid, DAVE_ID, "AUSTRIA").status_code == 200
    assert start(gid).status_code == 200


def test_only_the_host_removes_a_player():
    gid = new_game()
    assert join(gid, BOB_ID).status_code == 200
    assert join(gid, CAROL_ID).status_code == 200

    assert kick(gid, "ENGLAND", BOB_ID).status_code == 403
    assert kick(gid, "FRANCE").status_code == 400  # The host's own seat
    assert kick(gid, "RUSSIA").status_code == 404  # Nobody there

    assert kick(gid, "ENGLAND").status_code == 200
    assert "ENGLAND" not in summary(gid).participants


def test_a_banned_player_stays_out_until_unbanned():
    gid = new_game()
    assert join(gid, BOB_ID).status_code == 200
    assert join(gid, CAROL_ID).status_code == 200

    assert kick(gid, "ENGLAND").status_code == 200
    assert join(gid, CAROL_ID).status_code == 200  # Kicked player can rejoin
    assert ban(gid, "ENGLAND").status_code == 200

    res = join(gid, CAROL_ID)
    assert res.status_code == 403
    assert join(gid, CAROL_ID, "RUSSIA").status_code == 403  # Not by another seat either

    assert unban(gid, CAROL_ID).status_code == 200
    assert join(gid, CAROL_ID).status_code == 200


def test_no_one_learns_whom_the_host_banned():
    gid = new_game()
    assert join(gid, BOB_ID).status_code == 200
    assert join(gid, CAROL_ID).status_code == 200
    assert ban(gid, "ENGLAND").status_code == 200
    assert len(summary(gid).bans) == 1
    assert summary(gid).bans[0].user_id == CAROL_ID

    for viewer in (ALICE_ID, BOB_ID, CAROL_ID):
        seen = client.get(f"/api/game?game_id={gid}", headers=headers(viewer)).json()
        assert seen["summary"]["bans"] == []
        assert seen["summary"]["viewer_banned"] is (viewer == CAROL_ID)
        assert CAROL_ID not in str(seen)
    listed = next(g for g in client.get("/api/games").json() if g["game_id"] == gid)
    assert CAROL_ID not in str(listed)


def test_every_viewer_sees_the_hosts_seat():
    gid = new_game()
    assert join(gid, BOB_ID).status_code == 200

    seen = client.get(f"/api/game?game_id={gid}", headers=headers(BOB_ID)).json()["summary"]
    assert seen["host_power"] == "FRANCE"
    assert seen["creator_id"] == ""  # Alice's account id is still hers alone


def test_the_host_role_passes_to_the_longest_seated_player():
    gid = new_game()
    assert join(gid, BOB_ID).status_code == 200
    assert join(gid, CAROL_ID).status_code == 200

    left = client.post(
        f"/api/games/{gid}/release-seat",
        json={"user_id": ALICE_ID, "power": "FRANCE"},
        headers=headers(ALICE_ID),
    )
    assert left.status_code == 200, left.text

    assert summary(gid).creator_id == BOB_ID
    assert left.json()["summary"]["host_power"] == "GERMANY"
    # No civil disorder before the game.
    assert not any("vacated" in line for line in GAMES[gid].turn_history)
    assert start(gid, ALICE_ID).status_code == 403
    assert start(gid, BOB_ID).status_code == 200


def test_a_started_game_keeps_its_host_when_they_leave():
    gid = new_game()
    assert join(gid, BOB_ID).status_code == 200
    assert join(gid, CAROL_ID).status_code == 200
    assert start(gid).status_code == 200

    client.post(
        f"/api/games/{gid}/surrender",
        json={"user_id": ALICE_ID, "power": "FRANCE"},
        headers=headers(ALICE_ID),
    )

    assert summary(gid).creator_id == ALICE_ID


def test_start_game_rechecks_minimum_players_after_delete_press(monkeypatch):
    import api.waiting_room as waiting_room_api

    gid = new_game({"press": "none"})
    assert join(gid, BOB_ID).status_code == 200

    async def release_during_delete(game_id: str, _all_powers=()) -> bool:
        assert game_id == gid
        summary(gid).participants.pop("GERMANY")
        return True

    monkeypatch.setattr(waiting_room_api, "delete_chat_press", release_during_delete)

    res = start(gid)
    assert res.status_code == 409, res.text
    assert res.json()["detail"] == "A game needs at least two players to start."
    assert summary(gid).status == "pregame"


def test_start_game_rechecks_full_table_after_delete_press(monkeypatch):
    import api.waiting_room as waiting_room_api

    gid = new_game(
        {
            "press": "none",
            "start_unlock": "full",
            "inactive_powers": ["ITALY", "TURKEY", "RUSSIA"],
        }
    )
    assert join(gid, BOB_ID).status_code == 200
    assert join(gid, CAROL_ID).status_code == 200
    assert join(gid, DAVE_ID, "AUSTRIA").status_code == 200

    async def release_during_delete(game_id: str, _all_powers=()) -> bool:
        assert game_id == gid
        summary(gid).participants.pop("AUSTRIA")
        return True

    monkeypatch.setattr(waiting_room_api, "delete_chat_press", release_during_delete)

    res = start(gid)
    assert res.status_code == 409, res.text
    assert "(3 of 4)" in res.json()["detail"]
    assert summary(gid).status == "pregame"


def test_kick_guest_in_waiting_room_emits_press_event_without_error():
    gid = new_game()
    guest_id = "guest_waiting_room_1"
    join_res = join(gid, guest_id, "GERMANY")
    assert join_res.status_code == 200, join_res.text

    kick_res = client.post(
        f"/api/games/{gid}/kick",
        json={"power": "GERMANY", "user_id": ALICE_ID},
        headers=headers(ALICE_ID),
    )
    assert kick_res.status_code == 200, kick_res.text
    assert "GERMANY" not in summary(gid).participants
    assert summary(gid).status == "pregame"

    feed = client.get("/api/press", params={"game_id": gid}, headers=headers(ALICE_ID))
    assert feed.status_code == 200, feed.text
    kick_events = [m for m in feed.json()["messages"] if m.get("event_kind") == "player_kicked"]
    assert len(kick_events) == 1
    assert kick_events[0]["event_data"]["power"] == "GERMANY"
    assert kick_events[0]["event_data"]["username"]
