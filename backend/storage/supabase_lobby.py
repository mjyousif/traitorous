"""Targeted Supabase PostgREST queries for lobby board previews."""

from collections.abc import Iterable
from typing import Any

import httpx
from storage.postgrest import chunked_read_in
from storage.supabase_http import is_valid_room_code

_BOARD_PREVIEW_BATCH_SIZE = 50


async def load_board_previews_from_db(
    room_codes: Iterable[str],
    client: httpx.AsyncClient | None = None,
) -> dict[str, Any]:
    """Fetch `board_preview` JSON for specific room codes (used by `/api/games/mine`)."""
    rows = await chunked_read_in(
        "load_board_previews",
        "multiplayer_games",
        "room_code",
        room_codes,
        select="room_code,board_preview",
        validator=is_valid_room_code,
        chunk_size=_BOARD_PREVIEW_BATCH_SIZE,
        raise_on_error=False,
        skip_failed_chunks=True,
        label="board_previews read",
        client=client,
    )
    previews: dict[str, Any] = {}
    for row in rows or []:
        if not isinstance(row, dict):
            continue
        room_code = row.get("room_code")
        preview = row.get("board_preview")
        if room_code and preview is not None:
            previews[str(room_code)] = preview
    return previews
