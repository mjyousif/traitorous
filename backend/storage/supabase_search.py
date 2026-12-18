"""Targeted Supabase PostgREST queries for global search and user profile game discovery."""

import time
from urllib.parse import quote

import httpx
from domain.game_state import MultiplayerGameSummary
from storage.supabase import GAME_DB_IDS, LOBBY_COLUMNS
from storage.supabase_codec import build_summary_from_row, is_valid_uuid
from storage.supabase_http import (
    SupabaseUnavailable,
    _elapsed_ms,
    _execute_http,
    get_headers,
    get_supabase_url,
    is_persistence_enabled,
    is_valid_room_code,
    logger,
)
from telemetry import record_supabase_query


def _escape_ilike(value: str) -> str:
    return (
        value.replace("\\", "\\\\")
        .replace("%", "\\%")
        .replace("_", "\\_")
        .replace("*", "")
        .replace("(", "")
        .replace(")", "")
        .replace(",", "")
        .replace('"', "")
    )


async def search_games_in_db(
    query: str,
    *,
    limit: int = 20,
    client: httpx.AsyncClient | None = None,
) -> dict[str, MultiplayerGameSummary]:
    """Query `public.multiplayer_games` by trigram name match or exact `room_code`."""
    clean_q = query.strip()
    if not is_persistence_enabled() or not clean_q:
        return {}

    escaped = _escape_ilike(clean_q)
    safe_limit = max(1, min(int(limit), 50))
    or_clauses: list[str] = []
    if is_valid_room_code(clean_q):
        or_clauses.append(f"room_code.eq.{clean_q}")
    if escaped:
        or_clauses.append(f"name.ilike.*{escaped}*")
    if not or_clauses:
        return {}
    or_expr = f"({','.join(or_clauses)})"

    url = (
        f"{get_supabase_url()}/rest/v1/multiplayer_games"
        f"?game_type=in.(PUBLIC,PRIVATE)"
        f"&or={quote(or_expr, safe='(),.*')}"
        f"&select={LOBBY_COLUMNS}&game_participants.or=(left_at.is.null,surrendered.eq.true)"
        f"&limit={safe_limit}"
    )
    start = time.perf_counter()
    try:
        resp = await _execute_http("get", url, get_headers(), client=client)
        if resp.status_code != 200:
            record_supabase_query("search_games", "error", resp.status_code, _elapsed_ms(start))
            logger.warning("Supabase game search failed: HTTP %d %s", resp.status_code, resp.text)
            raise SupabaseUnavailable(f"HTTP {resp.status_code} {resp.text}")
        rows = resp.json()
        if not isinstance(rows, list):
            record_supabase_query("search_games", "error", resp.status_code, _elapsed_ms(start))
            raise SupabaseUnavailable(f"Unexpected response: {rows!r}")
        out: dict[str, MultiplayerGameSummary] = {}
        for row in rows:
            room_code = row.get("room_code")
            if not room_code:
                continue
            summary = build_summary_from_row(row)
            if summary is not None:
                out[room_code] = summary
        record_supabase_query("search_games", "ok", resp.status_code, _elapsed_ms(start))
        return out
    except SupabaseUnavailable:
        raise
    except Exception as ex:
        record_supabase_query("search_games", "error", 0, _elapsed_ms(start))
        logger.warning("Supabase exception searching games: %s", ex)
        raise SupabaseUnavailable(str(ex)) from ex


