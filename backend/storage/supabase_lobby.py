"""Targeted Supabase PostgREST queries for lobby board previews."""

import time
from collections.abc import Iterable
from typing import Any
from urllib.parse import quote

import httpx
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

_BOARD_PREVIEW_BATCH_SIZE = 50


async def load_board_previews_from_db(
    room_codes: Iterable[str],
    client: httpx.AsyncClient | None = None,
) -> dict[str, Any]:
    """Fetch `board_preview` JSON for specific room codes (used by `/api/games/mine`)."""
    if not is_persistence_enabled():
        return {}

    unique_codes: list[str] = []
    seen: set[str] = set()
    for code in room_codes:
        if code and code not in seen and is_valid_room_code(code):
            seen.add(code)
            unique_codes.append(code)

    if not unique_codes:
        return {}

    previews: dict[str, Any] = {}
    base_url = f"{get_supabase_url()}/rest/v1/multiplayer_games"
    headers = get_headers()

    for i in range(0, len(unique_codes), _BOARD_PREVIEW_BATCH_SIZE):
        chunk = unique_codes[i : i + _BOARD_PREVIEW_BATCH_SIZE]
        in_list = ",".join(quote(c, safe="") for c in chunk)
        url = f"{base_url}?room_code=in.({in_list})&select=room_code,board_preview"
        start, status_code = time.perf_counter(), 0
        try:
            resp = await _execute_http("get", url, headers, client=client)
            status_code = resp.status_code
            if resp.status_code != 200:
                record_supabase_query(
                    "load_board_previews", "error", status_code, _elapsed_ms(start)
                )
                logger.warning(
                    "Supabase board_previews read failed: HTTP %d %s",
                    resp.status_code,
                    resp.text,
                )
                continue
            rows = resp.json()
            if not isinstance(rows, list):
                record_supabase_query(
                    "load_board_previews", "error", status_code, _elapsed_ms(start)
                )
                logger.warning("Unexpected board_previews response: %r", rows)
                continue
            for row in rows:
                if not isinstance(row, dict):
                    continue
                room_code = row.get("room_code")
                preview = row.get("board_preview")
                if room_code and preview is not None:
                    previews[str(room_code)] = preview
            record_supabase_query("load_board_previews", "ok", status_code, _elapsed_ms(start))
        except Exception as ex:
            record_supabase_query("load_board_previews", "error", status_code, _elapsed_ms(start))
            logger.warning("Supabase exception loading board previews: %s", ex)
            continue

    return previews
