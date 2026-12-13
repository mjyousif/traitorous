"""A random draw (#318): players sign up to a pool and Start deals the countries out at random.

A sign-up holds a seat the server picks, which is only a place in the pool until Start. Nobody
picks a country, the host cannot start before the pool is full, and only the server draws.
"""

import secrets

import pytest
from storage.store import GAME_SUMMARIES
from tests.integration.api.test_waiting_room import CAROL_ID, DAVE_ID, headers, start
from tests.integration.security.helpers import ALICE_ID, BOB_ID, client

pytestmark = [pytest.mark.waiting_room, pytest.mark.usefixtures("forget_games_made_by_test")]

# Three countries play, so three players fill the pool.
# In the map's order, which is the order the pool fills in.
IN_PLAY = ["FRANCE", "ENGLAND", "GERMANY"]
DRAW = {"assignment": "random", "inactive_powers": ["AUSTRIA", "ITALY", "RUSSIA", "TURKEY"]}


def new_draw(**body) -> str:
    """Alice hosts a three-country draw."""
    res = client.post(
        "/api/games",
        json={"name": "Lottery", "rules": DRAW, **body},
        headers=headers(ALICE_ID),
    )
    assert res.status_code == 200, res.text
    return res.json()["game_id"]


def sign_up(gid: str, user_id: str, power: str | None = None):
    body = {"power": power} if power else {}
    return client.post(f"/api/games/{gid}/join", json=body, headers=headers(user_id))


def seat_of(gid: str, user_id: str) -> str | None:
    return next(
        (p for p, part in GAME_SUMMARIES[gid].participants.items() if part.user_id == user_id),
        None,
    )


def full_pool() -> str:
    gid = new_draw()
    assert sign_up(gid, ALICE_ID).status_code == 200
    assert sign_up(gid, BOB_ID).status_code == 200
    assert sign_up(gid, CAROL_ID).status_code == 200
    return gid


def test_the_host_picks_no_country_and_start_waits_for_a_full_pool():
    gid = new_draw(creator_power="GERMANY")
    rules = GAME_SUMMARIES[gid].rules
    assert rules.assignment == "random"
    # A draw always needs a full pool, whatever the request said.
    assert rules.start_unlock == "full"
    # The host signs up like everyone else: the country they named gives them no seat.
    assert GAME_SUMMARIES[gid].participants == {}
    assert sign_up(gid, ALICE_ID).status_code == 200
    assert seat_of(gid, ALICE_ID) == IN_PLAY[0]


def test_signing_up_takes_a_place_the_server_picks():
    gid = new_draw()
    assert sign_up(gid, ALICE_ID).status_code == 200
    # A named country is ignored: the pool picks the place.
    assert sign_up(gid, BOB_ID, power="GERMANY").status_code == 200
    bob = seat_of(gid, BOB_ID)
    assert bob in IN_PLAY and bob != seat_of(gid, ALICE_ID)

    # Signing up again keeps the same place; nobody moves around the pool.
    assert sign_up(gid, BOB_ID, power=IN_PLAY[2]).status_code == 200
    assert seat_of(gid, BOB_ID) == bob
    assert len(GAME_SUMMARIES[gid].participants) == 2


def test_a_full_pool_takes_nobody_else():
    gid = full_pool()
    res = sign_up(gid, DAVE_ID)
    assert res.status_code == 409
    assert res.json()["detail"] == "The pool is full."


def test_start_is_refused_until_the_pool_is_full():
    gid = new_draw()
    assert sign_up(gid, ALICE_ID).status_code == 200
    assert sign_up(gid, BOB_ID).status_code == 200
    res = start(gid)
    assert res.status_code == 409
    assert res.json()["detail"] == "The draw needs a full pool (2 of 3 signed up)."
    assert GAME_SUMMARIES[gid].status == "pregame"


def test_only_the_host_can_start_the_draw():
    gid = full_pool()
    assert start(gid, BOB_ID).status_code == 403
    assert GAME_SUMMARIES[gid].status == "pregame"


def test_start_deals_every_country_in_play_out_at_random(monkeypatch):
    gid = full_pool()
    before = {p.user_id: p.joined_at for p in GAME_SUMMARIES[gid].participants.values()}
    calls = []

    def reverse(self, items):
        calls.append(list(items))
        items.reverse()

    monkeypatch.setattr(secrets.SystemRandom, "shuffle", reverse)
    res = start(gid)
    assert res.status_code == 200, res.text

    assert calls == [IN_PLAY]
    participants = GAME_SUMMARIES[gid].participants
    assert GAME_SUMMARIES[gid].status == "active"
    assert sorted(participants) == sorted(IN_PLAY)
    assert all(part.power == power for power, part in participants.items())
    # The pool's first place gets the shuffle's first country, and so on.
    assert participants["GERMANY"].user_id == ALICE_ID
    assert participants["FRANCE"].user_id == CAROL_ID
    # Each player keeps their sign-up time, which names their waiting-room messages.
    assert {p.user_id: p.joined_at for p in participants.values()} == before


def test_the_lobby_shows_a_pool_and_no_country_in_it():
    gid = new_draw()
    assert sign_up(gid, ALICE_ID).status_code == 200
    row = next(r for r in client.get("/api/games/browse").json()["games"] if r["game_id"] == gid)
    assert row["draw_pending"] is True
    assert len(row["open_powers"]) == 2

    by_country = client.get("/api/games/browse?countries=GERMANY").json()["games"]
    assert gid not in {r["game_id"] for r in by_country}


def test_a_seat_left_after_the_draw_is_claimed_by_country():
    gid = full_pool()
    assert start(gid).status_code == 200
    assert GAME_SUMMARIES[gid].participants
    carol = seat_of(gid, CAROL_ID)
    res = client.post(
        f"/api/games/{gid}/surrender",
        json={"power": carol, "user_id": CAROL_ID},
        headers=headers(CAROL_ID),
    )
    assert res.status_code == 200, res.text

    assert sign_up(gid, DAVE_ID).status_code == 422
    assert sign_up(gid, DAVE_ID, power=carol).status_code == 200
    assert seat_of(gid, DAVE_ID) == carol


def test_the_host_removes_a_pool_member_by_their_place():
    gid = full_pool()
    bob = seat_of(gid, BOB_ID)
    res = client.post(
        f"/api/games/{gid}/remove-player", json={"power": bob}, headers=headers(ALICE_ID)
    )
    assert res.status_code == 200, res.text
    assert seat_of(gid, BOB_ID) is None
    # The freed place goes to the next player to sign up.
    assert sign_up(gid, DAVE_ID).status_code == 200
    assert seat_of(gid, DAVE_ID) == bob


def test_a_pool_member_chats_and_is_named_by_their_sign_up_after_the_draw():
    gid = full_pool()
    bob_since = GAME_SUMMARIES[gid].participants[seat_of(gid, BOB_ID)].joined_at
    res = client.post(
        f"/api/press?game_id={gid}",
        json={"body": "Good luck all", "power": seat_of(gid, BOB_ID)},
        headers=headers(BOB_ID),
    )
    assert res.status_code == 200, res.text
    assert start(gid).status_code == 200

    feed = client.get(f"/api/press?game_id={gid}", headers=headers(CAROL_ID)).json()
    message = next(m for m in feed["messages"] if m["body"] == "Good luck all")
    assert message["waiting_room"] is True
    # Whoever holds the seat now, the sign-up time still points at Bob.
    holder = next(p for p in GAME_SUMMARIES[gid].participants.values() if p.joined_at == bob_since)
    assert holder.user_id == BOB_ID
    assert message["seat_since"] == bob_since
