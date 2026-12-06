"""A finished game's statistics record (`public.game_results` / `game_power_results`).

A record is written once, when a game is won, and removed whenever the game loses its winner.
Changes queue in memory (`PENDING_RESULTS`) and `persist_game` flushes them after the game row,
so the record's foreign key always finds its game. With persistence off, `RESULTS_BY_GAME` is
the store. `RESULTS_GENERATION` goes up on every change, so a cache built from the records can
tell when it is stale.

Records outlive their game: deleting a game sets the row's `game_id` to NULL and keeps it.
"""

import logging
import time
from dataclasses import dataclass
from typing import Any
from urllib.parse import quote

import httpx
from domain.board import PowerId
from domain.game_record import RECORD_VERSION, GameRecord, PowerLine
from domain.global_stats import GlobalSums
from domain.stats import CampaignStatsResponse
from engine.game_record import MATCH_PREFIX
from storage import supabase
from storage.supabase_codec import is_valid_uuid
from storage.supabase_http import (
    SupabaseUnavailable,
    _elapsed_ms,
    _execute_http,
    _execute_write_op,
    get_headers,
    get_supabase_url,
    is_persistence_enabled,
    is_valid_room_code,
)
from telemetry import record_supabase_query

logger = logging.getLogger("diplomacy.database")

# Writes not yet in Supabase: a record to store, or None to delete the game's record.
PENDING_RESULTS: dict[str, GameRecord | None] = {}
# The records themselves while persistence is off, keyed by game.
RESULTS_BY_GAME: dict[str, GameRecord] = {}
# Records whose game was deleted while persistence is off (the database keeps them too).
DETACHED_RESULTS: list[GameRecord] = []
RESULTS_GENERATION = 0

_MISSING = object()
# Game row ids per `load_power_lines` request, so its URL stays short.
_POWER_LINES_CHUNK = 100
_POWER_LINE_COLUMNS = ",".join(PowerLine.model_fields)


@dataclass(frozen=True)
class StoredLedger:
    """What `/api/history/stats` needs from a stored record."""

    phase_count: int
    winner: PowerId | None
    record_version: int
    ledger: CampaignStatsResponse

    def is_fresh(self, phase_count: int, winner: PowerId | None) -> bool:
        """Whether this record still describes the game: same phases, same winner, and built by
        the current record code."""
        return (self.phase_count, self.winner, self.record_version) == (
            phase_count,
            winner,
            RECORD_VERSION,
        )


def _bump_generation() -> None:
    global RESULTS_GENERATION
    RESULTS_GENERATION += 1


def _uses_db(game_id: str) -> bool:
    return (
        is_persistence_enabled()
        and game_id.startswith(MATCH_PREFIX)
        and is_valid_room_code(game_id)
    )


def _from_record(record: GameRecord) -> StoredLedger:
    return StoredLedger(
        phase_count=record.phase_count,
        winner=record.winner,
        record_version=record.record_version,
        ledger=record.ledger,
    )


def mark_result(game_id: str, record: GameRecord) -> None:
    """Store `record` as the game's statistics record, replacing any earlier one."""
    if _uses_db(game_id):
        PENDING_RESULTS[game_id] = record
    else:
        RESULTS_BY_GAME[game_id] = record
    _bump_generation()


def mark_result_removed(game_id: str) -> None:
    """The game lost its winner: its record, if any, no longer counts."""
    if not game_id.startswith(MATCH_PREFIX):
        return
    if _uses_db(game_id):
        PENDING_RESULTS[game_id] = None
    else:
        RESULTS_BY_GAME.pop(game_id, None)
    _bump_generation()


def has_pending_result(game_id: str) -> bool:
    """True while a record write or removal for the game has not reached Supabase."""
    return game_id in PENDING_RESULTS


def forget_game_result(game_id: str) -> None:
    """The game is being deleted. Its record stays, detached from it, as `on delete set null`
    keeps it in the database; any write still queued is dropped."""
    PENDING_RESULTS.pop(game_id, None)
    record = RESULTS_BY_GAME.pop(game_id, None)
    if record is not None:
        DETACHED_RESULTS.append(record)
    _bump_generation()


async def stored_ledger(game_id: str) -> StoredLedger | None:
    """The game's recorded ledger, wherever it currently is. Raises `SupabaseUnavailable` when
    the database cannot say."""
    pending = PENDING_RESULTS.get(game_id, _MISSING)
    if pending is None:
        return None
    if isinstance(pending, GameRecord):
        return _from_record(pending)
    if not _uses_db(game_id):
        record = RESULTS_BY_GAME.get(game_id)
        return _from_record(record) if record is not None else None
    return await load_result_ledger(game_id)


