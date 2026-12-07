"""A match's pace (#436): no clock, a live clock with votes, or a long clock of whole days.

The host picks it on the new game page and the clock starts with the game, at the host's Start.
A long game has no vote between turns: players ask for another day or for a pause, and a paused
long game gets back the time it had left once everyone with units readies up.
"""

import time

import pytest
from domain.game_state import ClockMode, TimerSettings, TimerStage
from engine.phase_timer import start_phase_clock
from storage.store import GAMES
from tests.integration.api.test_waiting_room import BOB_ID, CAROL_ID, headers, join, start
from tests.integration.security.helpers import ALICE_ID, client

from .helpers import poll, run_out, turn_label

pytestmark = [pytest.mark.waiting_room, pytest.mark.usefixtures("forget_games_made_by_test")]

DAY = 24 * 60
LIVE = {
    "mode": "live",
    "vote_minutes": [10, 25, 60],
    "retreat_minutes": 15,
    "adjustment_minutes": 30,
}
LONG = {
    "mode": "long",
    "movement_minutes": 3 * DAY,
    "retreat_minutes": DAY,
    "adjustment_minutes": 2 * DAY,
}


def create(clock: dict | None):
    body = {"name": "Pace", "creator_power": "FRANCE"}
    if clock is not None:
        body["clock"] = clock
    return client.post("/api/games", json=body, headers=headers(ALICE_ID))


def started_game(clock: dict | None, players=(BOB_ID, CAROL_ID)) -> str:
    res = create(clock)
    assert res.status_code == 200, res.text
    gid = res.json()["game_id"]
    for user in players:
        assert join(gid, user).status_code == 200
    assert start(gid).status_code == 200
    return gid


def ask_pause(gid: str, user_id: str, power: str, active: bool = True):
    return client.post(
        f"/api/games/{gid}/timer/pause",
        json={"power": power, "active": active},
        headers=headers(user_id),
    )


def ask_extension(gid: str, user_id: str, power: str):
    return client.post(
        f"/api/games/{gid}/timer/extend",
        json={"power": power, "active": True},
        headers=headers(user_id),
    )


SEATS = {ALICE_ID: "FRANCE", BOB_ID: "GERMANY", CAROL_ID: "ENGLAND"}
PLAYERS = {power: user for user, power in SEATS.items()}


def ready(gid: str, power: str):
    return client.post(
        f"/api/games/{gid}/timer/ready",
        json={"power": power, "active": True},
        headers=headers(PLAYERS[power]),
    )


def vote(gid: str, power: str, choice: str):
    return client.post(
        f"/api/games/{gid}/timer/vote",
        json={"power": power, "choice": choice},
        headers=headers(PLAYERS[power]),
    )


def test_a_game_saved_before_pace_loads_as_live_with_its_old_lengths():
    settings = TimerSettings.model_validate(
        {"vote_minutes": [15, 20, 30], "fixed_phase_minutes": 12, "vote_window_seconds": 60}
    )
    assert settings.mode == ClockMode.LIVE
    assert (settings.retreat_minutes, settings.adjustment_minutes) == (12, 12)


def test_no_clock_is_the_default_and_starts_nothing():
    gid = started_game(None)
    assert GAMES[gid].timer_settings.mode == ClockMode.OFF
    assert GAMES[gid].timer is None


def test_a_live_game_opens_its_hosts_vote_at_the_start():
    gid = started_game(LIVE)
    timer = GAMES[gid].timer
    assert timer.stage == TimerStage.VOTING
    assert timer.vote_minutes == [10, 25, 60]
    # Retreats and Builds keep their own lengths.
    for phase, minutes in (("Retreats", 15), ("Adjustments", 30)):
        GAMES[gid].phase = phase
        start_phase_clock(GAMES[gid], timer.players, time.time())
        assert GAMES[gid].timer.minutes == minutes


def test_a_long_game_runs_its_orders_clock_from_the_start_with_no_vote():
    gid = started_game(LONG)
    timer = GAMES[gid].timer
    assert timer.stage == TimerStage.RUNNING
    assert timer.minutes == 3 * DAY
    assert 3 * DAY * 60 - 5 < timer.remaining_seconds <= 3 * DAY * 60

    # Running out resolves the phase, and the next one starts its own clock without a vote.
    run_out(gid)
    poll(client, gid)
    assert turn_label(gid) == "Fall 1901 Movement"
    assert GAMES[gid].timer.stage == TimerStage.RUNNING
    assert GAMES[gid].timer.minutes == 3 * DAY
    assert vote(gid, "FRANCE", "15").status_code == 409


