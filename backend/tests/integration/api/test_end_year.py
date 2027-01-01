"""The end year (`GameRules.end_year`): the game stops once that year's Fall has resolved, and the
most supply centers win."""

import asyncio

import pytest
from domain.board import Unit, UnitType
from domain.game_state import PhaseTimer, TimerStage
from domain.orders import Order, OrderType
from engine.topology.provinces import PROVINCES
from services.notifications.common import build_turn_snapshot
from services.turn_service import execute_adjudication
from storage.completed_stats import STATS_CACHE
from storage.store import GAME_SUMMARIES, GAMES
from tests.integration.api.helpers import _auth_headers, client

pytestmark = pytest.mark.usefixtures("forget_games_made_by_test")

CENTERS = sorted(p.id for p in PROVINCES.values() if p.is_supply_center)


def _headers(user: str) -> dict[str, str]:
    return _auth_headers(user, f"{user}@test.com")


def _create(end_year):
    return client.post(
        "/api/games",
        json={"name": "Short", "creator_power": "FRANCE", "rules": {"end_year": end_year}},
        headers=_headers("host"),
    )


def _match(end_year: int | None = 1901, **centers: int) -> str:
    """France (host), England (bob) and Turkey (carol), in Fall 1901 with the centers given; the
    rest are neutral. Each has one army at home, so nothing moves and nobody is dislodged."""
    res = _create(end_year)
    assert res.status_code == 200, res.text
    gid = res.json()["game_id"]
    for power, user in (("ENGLAND", "bob"), ("TURKEY", "carol")):
        joined = client.post(
            f"/api/games/{gid}/join",
            json={"power": power, "user_id": user},
            headers=_headers(user),
        )
        assert joined.status_code == 200, joined.text
    game = GAMES[gid]
    game.season = "Fall"
    left = iter(CENTERS)
    game.ownership = {next(left): power for power, n in centers.items() for _ in range(n)}
    game.units = [
        _army("FRANCE", "BUR"),
        _army("ENGLAND", "YOR"),
        _army("TURKEY", "ARM"),
        *[_army("GERMANY", "SIL") for _ in range("GERMANY" in centers)],
    ]
    game.orders = {}
    return gid


def _army(power: str, province: str) -> Unit:
    return Unit(id=f"{power}_{province}", power=power, unit_type=UnitType.ARMY, province=province)


def _order(unit: Unit, order_type: OrderType, target: str | None = None, **extra) -> Order:
    return Order(
        unit_id=unit.id,
        power=unit.power,
        unit_type=unit.unit_type,
        origin=unit.province,
        order_type=order_type,
        target=target,
        is_explicit=True,
        **extra,
    )


def _resolve(gid: str):
    asyncio.run(execute_adjudication(GAMES[gid]))
    return GAMES[gid]


def test_the_most_centers_win_when_the_end_years_fall_has_resolved():
    gid = _match(FRANCE=7, ENGLAND=6, TURKEY=5)
    GAMES[gid].timer = PhaseTimer(stage=TimerStage.RUNNING, deadline=9e9)

    game = _resolve(gid)

    assert (game.winner, game.draw_powers, game.end_year_reached) == ("FRANCE", [], True)
    # No winter: the board stays on the turn that ended it, with nothing owed and no clock.
    assert (game.season, game.year, game.phase) == ("Fall", 1901, "Movement")
    assert game.builds is None
    assert game.timer is None
    assert "end year, 1901" in game.turn_history[0]
    summary = GAME_SUMMARIES[gid]
    assert (summary.status, summary.winner) == ("completed", "FRANCE")
    assert summary.completed_at
    assert gid in STATS_CACHE  # Recorded in the statistics like any win
    late = client.post(f"/api/adjudicate?game_id={gid}", headers=_headers("host"))
    assert late.status_code == 409


def test_a_tie_for_the_most_centers_is_a_shared_draw():
    gid = _match(FRANCE=6, ENGLAND=6, TURKEY=5)

    game = _resolve(gid)

    assert game.winner is None
    assert sorted(game.draw_powers) == ["ENGLAND", "FRANCE"]
    assert game.end_year_reached
    assert GAME_SUMMARIES[gid].draw_powers == game.draw_powers
    assert GAME_SUMMARIES[gid].status == "completed"


