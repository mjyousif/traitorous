"""The stats-record write queue in `storage.game_results` (#492)."""

import asyncio
import os
from unittest.mock import AsyncMock, patch

import pytest
from domain.game_record import GameRecord, PowerRecord
from domain.stats import CampaignStatsResponse
from storage import game_results
from storage.game_results import (
    DETACHED_RESULTS,
    PENDING_RESULTS,
    RESULTS_BY_GAME,
    flush_result_mutation,
    forget_game_result,
    has_pending_result,
    mark_result,
    mark_result_removed,
    result_payload,
    stored_ledger,
)

PERSISTENCE_ON = {"SUPABASE_URL": "https://proj.supabase.co", "SUPABASE_KEY": "test_key"}


def _record(game_id: str = "mp_rec001", phase_count: int = 3) -> GameRecord:
    return GameRecord(
        room_code=game_id,
        map_id="europe_1901",
        winner="FRANCE",
        phase_count=phase_count,
        start_year=1901,
        end_year=1907,
        end_season="Fall",
        completed_at="2026-12-05T12:00:00+00:00",
        ledger=CampaignStatsResponse(game_id=game_id),
        powers=[PowerRecord(power="FRANCE", outcome="solo", seated=True)],
    )


@pytest.fixture(autouse=True)
def _clean():
    PENDING_RESULTS.clear()
    RESULTS_BY_GAME.clear()
    DETACHED_RESULTS.clear()
    yield
    PENDING_RESULTS.clear()
    RESULTS_BY_GAME.clear()
    DETACHED_RESULTS.clear()


def test_with_persistence_off_the_record_is_kept_in_memory():
    record = _record()
    before = game_results.RESULTS_GENERATION
    mark_result("mp_rec001", record)
    assert RESULTS_BY_GAME["mp_rec001"] is record
    assert not has_pending_result("mp_rec001")
    assert game_results.RESULTS_GENERATION == before + 1
    assert asyncio.run(stored_ledger("mp_rec001")).is_fresh(3, "FRANCE")
    assert not asyncio.run(stored_ledger("mp_rec001")).is_fresh(4, "FRANCE")

    mark_result_removed("mp_rec001")
    assert "mp_rec001" not in RESULTS_BY_GAME

    mark_result("mp_rec001", record)
    forget_game_result("mp_rec001")
    assert "mp_rec001" not in RESULTS_BY_GAME
    assert DETACHED_RESULTS == [record]


def test_only_matches_can_have_a_record_removed():
    before = game_results.RESULTS_GENERATION
    mark_result_removed("solo_abc")
    mark_result_removed("sbx_abc")
    assert game_results.RESULTS_GENERATION == before


def test_with_persistence_on_writes_queue_until_flushed():
    record = _record()
    with (
        patch.dict(os.environ, PERSISTENCE_ON),
        patch.object(game_results, "record_result_in_db", AsyncMock(return_value=False)) as rpc,
        patch.object(game_results, "delete_result_from_db", AsyncMock(return_value=True)) as rm,
    ):
        mark_result("mp_rec001", record)
        assert PENDING_RESULTS["mp_rec001"] is record
        assert asyncio.run(stored_ledger("mp_rec001")).ledger is record.ledger

        assert asyncio.run(flush_result_mutation("mp_rec001")) is False
        assert has_pending_result("mp_rec001")

        rpc.return_value = True
        assert asyncio.run(flush_result_mutation("mp_rec001")) is True
        assert not has_pending_result("mp_rec001")
        rpc.assert_awaited_with("mp_rec001", record, client=None)

        mark_result_removed("mp_rec001")
        assert asyncio.run(stored_ledger("mp_rec001")) is None
        assert asyncio.run(flush_result_mutation("mp_rec001")) is True
        rm.assert_awaited_once()
        assert not has_pending_result("mp_rec001")


def test_the_payload_has_the_game_row_and_one_row_per_power():
    result, powers = result_payload(_record())
    assert "powers" not in result
    assert result["record_version"] >= 1
    assert result["ledger"]["game_id"] == "mp_rec001"
    assert powers == [_record().powers[0].model_dump(mode="json")]
