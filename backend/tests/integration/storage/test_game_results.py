"""A finished game's stats record: written once when it is won, removed when it is un-won,
kept (detached) when the game is deleted, and read back instead of re-adjudicating (#492)."""

import asyncio
from unittest.mock import MagicMock, patch

import engine.stats
import pytest
from domain.game_record import RECORD_VERSION
from services.turn_service import execute_adjudication
from storage.game_results import (
    DETACHED_RESULTS,
    RESULTS_BY_GAME,
    has_pending_result,
)
from storage.phases import STATS_CACHE
from storage.store import (
    GAMES,
    UNSAVED_GAMES,
    delete_game_everywhere,
    has_unsaved_work,
    persist_game,
)
from tests.integration.api.helpers import _put_game_one_center_from_a_solo
from tests.integration.storage.helpers import (
    BOB,
    _create_game,
    _join,
    _restart_container,
    _rollback_headers,
    client,
)


def _match() -> str:
    game_id = _create_game("FRANCE")
    _join(game_id, "GERMANY", BOB)
    return game_id


def _win(game_id: str) -> None:
    """France takes its eighteenth centre this turn."""
    _put_game_one_center_from_a_solo(game_id)
    asyncio.run(execute_adjudication(GAMES[game_id]))
    assert GAMES[game_id].winner == "FRANCE"


def _no_adjudication(monkeypatch) -> MagicMock:
    spy = MagicMock(side_effect=AssertionError("the ledger was re-adjudicated"))
    monkeypatch.setattr(engine.stats, "adjudicate_turn", spy)
    return spy


def test_a_win_writes_one_anonymous_record_and_warms_the_ledger(supabase, monkeypatch):
    game_id = _match()
    _win(game_id)

    rows = supabase.results_for(game_id)
    assert len(rows) == 1
    row = rows[0]
    assert row["winner"] == "FRANCE"
    assert row["phase_count"] == 1
    assert row["record_version"] == RECORD_VERSION
    assert row["seat_count"] == 2
    assert len(row["powers"]) == 7
    assert {p["power"]: p["seated"] for p in row["powers"]}["GERMANY"] is True
    assert all(ps["player_name"] is None for ps in row["ledger"]["powers"].values())
    assert "host" not in str(row) and "bob" not in str(row)
    assert not has_pending_result(game_id)
    assert game_id not in UNSAVED_GAMES

    # The Game Over modal's ledger came from the same pass.
    assert game_id in STATS_CACHE
    _no_adjudication(monkeypatch)
    stats = client.get(f"/api/history/stats?game_id={game_id}").json()
    assert stats["powers"]["GERMANY"]["player_name"] == "Bob"


def test_rollback_removes_the_record_and_winning_again_replaces_it(supabase):
    game_id = _match()
    _win(game_id)
    assert len(supabase.results_for(game_id)) == 1

    res = client.post(f"/api/admin/rollback?game_id={game_id}", headers=_rollback_headers())
    assert res.status_code == 200, res.text
    assert GAMES[game_id].winner is None
    assert supabase.results_for(game_id) == []
    assert not has_pending_result(game_id)

    asyncio.run(execute_adjudication(GAMES[game_id]))
    assert GAMES[game_id].winner == "FRANCE"
    rows = supabase.results_for(game_id)
    assert len(rows) == 1
    assert rows[0]["phase_count"] == 1


def test_a_scenario_reset_removes_the_record(supabase):
    game_id = _match()
    _win(game_id)

    res = client.post(
        f"/api/scenario?game_id={game_id}",
        json={"scenario_id": "standard_1901"},
        headers=_rollback_headers(),
    )
    assert res.status_code == 200, res.text
    assert GAMES[game_id].winner is None
    assert supabase.results_for(game_id) == []


def test_deleting_a_won_game_keeps_its_record_detached(supabase):
    game_id = _match()
    _win(game_id)
    [row] = supabase.results_for(game_id)

    assert client.delete(f"/api/games/{game_id}", headers=_rollback_headers()).status_code == 409
    assert asyncio.run(delete_game_everywhere(game_id)) is True
    assert game_id not in supabase.rows
    assert supabase.results_for(game_id) == []
    assert row["game_id"] is None
    assert len(row["powers"]) == 7
    assert row in supabase.results.values()


def test_a_failed_record_write_keeps_the_game_unsaved_and_is_retried(supabase):
    game_id = _match()
    supabase.result_writes_fail = True
    _win(game_id)

    assert supabase.results_for(game_id) == []
    assert has_pending_result(game_id)
    assert game_id in UNSAVED_GAMES
    assert has_unsaved_work(game_id)

    supabase.result_writes_fail = False
    asyncio.run(persist_game(game_id))
    assert len(supabase.results_for(game_id)) == 1
    assert not has_pending_result(game_id)
    assert game_id not in UNSAVED_GAMES