def test_earlier_turns_and_games_without_an_end_year_play_on():
    gid = _match(1901, FRANCE=7, ENGLAND=6)
    GAMES[gid].season = "Spring"
    game = _resolve(gid)
    assert game.winner is None
    assert game.season == "Fall"

    for end_year in (None, 1902):
        gid = _match(end_year, FRANCE=7, ENGLAND=6)
        game = _resolve(gid)
        assert game.winner is None
        assert not game.end_year_reached
        assert game.season == "Winter"


def test_an_outright_win_on_the_last_turn_is_not_an_end_year_win():
    gid = _match(FRANCE=17, ENGLAND=6)
    taken = _army("FRANCE", CENTERS[-1])  # Standing on an 18th center when Fall resolves
    GAMES[gid].units.append(taken)
    game = _resolve(gid)
    assert game.winner == "FRANCE"
    assert not game.end_year_reached


def test_the_end_years_retreats_are_played_and_then_the_game_ends():
    gid = _match(FRANCE=7, ENGLAND=6)
    game = GAMES[gid]
    attacker, supporter, loser = (
        _army("FRANCE", "BUR"),
        _army("FRANCE", "RUH"),
        _army("ENGLAND", "MUN"),
    )
    game.units = [attacker, supporter, loser]
    game.orders = {
        attacker.id: _order(attacker, OrderType.MOVE, "MUN"),
        supporter.id: _order(supporter, OrderType.SUPPORT, "MUN", aux_unit_origin="BUR"),
    }

    game = _resolve(gid)
    assert (game.season, game.phase, game.winner) == ("Fall", "Retreats", None)

    game = _resolve(gid)
    assert (game.season, game.year, game.phase) == ("Fall", 1901, "Retreats")
    assert game.winner == "FRANCE"
    assert game.end_year_reached


def test_a_country_nobody_plays_is_passed_over():
    """Germany has no player and Turkey surrendered: neither can win, however many they hold."""
    gid = _match(GERMANY=10, TURKEY=8, FRANCE=4, ENGLAND=3)
    GAMES[gid].surrendered_powers = ["TURKEY"]
    assert _resolve(gid).winner == "FRANCE"


def test_the_board_decides_when_nobody_is_left_playing():
    gid = _match(GERMANY=10, FRANCE=4, ENGLAND=3)
    GAMES[gid].surrendered_powers = ["FRANCE", "ENGLAND", "TURKEY"]
    assert _resolve(gid).winner == "GERMANY"


def test_a_hypothetical_copy_ends_as_its_match_would():
    gid = _match(GERMANY=10, FRANCE=4, ENGLAND=3)
    entered = client.post(
        f"/api/sandbox/enter?game_id={gid}", json={"power": "ENGLAND"}, headers=_headers("bob")
    )
    assert entered.status_code == 200, entered.text
    copy = _resolve(entered.json()["game_id"])
    assert copy.winner == "FRANCE"
    assert GAMES[gid].winner is None
    assert GAME_SUMMARIES[gid].status == "active"


def test_a_rollback_reopens_the_game():
    gid = _match(FRANCE=6, ENGLAND=6)
    _resolve(gid)
    res = client.post(f"/api/admin/rollback?game_id={gid}", headers=_headers("host"))
    assert res.status_code == 200, res.text
    game = GAMES[gid]
    assert (game.draw_powers, game.end_year_reached) == ([], False)
    assert game.rules.end_year == 1901
    assert GAME_SUMMARIES[gid].status == "active"


def test_players_are_told_the_end_year_ended_it():
    gid = _match(FRANCE=7, ENGLAND=6)
    game = _resolve(gid)
    assert build_turn_snapshot(game).end_year == 1901
    feed = client.get("/api/notifications", headers=_headers("bob")).json()["notifications"]
    assert (feed[0]["kind"], feed[0]["end_year"]) == ("game_over", 1901)


@pytest.mark.parametrize("year", [1900, 1932, 0])
def test_an_end_year_the_map_does_not_reach_is_refused(year):
    res = _create(year)
    assert res.status_code == 422
    assert "end year" in res.json()["detail"]


def test_the_lobby_lists_the_end_year():
    gid = _create(1907).json()["game_id"]
    rows = client.get("/api/games/browse").json()["games"]
    assert next(r for r in rows if r["game_id"] == gid)["end_year"] == 1907
