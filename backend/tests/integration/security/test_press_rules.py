"""The host's press rule, held on the server: a seated player cannot send what the match's rule
forbids, whatever their client offers. Alice hosts as France and Bob is Germany."""

import pytest
from api.press import _recent_posts
from storage.store import GAME_PRESS, GAMES
from tests.integration.security.helpers import (
    BOB_ID,
    alice_headers,
    bob_headers,
    client,
)

pytestmark = pytest.mark.usefixtures("forget_games_made_by_test")


@pytest.fixture(autouse=True)
def no_rate_limit_carryover():
    _recent_posts.clear()


def match_with_press(rule: str) -> str:
    created = client.post(
        "/api/games",
        json={"name": "Rules", "creator_power": "FRANCE", "rules": {"press": rule}},
        headers=alice_headers(),
    )
    assert created.status_code == 200, created.text
    gid = created.json()["game_id"]
    joined = client.post(
        f"/api/games/{gid}/join",
        json={"power": "GERMANY", "user_id": BOB_ID},
        headers=bob_headers(),
    )
    assert joined.status_code == 200, joined.text
    return gid


def send(gid, headers, power, recipients=(), anonymous=False, orders=()):
    return client.post(
        f"/api/press?game_id={gid}",
        json={
            "power": power,
            "body": "hello",
            "recipients": list(recipients),
            "anonymous": anonymous,
            "orders": list(orders),
        },
        headers=headers,
    )


HOLD_PARIS = {
    "unit_id": "FRA_A_PAR",
    "power": "FRANCE",
    "unit_type": "A",
    "origin": "PAR",
    "order_type": "HOLD",
    "is_explicit": True,
}


def test_full_press_allows_public_and_private():
    gid = match_with_press("full")
    assert send(gid, alice_headers(), "FRANCE").status_code == 200
    assert send(gid, alice_headers(), "FRANCE", ["GERMANY"]).status_code == 200


def test_public_only_refuses_every_private_message():
    gid = match_with_press("public")

    assert send(gid, alice_headers(), "FRANCE").status_code == 200
    assert send(gid, bob_headers(), "GERMANY", anonymous=True).status_code == 200
    for anonymous in (False, True):
        res = send(gid, bob_headers(), "GERMANY", ["FRANCE"], anonymous=anonymous)
        assert res.status_code == 403
        assert "public press only" in res.json()["detail"]
    assert [m.recipients for m in GAME_PRESS[gid] if not m.event_kind] == [[], []]


def test_no_press_refuses_everything_while_the_game_is_on():
    gid = match_with_press("none")

    for recipients in ((), ("GERMANY",)):
        assert send(gid, alice_headers(), "FRANCE", recipients).status_code == 403
    # Orders suggested with no text are press too.
    assert send(gid, alice_headers(), "FRANCE", orders=[HOLD_PARIS]).status_code == 403
    assert not [m for m in GAME_PRESS.get(gid, []) if not m.event_kind]


def test_no_press_opens_the_public_box_once_the_game_is_over():
    gid = match_with_press("none")
    GAMES[gid].winner = "FRANCE"

    assert send(gid, bob_headers(), "GERMANY").status_code == 200
    assert send(gid, bob_headers(), "GERMANY", ["FRANCE"]).status_code == 403


def test_a_board_reset_does_not_lift_the_rule():
    """The rules are fixed at creation: no route takes them, and a reset of the board keeps them."""
    gid = match_with_press("none")
    client.post(
        f"/api/scenario?game_id={gid}",
        json={"scenario_id": "standard_1901"},
        headers=alice_headers(),
    )
    # The host picked the rule and is held to it like everyone else.
    assert send(gid, alice_headers(), "FRANCE").status_code == 403


@pytest.mark.parametrize(
    ("season", "phase"),
    [("Spring", "Retreats"), ("Fall", "Retreats"), ("Winter", "Adjustments")],
)
def test_quiet_phases_refuse_all_press_outside_the_order_turns(season, phase):
    gid = match_with_press("quiet")
    assert send(gid, alice_headers(), "FRANCE").status_code == 200
    assert send(gid, bob_headers(), "GERMANY", ["FRANCE"]).status_code == 200

    game = GAMES[gid]
    game.season, game.phase = season, phase
    for recipients, anonymous in (((), False), ((), True), (("GERMANY",), False)):
        res = send(gid, alice_headers(), "FRANCE", recipients, anonymous=anonymous)
        assert res.status_code == 403
        assert "retreats and builds" in res.json()["detail"]
    # Orders suggested with no text are press too, and the host is held to the rule as well.
    assert send(gid, bob_headers(), "GERMANY", orders=[HOLD_PARIS]).status_code == 403
    assert len(GAME_PRESS[gid]) == 2

    game.season, game.phase = "Spring", "Movement"
    assert send(gid, alice_headers(), "FRANCE", ["GERMANY"]).status_code == 200


def test_quiet_phases_open_public_and_private_press_once_the_game_is_over():
    gid = match_with_press("quiet")
    GAMES[gid].season, GAMES[gid].phase = "Fall", "Retreats"
    GAMES[gid].winner = "FRANCE"

    assert send(gid, bob_headers(), "GERMANY").status_code == 200
    assert send(gid, bob_headers(), "GERMANY", ["FRANCE"]).status_code == 200


def test_a_phase_that_turns_quiet_while_a_message_is_checked_refuses_it(monkeypatch):
    """The rule is read again after the awaits, on the phase the message would land in."""
    gid = match_with_press("quiet")

    async def resolves_meanwhile(_body):
        GAMES[gid].phase = "Retreats"

    monkeypatch.setattr("api.press.moderate_message", resolves_meanwhile)
    assert send(gid, alice_headers(), "FRANCE").status_code == 403
    assert not GAME_PRESS.get(gid)
