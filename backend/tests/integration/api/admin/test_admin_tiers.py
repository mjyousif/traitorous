"""Admin tiers (#524): a public match's host runs only the clock; a private match's host keeps all."""

import pytest
from security.admin_tiers import admin_level
from storage.store import GAME_SUMMARIES, GAMES
from tests.integration.api.helpers import direct_edit
from tests.integration.api.test_waiting_room import BOB_ID, CAROL_ID, headers, start
from tests.integration.security.helpers import ALICE_ID, client

pytestmark = [
    pytest.mark.admin_tiers,
    pytest.mark.waiting_room,
    pytest.mark.usefixtures("forget_games_made_by_test"),
]

LONG = {
    "mode": "long",
    "movement_minutes": 3 * 24 * 60,
    "retreat_minutes": 1440,
    "adjustment_minutes": 1440,
}
PASSCODE = "tiers-secret"


def match(private: bool) -> str:
    """Alice hosts as France; Bob and Carol play; the long clock is running."""
    body = {"name": "Tiers", "creator_power": "FRANCE", "clock": LONG}
    if private:
        body |= {"is_private": True, "passcode": PASSCODE}
    res = client.post("/api/games", json=body, headers=headers(ALICE_ID))
    assert res.status_code == 200, res.text
    gid = res.json()["game_id"]
    for user, power in ((BOB_ID, "GERMANY"), (CAROL_ID, "ENGLAND")):
        res = client.post(
            f"/api/games/{gid}/join",
            json={"power": power, "passcode": PASSCODE if private else None},
            headers=headers(user),
        )
        assert res.status_code == 200, res.text
    assert start(gid).status_code == 200
    return gid


def turn_actions(gid: str, user: str):
    """Every turn- and board-tier action, as (name, response)."""
    game = GAMES[gid]
    unit = next(u for u in game.units if u.power == "GERMANY")
    h = headers(user)
    yield "force-resolve", client.post(f"/api/adjudicate?game_id={gid}", headers=h)
    yield "rollback", client.post(f"/api/admin/rollback?game_id={gid}", json={}, headers=h)
    yield (
        "set-turn",
        client.post(
            f"/api/admin/set-turn?game_id={gid}",
            json={"season": "Fall", "year": 1905, "phase": "Movement"},
            headers=h,
        ),
    )
    yield "board-edit", direct_edit(gid, h, moves={unit.id: "SIL"})
    yield (
        "scenario",
        client.post(
            f"/api/scenario?game_id={gid}", json={"scenario_id": "standard_1901"}, headers=h
        ),
    )


def board(gid: str):
    game = GAMES[gid]
    return (game.season, game.year, game.phase, sorted((u.id, u.province) for u in game.units))


def test_the_level_follows_the_matchs_privacy():
    public, private = match(private=False), match(private=True)
    assert admin_level(GAME_SUMMARIES[public]) == "clock"
    assert admin_level(GAME_SUMMARIES[private]) == "full"


def test_a_public_matchs_host_cannot_resolve_roll_back_set_the_turn_or_edit_the_board():
    gid = match(private=False)
    before = board(gid)
    for name, res in turn_actions(gid, ALICE_ID):
        assert res.status_code == 403, (name, res.text)
        assert "public match" in res.json()["detail"], name
    assert board(gid) == before
    assert not GAMES[gid].admin_log


def test_a_public_matchs_host_still_runs_the_clock():
    gid = match(private=False)
    paused = client.post(f"/api/admin/timer/pause?game_id={gid}", headers=headers(ALICE_ID))
    assert paused.status_code == 200, paused.text
    resumed = client.post(f"/api/admin/timer/resume?game_id={gid}", headers=headers(ALICE_ID))
    assert resumed.status_code == 200, resumed.text


def test_a_private_matchs_host_keeps_every_power():
    gid = match(private=True)
    res = client.post(
        f"/api/admin/set-turn?game_id={gid}",
        json={"season": "Fall", "year": 1905, "phase": "Movement"},
        headers=headers(ALICE_ID),
    )
    assert res.status_code == 200, res.text
    assert (GAMES[gid].season, GAMES[gid].year) == ("Fall", 1905)
    paused = client.post(f"/api/admin/timer/pause?game_id={gid}", headers=headers(ALICE_ID))
    assert paused.status_code == 200, paused.text


@pytest.mark.parametrize("private", [False, True])
def test_a_player_who_is_not_the_host_has_no_admin_power(private):
    gid = match(private=private)
    before = board(gid)
    for name, res in turn_actions(gid, BOB_ID):
        assert res.status_code == 403, (name, res.text)
        # The creator check comes first, so a stranger is told nothing about the match's tiers.
        assert "public match" not in res.json()["detail"], name
    paused = client.post(f"/api/admin/timer/pause?game_id={gid}", headers=headers(BOB_ID))
    assert paused.status_code == 403
    assert board(gid) == before


def test_a_sandbox_has_no_tiers():
    res = client.post("/api/games/solo-sandbox", headers=headers(ALICE_ID))
    assert res.status_code == 200, res.text
    gid = res.json()["summary"]["game_id"]
    assert (
        client.post(f"/api/adjudicate?game_id={gid}", headers=headers(ALICE_ID)).status_code == 200
    )
