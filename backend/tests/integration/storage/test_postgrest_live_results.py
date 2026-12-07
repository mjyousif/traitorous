"""Live FastAPI <-> PostgREST <-> PostgreSQL round trip of a finished game's stats record (#492).

Skipped unless `TEST_POSTGREST_URL` is set, like `test_postgrest_live.py`, whose fixture it uses.
"""

import asyncio
from unittest.mock import patch
from urllib.parse import quote

import engine.stats
import httpx
from domain.game_record import RECORD_VERSION
from fastapi.testclient import TestClient
from services.turn_service import execute_adjudication
from storage.store import GAMES, evict_game
from storage.supabase import GAME_DB_IDS
from tests.integration.api.helpers import _put_game_one_center_from_a_solo
from tests.integration.storage.test_postgrest_live import (  # noqa: F401 (fixture)
    BOB,
    HOST,
    _rollback_headers,
    live_postgrest,
    pytestmark,
)


def _results(raw: httpx.Client, pg_url: str, headers: dict[str, str], db_id: str) -> list[dict]:
    res = raw.get(
        f"{pg_url}/game_results?game_id=eq.{quote(db_id, safe='')}"
        "&select=id,winner,phase_count,record_version,ledger",
        headers=headers,
    )
    assert res.status_code == 200, res.text
    return res.json()


def _win(gid: str) -> None:
    _put_game_one_center_from_a_solo(gid)
    asyncio.run(execute_adjudication(GAMES[gid]))
    assert GAMES[gid].winner == "FRANCE"


def test_stats_record_lifecycle_against_live_postgrest(live_postgrest):  # noqa: F811
    api: TestClient = live_postgrest["client"]
    pg_url: str = live_postgrest["postgrest_url"]
    svc: dict[str, str] = live_postgrest["service_headers"]
    anon: dict[str, str] = live_postgrest["anon_headers"]

    res = api.post("/api/games", json={"name": "Live Results", "creator_power": "FRANCE", **HOST})
    assert res.status_code == 200, res.text
    gid = res.json()["game_id"]
    live_postgrest["created_games"].append(gid)
    db_id = GAME_DB_IDS[gid]
    assert api.post(f"/api/games/{gid}/join", json={"power": "GERMANY", **BOB}).status_code == 200

    # 1. Winning writes one record with a row per power, readable only by the service role.
    _win(gid)
    with httpx.Client(timeout=10.0) as raw:
        [row] = _results(raw, pg_url, svc, db_id)
        assert (row["winner"], row["phase_count"]) == ("FRANCE", 1)
        assert row["record_version"] == RECORD_VERSION
        powers = raw.get(
            f"{pg_url}/game_power_results?result_id=eq.{row['id']}&select=power,outcome,seated",
            headers=svc,
        ).json()
        assert len(powers) == 7
        assert {p["power"]: p["outcome"] for p in powers}["FRANCE"] == "solo"

        denied = raw.get(f"{pg_url}/game_results?select=id", headers=anon)
        assert denied.status_code != 200 or denied.json() == []
        rpc = raw.post(
            f"{pg_url}/rpc/record_game_result",
            json={"p_game_id": db_id, "p_result": {}, "p_powers": []},
            headers=anon,
        )
        assert rpc.status_code in (401, 403, 404), rpc.text

    # 2. After a cold start the ledger is read back, not re-adjudicated.
    evict_game(gid)
    with patch.object(
        engine.stats, "adjudicate_turn", side_effect=AssertionError("re-adjudicated")
    ):
        stats = api.get(f"/api/history/stats?game_id={gid}")
    assert stats.status_code == 200, stats.text
    assert stats.json()["powers"]["GERMANY"]["player_name"] == BOB["display_name"]

    # 3. A rollback removes the record; winning again replaces it.
    rb = api.post(f"/api/admin/rollback?game_id={gid}", headers=_rollback_headers())
    assert rb.status_code == 200, rb.text
    with httpx.Client(timeout=10.0) as raw:
        assert _results(raw, pg_url, svc, db_id) == []
    asyncio.run(execute_adjudication(GAMES[gid]))
    with httpx.Client(timeout=10.0) as raw:
        [row] = _results(raw, pg_url, svc, db_id)

    # 4. Deleting the game keeps the record, detached from it.
    assert api.delete(f"/api/games/{gid}", headers=_rollback_headers()).status_code == 200
    live_postgrest["created_games"].remove(gid)
    with httpx.Client(timeout=10.0) as raw:
        kept = raw.get(f"{pg_url}/game_results?id=eq.{row['id']}&select=game_id", headers=svc)
        assert kept.json() == [{"game_id": None}]
        kept_powers = raw.get(
            f"{pg_url}/game_power_results?result_id=eq.{row['id']}&select=power", headers=svc
        ).json()
        assert len(kept_powers) == 7
        raw.delete(f"{pg_url}/game_results?id=eq.{row['id']}", headers=svc)
