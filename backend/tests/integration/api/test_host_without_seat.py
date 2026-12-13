"""A host picks no country on the new game page: they wait in the waiting room with no seat.

The host claims a country there like everyone else. Until then the game stays theirs: they see
their own private game without its passcode, a player leaving the room empty does not delete it,
and the host role passes on only when the host leaves a seat of their own.
"""

import pytest
from storage.store import GAME_SUMMARIES, GAMES
from tests.integration.api.test_waiting_room import CAROL_ID, headers, join, start
from tests.integration.security.helpers import ALICE_ID, BOB_ID, client

pytestmark = [pytest.mark.waiting_room, pytest.mark.usefixtures("forget_games_made_by_test")]


def host_without_seat(**body) -> str:
    """Alice hosts and names no country."""
    res = client.post("/api/games", json={"name": "Congress", **body}, headers=headers(ALICE_ID))
    assert res.status_code == 200, res.text
    return res.json()["game_id"]


def leave(gid: str, user_id: str):
    return client.post(
        f"/api/games/{gid}/release-seat", json={"user_id": user_id}, headers=headers(user_id)
    )


def test_the_host_starts_with_no_seat_and_claims_one_in_the_waiting_room():
    gid = host_without_seat()
    summary = GAME_SUMMARIES[gid]
    assert summary.participants == {}
    assert summary.creator_id == ALICE_ID
    # It is still the host's game, in their own list.
    mine = client.get("/api/games/mine", headers=headers(ALICE_ID)).json()
    assert gid in {g["game_id"] for g in mine}

    assert join(gid, ALICE_ID, "TURKEY").status_code == 200
    assert GAME_SUMMARIES[gid].participants["TURKEY"].user_id == ALICE_ID


def test_any_country_may_sit_out_while_the_host_has_none():
    gid = host_without_seat(rules={"inactive_powers": ["FRANCE"]})
    assert GAME_SUMMARIES[gid].rules.inactive_powers == ["FRANCE"]


def test_the_host_sees_their_own_private_game_without_its_passcode():
    gid = host_without_seat(is_private=True, passcode="sekret")
    res = client.get(f"/api/games/{gid}", headers=headers(ALICE_ID))
    assert res.status_code == 200, res.text
    assert res.json()["name"] == "Congress"
    # Claiming a seat needs no passcode either.
    assert join(gid, ALICE_ID, "TURKEY").status_code == 200

    # Anyone else still needs it.
    assert client.get(f"/api/games/{gid}", headers=headers(BOB_ID)).json()["name"] == (
        "Private campaign"
    )
    assert join(gid, BOB_ID).status_code == 403


def test_a_player_leaving_the_room_empty_leaves_the_game_to_its_host():
    gid = host_without_seat()
    assert join(gid, BOB_ID).status_code == 200
    assert leave(gid, BOB_ID).status_code == 200

    assert gid in GAMES
    assert GAME_SUMMARIES[gid].creator_id == ALICE_ID


def test_the_host_role_stays_with_a_host_who_has_no_seat():
    gid = host_without_seat()
    assert join(gid, BOB_ID).status_code == 200
    assert join(gid, CAROL_ID).status_code == 200
    assert leave(gid, CAROL_ID).status_code == 200
    assert GAME_SUMMARIES[gid].creator_id == ALICE_ID


def test_a_host_leaving_their_seat_passes_the_role_on_or_closes_an_empty_room():
    gid = host_without_seat()
    assert join(gid, ALICE_ID, "TURKEY").status_code == 200
    assert join(gid, BOB_ID).status_code == 200
    assert leave(gid, ALICE_ID).status_code == 200
    assert GAME_SUMMARIES[gid].creator_id == BOB_ID

    lonely = host_without_seat()
    assert join(lonely, ALICE_ID, "TURKEY").status_code == 200
    assert leave(lonely, ALICE_ID).status_code == 200
    assert lonely not in GAMES


def test_a_host_with_no_seat_can_still_start_a_game_of_two_players():
    gid = host_without_seat()
    assert join(gid, BOB_ID).status_code == 200
    assert join(gid, CAROL_ID).status_code == 200
    assert start(gid).status_code == 200, start(gid).text
    assert GAME_SUMMARIES[gid].status == "active"