async def flush_result_mutation(game_id: str, client: httpx.AsyncClient | None = None) -> bool:
    """Write the game's queued record or removal. True once nothing is left queued."""
    pending = PENDING_RESULTS.get(game_id, _MISSING)
    if pending is _MISSING:
        return True
    if not _uses_db(game_id):
        PENDING_RESULTS.pop(game_id, None)
        return True
    if isinstance(pending, GameRecord):
        ok = await record_result_in_db(game_id, pending, client=client)
    else:
        ok = await delete_result_from_db(game_id, client=client)
    if not ok:
        return False
    if PENDING_RESULTS.get(game_id, _MISSING) is pending:
        PENDING_RESULTS.pop(game_id, None)
    _bump_generation()
    return not has_pending_result(game_id)


def result_payload(record: GameRecord) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """The `record_game_result` arguments for a record: the game row and its power rows."""
    return (
        record.model_dump(mode="json", exclude={"powers"}),
        [p.model_dump(mode="json") for p in record.powers],
    )


async def _db_id(game_id: str, db_id: str | None, client: httpx.AsyncClient | None) -> str | None:
    """The game's row id, or None when it has none or Supabase cannot say."""
    if db_id:
        return db_id
    try:
        return await supabase.resolve_game_db_id(game_id, client=client)
    except SupabaseUnavailable as ex:
        logger.warning("Could not look up '%s' to write its stats record: %s", game_id, ex)
        return None


async def record_result_in_db(
    game_id: str,
    record: GameRecord,
    *,
    db_id: str | None = None,
    client: httpx.AsyncClient | None = None,
) -> bool:
    """Replace the game's stored record with `record` in one transaction (RPC)."""
    resolved_id = await _db_id(game_id, db_id, client)
    if not resolved_id:
        return False
    result, powers = result_payload(record)
    return await _execute_write_op(
        "record_game_result",
        "post",
        f"{get_supabase_url()}/rest/v1/rpc/record_game_result",
        get_headers(),
        (200, 204),
        f"stats record for '{game_id}'",
        client=client,
        json_payload={"p_game_id": resolved_id, "p_result": result, "p_powers": powers},
    )


async def delete_result_from_db(
    game_id: str,
    *,
    db_id: str | None = None,
    client: httpx.AsyncClient | None = None,
) -> bool:
    """Delete the game's stored record (its power rows cascade)."""
    if not db_id:
        try:
            db_id = await supabase.resolve_game_db_id(game_id, client=client)
        except SupabaseUnavailable:
            return False
        if not db_id:
            return True  # No saved game, so no record hangs off it.
    url = f"{get_supabase_url()}/rest/v1/game_results?game_id=eq.{quote(db_id, safe='')}"
    return await _execute_write_op(
        "delete_game_result",
        "delete",
        url,
        get_headers(),
        (200, 204),
        f"delete stats record for '{game_id}'",
        client=client,
    )


async def load_result_ledger(
    game_id: str,
    *,
    db_id: str | None = None,
    client: httpx.AsyncClient | None = None,
) -> StoredLedger | None:
    """Read the game's stored ledger and what it was built from; None when it has none."""
    resolved_id = db_id or await supabase.resolve_game_db_id(game_id, client=client)
    if not resolved_id:
        return None
    url = (
        f"{get_supabase_url()}/rest/v1/game_results"
        f"?game_id=eq.{quote(resolved_id, safe='')}"
        f"&select=phase_count,winner,record_version,ledger"
    )
    start, status_code = time.perf_counter(), 0
    try:
        resp = await _execute_http("get", url, get_headers(), client=client)
        status_code = resp.status_code
        if resp.status_code != 200:
            raise SupabaseUnavailable(f"HTTP {resp.status_code} {resp.text}")
        rows = resp.json()
        if not isinstance(rows, list):
            raise SupabaseUnavailable(f"Unexpected response: {rows!r}")
        if not rows:
            record_supabase_query(
                "load_result_ledger", "not_found", status_code, _elapsed_ms(start)
            )
            return None
        row = rows[0]
        stored = StoredLedger(
            phase_count=int(row["phase_count"]),
            winner=row.get("winner"),
            record_version=int(row["record_version"]),
            ledger=CampaignStatsResponse.model_validate(row["ledger"]),
        )
        record_supabase_query("load_result_ledger", "ok", status_code, _elapsed_ms(start))
        return stored
    except Exception as ex:
        record_supabase_query("load_result_ledger", "error", status_code, _elapsed_ms(start))
        raise SupabaseUnavailable(str(ex)) from ex