def test_after_a_restart_the_stored_ledger_is_served_without_adjudicating(supabase, monkeypatch):
    game_id = _match()
    _win(game_id)
    before = client.get(f"/api/history/stats?game_id={game_id}").json()

    _restart_container(game_id)
    assert game_id not in GAMES
    spy = _no_adjudication(monkeypatch)
    after = client.get(f"/api/history/stats?game_id={game_id}")
    assert after.status_code == 200, after.text
    assert spy.call_count == 0
    assert after.json() == before
    assert after.json()["powers"]["GERMANY"]["player_name"] == "Bob"


def test_a_stale_record_is_rebuilt_and_stored_again(supabase):
    game_id = _match()
    _win(game_id)
    [row] = supabase.results_for(game_id)
    row["record_version"] = RECORD_VERSION - 1
    calls = supabase.record_result_calls

    _restart_container(game_id)
    res = client.get(f"/api/history/stats?game_id={game_id}")
    assert res.status_code == 200, res.text
    assert supabase.record_result_calls == calls + 1
    [fresh] = supabase.results_for(game_id)
    assert fresh["record_version"] == RECORD_VERSION
    assert not has_pending_result(game_id)


def test_a_won_game_before_records_existed_is_recorded_on_first_read(supabase):
    game_id = _match()
    _win(game_id)
    supabase.results.clear()

    _restart_container(game_id)
    assert client.get(f"/api/history/stats?game_id={game_id}").status_code == 200
    assert len(supabase.results_for(game_id)) == 1


@pytest.mark.usefixtures("forget_games_made_by_test")
def test_with_persistence_off_records_live_in_memory_through_the_whole_cycle():
    game_id = _match()
    _win(game_id)
    assert RESULTS_BY_GAME[game_id].winner == "FRANCE"
    assert not has_pending_result(game_id)

    STATS_CACHE.pop(game_id, None)
    with patch.object(
        engine.stats, "adjudicate_turn", side_effect=AssertionError("re-adjudicated")
    ):
        assert client.get(f"/api/history/stats?game_id={game_id}").status_code == 200

    assert (
        client.post(
            f"/api/admin/rollback?game_id={game_id}", headers=_rollback_headers()
        ).status_code
        == 200
    )
    assert game_id not in RESULTS_BY_GAME

    asyncio.run(execute_adjudication(GAMES[game_id]))
    assert RESULTS_BY_GAME[game_id].winner == "FRANCE"

    assert (
        client.post(
            f"/api/scenario?game_id={game_id}",
            json={"scenario_id": "standard_1901"},
            headers=_rollback_headers(),
        ).status_code
        == 200
    )
    assert game_id not in RESULTS_BY_GAME

    _win(game_id)
    record = RESULTS_BY_GAME[game_id]
    assert asyncio.run(delete_game_everywhere(game_id)) is True
    assert game_id not in RESULTS_BY_GAME
    assert DETACHED_RESULTS[-1] is record


def _load_backfill_script():
    import importlib.util
    from pathlib import Path

    path = Path(__file__).resolve().parents[4] / "scripts" / "backfill_game_results.py"
    spec = importlib.util.spec_from_file_location("backfill_game_results", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_backfill_records_missing_and_stale_games_and_is_idempotent(supabase, monkeypatch):
    backfill = _load_backfill_script()

    async def result_index(client=None):
        return {
            supabase.db_ids[row["game_id"]]: (
                row["phase_count"],
                row["winner"],
                row["record_version"],
            )
            for row in supabase.results.values()
            if row["game_id"]
        }

    monkeypatch.setattr(backfill, "load_result_index", result_index)
    monkeypatch.setattr(backfill, "load_all_phases_from_db", supabase.load_all_phases)
    monkeypatch.setattr(backfill, "record_result_in_db", supabase.record_result)

    missing, stale, fresh, unfinished = _match(), _match(), _match(), _match()
    for game_id in (missing, stale, fresh):
        _win(game_id)
    supabase.results = {
        rid: row for rid, row in supabase.results.items() if row["game_id"] != missing
    }
    supabase.results_for(stale)[0]["record_version"] = RECORD_VERSION - 1
    calls = supabase.record_result_calls

    assert asyncio.run(backfill.backfill(dry_run=True)) == 0
    assert supabase.record_result_calls == calls

    assert asyncio.run(backfill.backfill()) == 0
    assert supabase.record_result_calls == calls + 2
    assert len(supabase.results_for(missing)) == 1
    assert supabase.results_for(stale)[0]["record_version"] == RECORD_VERSION
    assert supabase.results_for(unfinished) == []

    assert asyncio.run(backfill.backfill()) == 0
    assert supabase.record_result_calls == calls + 2
