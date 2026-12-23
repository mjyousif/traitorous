"""Targeted Supabase PostgREST queries for global search and user profile game discovery."""

from urllib.parse import quote

import httpx
from domain.game_state import MultiplayerGameSummary
from storage.supabase import GAME_DB_IDS, LOBBY_COLUMNS
from storage.supabase_codec import build_summary_from_row, is_valid_uuid
from storage.supabase_http import (
    _execute_read_list,
    escape_ilike,
    get_headers,
    get_supabase_url,
    is_persistence_enabled,
    is_valid_room_code,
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

    escaped = escape_ilike(clean_q, strip_or_delimiters=True)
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
    rows = await _execute_read_list(
        "search_games",
        url,
        get_headers(),
        client=client,
        label="game search",
    )
    out: dict[str, MultiplayerGameSummary] = {}
    for row in rows or []:
        room_code = row.get("room_code")
        if not room_code:
            continue
        summary = build_summary_from_row(row)
        if summary is not None:
            out[room_code] = summary
    return out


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
    rows = await _execute_read_list(
        "load_user_games",
        url,
        get_headers(),
        client=client,
        label=f"user games read ({user_id})",
    )
    codes: list[str] = []
    for r in rows or []:
        mg = r.get("multiplayer_games") if isinstance(r, dict) else None
        if isinstance(mg, dict) and mg.get("room_code"):
            codes.append(str(mg["room_code"]))
    return codes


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
        rows = await _execute_read_list(
            "load_user_game_summaries",
            url,
            headers,
            client=client,
            label="summaries batch read",
        )
        for row in rows or []:
            room_code = row.get("room_code")
            if not room_code:
                continue
            if row.get("id"):
                GAME_DB_IDS[str(room_code)] = str(row["id"])
            summary = build_summary_from_row(row)
            if summary is not None:
                out[str(room_code)] = summary

    return out