def test_a_long_games_retreats_and_builds_run_their_days():
    gid = started_game(LONG)
    game = GAMES[gid]
    for phase, minutes in (("Retreats", DAY), ("Adjustments", 2 * DAY)):
        game.phase = phase
        start_phase_clock(game, game.timer.players, time.time())
        assert game.timer.stage == TimerStage.RUNNING
        assert game.timer.minutes == minutes


@pytest.mark.parametrize(
    "clock",
    [
        {**LIVE, "vote_minutes": [10, 25]},
        {**LIVE, "vote_minutes": [10, 25, 62]},
        {**LIVE, "vote_minutes": [5, 25, 60]},
        {**LIVE, "retreat_minutes": 35},
        {**LIVE, "adjustment_minutes": 3},
        {**LONG, "movement_minutes": 8 * DAY},
        {**LONG, "retreat_minutes": 36 * 60},
        {**LONG, "adjustment_minutes": 60},
        {**LIVE, "mode": "weekly"},
    ],
)
def test_the_new_game_page_lengths_are_enforced(clock):
    assert create(clock).status_code == 422


def test_a_day_is_added_once_enough_players_ask():
    gid = started_game(LONG)
    before = GAMES[gid].timer.deadline
    # Three players: 5 of 7 scaled is three.
    for user in (ALICE_ID, BOB_ID):
        assert ask_extension(gid, user, SEATS[user]).status_code == 200
    assert GAMES[gid].timer.deadline == before
    assert ask_extension(gid, CAROL_ID, SEATS[CAROL_ID]).status_code == 200
    assert GAMES[gid].timer.deadline == pytest.approx(before + DAY * 60)


def test_a_long_game_pauses_when_enough_ask_and_resumes_with_the_time_it_had_left():
    gid = started_game(LONG)
    timer = GAMES[gid].timer
    timer.deadline = time.time() + 5 * 3600  # five hours left
    for user in (ALICE_ID, BOB_ID):
        assert ask_pause(gid, user, SEATS[user]).status_code == 200
    assert GAMES[gid].timer.stage == TimerStage.RUNNING
    assert GAMES[gid].timer.pause_requests == ["FRANCE", "GERMANY"]
    # Changing one's mind withdraws the ask.
    assert ask_pause(gid, BOB_ID, "GERMANY", active=False).status_code == 200
    assert GAMES[gid].timer.pause_requests == ["FRANCE"]
    for user in (BOB_ID, CAROL_ID):
        assert ask_pause(gid, user, SEATS[user]).status_code == 200

    paused = GAMES[gid].timer
    assert paused.stage == TimerStage.PAUSED
    assert paused.deadline is None
    assert paused.seconds_left == pytest.approx(5 * 3600, abs=5)

    for user in (ALICE_ID, BOB_ID):
        assert ready(gid, SEATS[user]).status_code == 200
    assert GAMES[gid].timer.stage == TimerStage.PAUSED
    assert ready(gid, SEATS[CAROL_ID]).status_code == 200
    resumed = GAMES[gid].timer
    assert resumed.stage == TimerStage.RUNNING
    assert resumed.remaining_seconds == pytest.approx(5 * 3600, abs=5)


def test_only_a_long_game_takes_a_pause_request():
    gid = started_game(LIVE)
    assert vote(gid, "FRANCE", "10").status_code == 200
    for power in ("GERMANY", "ENGLAND"):
        assert vote(gid, power, "10").status_code == 200
    assert GAMES[gid].timer.stage == TimerStage.RUNNING
    assert ask_pause(gid, ALICE_ID, "FRANCE").status_code == 409


def test_a_player_can_only_ask_for_their_own_seat():
    gid = started_game(LONG)
    assert ask_pause(gid, BOB_ID, "FRANCE").status_code == 403


def test_the_host_resuming_a_long_game_gives_back_the_time_left():
    gid = started_game(LONG)
    GAMES[gid].timer.deadline = time.time() + 7200
    paused = client.post(f"/api/admin/timer/pause?game_id={gid}", headers=headers(ALICE_ID))
    assert paused.status_code == 200, paused.text
    resumed = client.post(f"/api/admin/timer/resume?game_id={gid}", headers=headers(ALICE_ID))
    assert resumed.status_code == 200
    assert resumed.json()["timer"]["remaining_seconds"] == pytest.approx(7200, abs=5)
    assert "time it had left" in GAMES[gid].turn_history[0]


def test_a_scenario_reset_keeps_the_pace():
    gid = started_game(LONG)
    res = client.post(
        f"/api/scenario?game_id={gid}",
        json={"scenario_id": "standard_1901"},
        headers=headers(ALICE_ID),
    )
    assert res.status_code == 200, res.text
    assert GAMES[gid].timer_settings.mode == ClockMode.LONG
    assert GAMES[gid].timer_settings.movement_minutes == 3 * DAY