async def load_user_game_ids_from_db(
    user_id: str,
    *,
    client: httpx.AsyncClient | None = None,
) -> list[str]:
    """Return room_codes of all multiplayer games `user_id` participates in (using composite index)."""
    if not is_persistence_enabled() or not is_valid_uuid(user_id):
        return []
    url = (
        f"{get_supabase_url()}/rest/v1/game_participants"
        f"?user_id=eq.{quote(user_id, safe='')}"
        f"&or=(left_at.is.null,surrendered.eq.true)"
        f"&select=multiplayer_games(room_code)"
    )
    start = time.perf_counter()
    try:
        resp = await _execute_http("get", url, get_headers(), client=client)
        if resp.status_code != 200:
            record_supabase_query("load_user_games", "error", resp.status_code, _elapsed_ms(start))
            logger.warning(
                "Supabase user games read failed (%s): HTTP %d %s",
                user_id,
                resp.status_code,
                resp.text,
            )
            raise SupabaseUnavailable(f"HTTP {resp.status_code} {resp.text}")
        rows = resp.json()
        if not isinstance(rows, list):
            record_supabase_query("load_user_games", "error", resp.status_code, _elapsed_ms(start))
            raise SupabaseUnavailable(f"Unexpected response: {rows!r}")
        codes: list[str] = []
        for r in rows:
            mg = r.get("multiplayer_games") if isinstance(r, dict) else None
            if isinstance(mg, dict) and mg.get("room_code"):
                codes.append(str(mg["room_code"]))
        record_supabase_query("load_user_games", "ok", resp.status_code, _elapsed_ms(start))
        return codes
    except SupabaseUnavailable:
        raise
    except Exception as ex:
        record_supabase_query("load_user_games", "error", 0, _elapsed_ms(start))
        logger.warning("Supabase exception loading user games for '%s': %s", user_id, ex)
        raise SupabaseUnavailable(str(ex)) from ex


_SUMMARY_BATCH_CHUNK = 100


async def load_summaries_by_room_codes_from_db(
    room_codes: list[str],
    *,
    client: httpx.AsyncClient | None = None,
) -> dict[str, MultiplayerGameSummary]:
    """Batch-fetch lightweight `LOBBY_COLUMNS` summaries for `room_codes` without `game_state`."""
    if not is_persistence_enabled():
        return {}
    valid = [code for code in dict.fromkeys(room_codes) if is_valid_room_code(code)]
    if not valid:
        return {}

    out: dict[str, MultiplayerGameSummary] = {}
    headers = get_headers()
    base_url = get_supabase_url()

    for i in range(0, len(valid), _SUMMARY_BATCH_CHUNK):
        chunk = valid[i : i + _SUMMARY_BATCH_CHUNK]
        joined = ",".join(quote(c, safe="") for c in chunk)
        url = (
            f"{base_url}/rest/v1/multiplayer_games"
            f"?room_code=in.({joined})"
            f"&select={LOBBY_COLUMNS}&game_participants.or=(left_at.is.null,surrendered.eq.true)"
        )
        start = time.perf_counter()
        try:
            resp = await _execute_http("get", url, headers, client=client)
            if resp.status_code != 200:
                record_supabase_query(
                    "load_user_game_summaries", "error", resp.status_code, _elapsed_ms(start)
                )
                logger.warning(
                    "Supabase summaries batch read failed: HTTP %d %s",
                    resp.status_code,
                    resp.text,
                )
                raise SupabaseUnavailable(f"HTTP {resp.status_code} {resp.text}")
            rows = resp.json()
            if not isinstance(rows, list):
                record_supabase_query(
                    "load_user_game_summaries", "error", resp.status_code, _elapsed_ms(start)
                )
                raise SupabaseUnavailable(f"Unexpected response: {rows!r}")
            for row in rows:
                room_code = row.get("room_code")
                if not room_code:
                    continue
                if row.get("id"):
                    GAME_DB_IDS[str(room_code)] = str(row["id"])
                summary = build_summary_from_row(row)
                if summary is not None:
                    out[str(room_code)] = summary
            record_supabase_query(
                "load_user_game_summaries", "ok", resp.status_code, _elapsed_ms(start)
            )
        except SupabaseUnavailable:
            raise
        except Exception as ex:
            record_supabase_query("load_user_game_summaries", "error", 0, _elapsed_ms(start))
            logger.warning("Supabase exception loading summaries batch: %s", ex)
            raise SupabaseUnavailable(str(ex)) from ex

    return out
