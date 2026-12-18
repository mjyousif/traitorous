"""Profiles build career stats from the stored game records in one batched read, and rebuild a
game's ledger only when it has no record (#537)."""

import asyncio
from unittest.mock import AsyncMock, MagicMock

import engine.stats
import storage.completed_stats
from services.turn_service import execute_adjudication
from storage.completed_stats import COMPLETED_STATS_CACHE
from storage.game_results import RESULTS_BY_GAME
from storage.store import GAME_SUMMARIES, GAMES
from storage.supabase import SupabaseUnavailable
from tests.integration.api.helpers import _put_game_one_center_from_a_solo
from tests.integration.storage.helpers import (
    BOB,
    _create_game,
    _join,
    _restart_container,
    _rollback_headers,
    client,
)


def _won_match(*, private: bool = False) -> str:
    game_id = _create_game("FRANCE")
    _join(game_id, "GERMANY", BOB)
    if private:
        GAME_SUMMARIES[game_id].is_private = True
    _put_game_one_center_from_a_solo(game_id)
    asyncio.run(execute_adjudication(GAMES[game_id]))
    assert GAMES[game_id].winner == "FRANCE"
    return game_id


def _profile(username: str, headers: dict | None = None) -> dict:
    h = headers or {}
    prof_res = client.get(f"/api/users/{username}/profile", headers=h)
    assert prof_res.status_code == 200, prof_res.text
    stats_res = client.get(f"/api/users/{username}/stats", headers=h)
    assert stats_res.status_code == 200, stats_res.text
    games_res = client.get(f"/api/users/{username}/games", headers=h)
    assert games_res.status_code == 200, games_res.text
    return {
        **prof_res.json(),
        "stats": stats_res.json(),
        **games_res.json(),
    }


def _ledger_profile(monkeypatch, username: str) -> dict:
    """The profile as it was built before records: every game's ledger rebuilt."""
    COMPLETED_STATS_CACHE.clear()
    with monkeypatch.context() as m:
        m.setattr("api.users.stored_power_lines", AsyncMock(return_value={}))
        return _profile(username)


def _no_rebuilds(monkeypatch) -> tuple[MagicMock, MagicMock]:
    resolve = MagicMock(side_effect=AssertionError("the game was loaded"))
    adjudicate = MagicMock(side_effect=AssertionError("the game was re-adjudicated"))
    monkeypatch.setattr(storage.completed_stats, "resolve_game", resolve)
    monkeypatch.setattr(engine.stats, "adjudicate_turn", adjudicate)
    return resolve, adjudicate


def test_profile_reads_stored_records_without_loading_or_adjudicating(supabase, monkeypatch):
    game_id = _won_match()
    before = _ledger_profile(monkeypatch, "host")
    assert before["stats"]["games_played"] == 1

    _restart_container(game_id)
    assert client.get("/api/games").status_code == 200  # The lobby reloads its summary.
    COMPLETED_STATS_CACHE.clear()
    resolve, adjudicate = _no_rebuilds(monkeypatch)
    calls = supabase.power_lines_calls

    after = _profile("host")
    assert after == before
    assert after["stats"]["games_played"] == 1
    assert after["stats"]["solos"] == 1
    assert after["historical_games"]["items"][0]["final_sc_count"] == 18
    assert supabase.power_lines_calls == calls + 2
    resolve.assert_not_called()
    adjudicate.assert_not_called()
    assert game_id not in GAMES
    assert game_id not in COMPLETED_STATS_CACHE


def test_a_game_with_no_record_falls_back_to_its_ledger(supabase, monkeypatch):
    game_id = _won_match()
    before = _ledger_profile(monkeypatch, "bob")
    supabase.results.clear()  # Won before records existed, and not yet backfilled.
    COMPLETED_STATS_CACHE.clear()

    after = _profile("bob")
    assert after == before
    assert after["historical_games"]["items"][0]["result"] == "Eliminated"
    assert game_id in COMPLETED_STATS_CACHE


def test_a_failed_record_read_answers_503_not_zeroed_stats(supabase, monkeypatch):
    _won_match()
    monkeypatch.setattr(
        "storage.game_results.load_power_lines",
        AsyncMock(side_effect=SupabaseUnavailable("HTTP 503 upstream unavailable")),
    )
    assert client.get("/api/users/host/stats").status_code == 503
    assert client.get("/api/users/host/games").status_code == 503
    assert client.get("/api/users/host/profile").status_code == 200


def test_with_persistence_off_the_in_memory_records_are_read(monkeypatch):
    game_id = _won_match()
    assert game_id in RESULTS_BY_GAME
    before = _ledger_profile(monkeypatch, "host")
    COMPLETED_STATS_CACHE.clear()
    _, adjudicate = _no_rebuilds(monkeypatch)

    assert _profile("host") == before
    adjudicate.assert_not_called()


def test_a_private_game_counts_but_stays_out_of_a_strangers_history(supabase, monkeypatch):
    game_id = _won_match(private=True)
    _restart_container(game_id)
    assert client.get("/api/games").status_code == 200  # The lobby reloads its summary.
    _no_rebuilds(monkeypatch)

    stranger = _profile("host")
    assert stranger["stats"]["games_played"] == 1
    assert stranger["historical_games"]["total"] == 0

    own = _profile("host", _rollback_headers())
    assert own["is_self"] is True
    assert [g["game_id"] for g in own["historical_games"]["items"]] == [game_id]
