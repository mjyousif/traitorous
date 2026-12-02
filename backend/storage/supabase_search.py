"""Targeted Supabase PostgREST queries for global search and user profile game discovery."""

import time
from urllib.parse import quote

import httpx
from domain.game_state import MultiplayerGameSummary
from domain.ids import DEFAULT_GAME_ID
from storage.supabase import LOBBY_COLUMNS
from storage.supabase_codec import build_summary_from_row, is_valid_uuid
from storage.supabase_http import (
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
        f"&select={LOBBY_COLUMNS}&game_participants.left_at=is.null"
        f"&limit={safe_limit}"
    )
    start = time.perf_counter()
    try:
        resp = await _execute_http("get", url, get_headers(), client=client)
        if resp.status_code != 200:
            record_supabase_query("search_games", "error", resp.status_code, _elapsed_ms(start))
            return {}
        rows = resp.json()
        if not isinstance(rows, list):
            record_supabase_query("search_games", "error", resp.status_code, _elapsed_ms(start))
            return {}
        out: dict[str, MultiplayerGameSummary] = {}
        for row in rows:
            room_code = row.get("room_code")
            if not room_code or room_code == DEFAULT_GAME_ID:
                continue
            summary = build_summary_from_row(row)
            if summary is not None:
                out[room_code] = summary
        record_supabase_query("search_games", "ok", resp.status_code, _elapsed_ms(start))
        return out
    except Exception as ex:
        record_supabase_query("search_games", "error", 0, _elapsed_ms(start))
        logger.warning("Supabase exception searching games: %s", ex)
        return {}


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
        f"&left_at=is.null"
        f"&select=multiplayer_games(room_code)"
    )
    start = time.perf_counter()
    try:
        resp = await _execute_http("get", url, get_headers(), client=client)
        if resp.status_code != 200:
            record_supabase_query("load_user_games", "error", resp.status_code, _elapsed_ms(start))
            return []
        rows = resp.json()
        if not isinstance(rows, list):
            record_supabase_query("load_user_games", "error", resp.status_code, _elapsed_ms(start))
            return []
        codes: list[str] = []
        for r in rows:
            mg = r.get("multiplayer_games") if isinstance(r, dict) else None
            if isinstance(mg, dict) and mg.get("room_code"):
                codes.append(str(mg["room_code"]))
        record_supabase_query("load_user_games", "ok", resp.status_code, _elapsed_ms(start))
        return codes
    except Exception as ex:
        record_supabase_query("load_user_games", "error", 0, _elapsed_ms(start))
        logger.warning("Supabase exception loading user games for '%s': %s", user_id, ex)
        return []
