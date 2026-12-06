"""The public Statistics page (`GET /api/stats/global`): built from stored records, cached until
a record changes, served stale when Supabase is down, and naming no game or player (#536)."""

import asyncio

import pytest
from api.stats import GLOBAL_STATS_CACHE
from services.turn_service import execute_adjudication
from storage.game_results import DETACHED_RESULTS, RESULTS_BY_GAME
from storage.store import GAMES
from tests.integration.api.helpers import _put_game_one_center_from_a_solo
from tests.integration.storage.helpers import (
    BOB,
    _create_game,
    _join,
    _rollback_headers,
    client,
)

URL = "/api/stats/global"


@pytest.fixture(autouse=True)
def fresh_cache():
    GLOBAL_STATS_CACHE.clear()
    results, detached = dict(RESULTS_BY_GAME), list(DETACHED_RESULTS)
    yield
    GLOBAL_STATS_CACHE.clear()
    RESULTS_BY_GAME.clear()
    RESULTS_BY_GAME.update(results)
    DETACHED_RESULTS[:] = detached


def _won_match() -> str:
    game_id = _create_game("FRANCE")
    _join(game_id, "GERMANY", BOB)
    _put_game_one_center_from_a_solo(game_id)
    asyncio.run(execute_adjudication(GAMES[game_id]))
    assert GAMES[game_id].winner == "FRANCE"
    return game_id


def _page() -> dict:
    res = client.get(URL)
    assert res.status_code == 200, res.text
    return res.json()


def test_three_won_matches_fill_the_page_for_a_signed_out_visitor(supabase):
    games = [_won_match() for _ in range(3)]

    res = client.get(URL)
    assert res.status_code == 200, res.text
    assert res.headers["cache-control"] == "public, max-age=60"
    page = res.json()
    assert page["map_id"] == "europe_1901"
    assert page["games"] == 3
    france = next(c for c in page["countries"] if c["power"] == "FRANCE")
    assert france["win_rate"] == 1.0
    assert france["games"] == 3
    assert page["openings"] is None
    assert page["openings_progress"] == {"games_logged": 3, "games_needed": 300}

    text = res.text
    for game_id in games:
        assert game_id not in text
    for secret in ("host", "bob", "Bob", "room_code", "user_id", "email"):
        assert secret not in text


def test_fewer_than_three_games_show_only_the_count(supabase):
    _won_match()
    page = _page()
    assert page["games"] == 1
    assert page["totals"] is None
    assert page["countries"] == []


def test_a_new_win_or_a_rollback_refreshes_the_cached_page(supabase):
    games = [_won_match() for _ in range(3)]
    assert _page()["games"] == 3
    calls = supabase.global_sums_calls
    assert _page()["games"] == 3
    assert supabase.global_sums_calls == calls  # served from the cache

    _won_match()
    assert _page()["games"] == 4

    res = client.post(f"/api/admin/rollback?game_id={games[0]}", headers=_rollback_headers())
    assert res.status_code == 200, res.text
    assert _page()["games"] == 3


def test_a_deleted_games_numbers_stay(supabase):
    games = [_won_match() for _ in range(3)]
    res = client.delete(f"/api/games/{games[0]}", headers=_rollback_headers())
    assert res.status_code == 200, res.text
    assert _page()["games"] == 3


def test_supabase_down_serves_the_stale_page_or_503(supabase):
    supabase.reads_fail = True
    res = client.get(URL)
    assert res.status_code == 503

    supabase.reads_fail = False
    [_won_match() for _ in range(3)]
    assert _page()["games"] == 3

    supabase.reads_fail = True
    _won_match()  # the cached page is now out of date
    assert _page()["games"] == 3


@pytest.mark.usefixtures("forget_games_made_by_test")
def test_with_persistence_off_the_page_adds_up_the_records_in_memory():
    RESULTS_BY_GAME.clear()
    DETACHED_RESULTS.clear()
    games = [_won_match() for _ in range(3)]
    assert _page()["games"] == 3

    assert client.delete(f"/api/games/{games[0]}", headers=_rollback_headers()).status_code == 200
    assert len(DETACHED_RESULTS) == 1
    assert _page()["games"] == 3

    assert client.get(f"{URL}?map_id=some_other_map").json()["games"] == 0


def test_a_bad_map_id_is_refused():
    assert client.get(f"{URL}?map_id=../../etc").status_code == 422