async def load_result_index(
    client: httpx.AsyncClient | None = None,
) -> dict[str, tuple[int, PowerId | None, int]]:
    """Every stored record still attached to a game: game row id -> (phase_count, winner,
    record_version). Used by the backfill to find missing and stale records."""
    url = (
        f"{get_supabase_url()}/rest/v1/game_results"
        f"?game_id=not.is.null&select=game_id,phase_count,winner,record_version"
    )
    resp = await _execute_http("get", url, get_headers(), client=client)
    if resp.status_code != 200:
        raise SupabaseUnavailable(f"HTTP {resp.status_code} {resp.text}")
    return {
        str(r["game_id"]): (int(r["phase_count"]), r.get("winner"), int(r["record_version"]))
        for r in resp.json()
    }


def local_records() -> list[GameRecord]:
    """Every record held in memory while persistence is off, deleted games' included."""
    return [*RESULTS_BY_GAME.values(), *DETACHED_RESULTS]


async def load_global_sums(map_id: str, client: httpx.AsyncClient | None = None) -> GlobalSums:
    """The raw sums over every stored record on `map_id` (`global_game_stats`). Raises
    `SupabaseUnavailable` when the database cannot say."""
    url = f"{get_supabase_url()}/rest/v1/rpc/global_game_stats"
    start, status_code = time.perf_counter(), 0
    try:
        resp = await _execute_http(
            "post", url, get_headers(), json_payload={"p_map_id": map_id}, client=client
        )
        status_code = resp.status_code
        if resp.status_code != 200:
            raise SupabaseUnavailable(f"HTTP {resp.status_code} {resp.text}")
        sums = GlobalSums.model_validate(resp.json() or {})
        record_supabase_query("global_game_stats", "ok", status_code, _elapsed_ms(start))
        return sums
    except Exception as ex:
        record_supabase_query("global_game_stats", "error", status_code, _elapsed_ms(start))
        raise SupabaseUnavailable(str(ex)) from ex


def _lines_of(record: GameRecord) -> dict[PowerId, PowerLine]:
    return {p.power: PowerLine.of(p) for p in record.powers}


async def load_power_lines(
    db_ids: list[str], client: httpx.AsyncClient | None = None
) -> dict[str, dict[PowerId, PowerLine]]:
    """The career-stats lines of every stored record on the given game rows: game row id ->
    power -> line. A game with no record is left out. One request per `_POWER_LINES_CHUNK` ids;
    raises `SupabaseUnavailable` when the database cannot say."""
    ids = sorted({i for i in db_ids if is_valid_uuid(i)})
    found: dict[str, dict[PowerId, PowerLine]] = {}
    for at in range(0, len(ids), _POWER_LINES_CHUNK):
        chunk = ",".join(ids[at : at + _POWER_LINES_CHUNK])
        url = (
            f"{get_supabase_url()}/rest/v1/game_results"
            f"?game_id=in.({chunk})"
            f"&select=game_id,game_power_results!inner({_POWER_LINE_COLUMNS})"
        )
        start, status_code = time.perf_counter(), 0
        try:
            resp = await _execute_http("get", url, get_headers(), client=client)
            status_code = resp.status_code
            if resp.status_code != 200:
                raise SupabaseUnavailable(f"HTTP {resp.status_code} {resp.text}")
            rows = resp.json()
            if not isinstance(rows, list):
                raise SupabaseUnavailable(f"Unexpected response: {rows!r}")
            for row in rows:
                lines = [PowerLine.model_validate(p) for p in row["game_power_results"]]
                found[str(row["game_id"])] = {line.power: line for line in lines}
            record_supabase_query("load_power_lines", "ok", status_code, _elapsed_ms(start))
        except Exception as ex:
            record_supabase_query("load_power_lines", "error", status_code, _elapsed_ms(start))
            raise SupabaseUnavailable(str(ex)) from ex
    return found


async def stored_power_lines(
    game_ids: list[str], client: httpx.AsyncClient | None = None
) -> dict[str, dict[PowerId, PowerLine]]:
    """The career-stats lines of each game's record, wherever it currently is (queued, in
    memory, or in Supabase, read with one `load_power_lines` call). A game with no record is
    left out. Raises `SupabaseUnavailable` when the database cannot say."""
    found: dict[str, dict[PowerId, PowerLine]] = {}
    by_db_id: dict[str, str] = {}
    for gid in game_ids:
        pending = PENDING_RESULTS.get(gid, _MISSING)
        if pending is None:
            continue
        if isinstance(pending, GameRecord):
            found[gid] = _lines_of(pending)
        elif not _uses_db(gid):
            record = RESULTS_BY_GAME.get(gid)
            if record is not None:
                found[gid] = _lines_of(record)
        elif db_id := await supabase.resolve_game_db_id(gid, client=client):
            by_db_id[db_id] = gid
    if by_db_id:
        for db_id, lines in (await load_power_lines(list(by_db_id), client=client)).items():
            if db_id in by_db_id:
                found[by_db_id[db_id]] = lines
    return found
