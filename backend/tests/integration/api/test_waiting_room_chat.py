"""The waiting room's chat (#292): before the start, the public press box is for seated players.

Seated players read it and post signed public messages; nothing private, anonymous or suggested.
Nobody without a seat reads it until the start, when it becomes the game's public press, except
in a match with no press, where it is deleted.
"""

import pytest
from storage.press import GAME_PRESS
from storage.store import GAME_SUMMARIES
from tests.integration.security.helpers import ALICE_ID, BOB_ID, client, make_jwt
from tests.ws_testing import receive_json

from .test_waiting_room import CAROL_ID, headers, join, kick, new_game, start

pytestmark = [pytest.mark.waiting_room, pytest.mark.usefixtures("forget_games_made_by_test")]


def post(gid: str, user_id: str, power: str, body: str, **extra):
    return client.post(
        f"/api/press?game_id={gid}",
        json={"power": power, "body": body, **extra},
        headers=headers(user_id),
    )


def read(gid: str, user_id: str | None = None):
    return client.get(f"/api/press?game_id={gid}", headers=headers(user_id) if user_id else {})


def bodies(res) -> list[str]:
    assert res.status_code == 200, res.text
    return [m["body"] for m in res.json()["messages"] if not m.get("event_kind")]


def test_seated_players_chat_before_the_start():
    gid = new_game()
    assert join(gid, BOB_ID).status_code == 200

    sent = post(gid, ALICE_ID, "FRANCE", "Welcome, all")
    assert sent.status_code == 200, sent.text
    view = sent.json()
    assert view["waiting_room"] is True
    assert view["sender"] == "FRANCE"
    assert view["seat_since"] == GAME_SUMMARIES[gid].participants["FRANCE"].joined_at
    assert post(gid, BOB_ID, "GERMANY", "Glad to be here").status_code == 200

    assert bodies(read(gid, BOB_ID)) == ["Welcome, all", "Glad to be here"]


def test_the_waiting_room_chat_is_public_signed_and_plain():
    gid = new_game()
    assert join(gid, BOB_ID).status_code == 200

    private = post(gid, ALICE_ID, "FRANCE", "Just us", recipients=["GERMANY"])
    anonymous = post(gid, ALICE_ID, "FRANCE", "Guess who", anonymous=True)
    suggestion = post(
        gid,
        ALICE_ID,
        "FRANCE",
        "Try this",
        orders=[
            {
                "unit_id": "FRA_A_PAR",
                "power": "FRANCE",
                "unit_type": "A",
                "origin": "PAR",
                "order_type": "MOVE",
                "target": "BUR",
            }
        ],
    )

    assert [private.status_code, anonymous.status_code, suggestion.status_code] == [403, 403, 409]
    assert [m for m in GAME_PRESS.get(gid, []) if not m.event_kind] == []


def test_nobody_without_a_seat_reads_or_writes_it():
    gid = new_game()
    assert join(gid, BOB_ID).status_code == 200
    assert post(gid, ALICE_ID, "FRANCE", "Seats only").status_code == 200

    assert read(gid).status_code == 403
    assert read(gid, CAROL_ID).status_code == 403
    assert post(gid, CAROL_ID, "ENGLAND", "Let me in").status_code == 403

    # A kicked player loses the chat with the seat.
    assert kick(gid, "GERMANY").status_code == 200
    assert read(gid, BOB_ID).status_code == 403


def test_the_socket_sends_it_to_seated_players_only():
    gid = new_game()
    assert join(gid, BOB_ID).status_code == 200

    bob_ctx = client.websocket_connect(f"/ws/games/{gid}?handshake=1&power=GERMANY")
    bob = bob_ctx.__enter__()
    bob.send_json({"type": "auth", "token": make_jwt(BOB_ID, f"{BOB_ID[-4:]}@test.com")})
    assert receive_json(bob)["type"] == "game_update"
    watcher_ctx = client.websocket_connect(f"/ws/games/{gid}")
    watcher = watcher_ctx.__enter__()
    assert receive_json(watcher)["type"] == "game_update"
    try:
        assert post(gid, ALICE_ID, "FRANCE", "Bob, are you there?").status_code == 200
        pushed = receive_json(bob)
        assert pushed["type"] == "press"
        assert pushed["messages"][0]["body"] == "Bob, are you there?"
        # The watcher is sent nothing: the next thing it hears is the reply to its ping.
        watcher.send_json({"type": "ping"})
        assert receive_json(watcher)["type"] == "pong"
    finally:
        for ctx in (bob_ctx, watcher_ctx):
            ctx.__exit__(None, None, None)


def test_the_chat_becomes_public_press_at_the_start():
    gid = new_game()
    assert join(gid, BOB_ID).status_code == 200
    assert post(gid, ALICE_ID, "FRANCE", "Good luck").status_code == 200
    assert start(gid).status_code == 200

    # Everyone reads it now, the watcher included, still marked as sent before the start.
    assert bodies(read(gid)) == ["Good luck"]
    good_luck = next(m for m in read(gid).json()["messages"] if m["body"] == "Good luck")
    assert good_luck["waiting_room"] is True
    assert bodies(read(gid, BOB_ID)) == ["Good luck"]
    # And the game's own press works as its rules say.
    assert post(gid, BOB_ID, "GERMANY", "Psst", recipients=["FRANCE"]).status_code == 200
    assert post(gid, BOB_ID, "GERMANY", "Who said that?", anonymous=True).status_code == 200


def test_a_match_with_no_press_drops_the_chat_at_the_start():
    gid = new_game({"press": "none"})
    assert join(gid, BOB_ID).status_code == 200
    # Players may talk while they gather, whatever the rule.
    assert post(gid, ALICE_ID, "FRANCE", "See you on the board").status_code == 200
    assert start(gid).status_code == 200

    assert bodies(read(gid, BOB_ID)) == []
    assert post(gid, BOB_ID, "GERMANY", "Hello?").status_code == 403


def test_a_public_only_match_keeps_the_chat():
    gid = new_game({"press": "public"})
    assert join(gid, BOB_ID).status_code == 200
    assert post(gid, BOB_ID, "GERMANY", "Ready when you are").status_code == 200
    assert start(gid).status_code == 200

    assert bodies(read(gid, ALICE_ID)) == ["Ready when you are"]
