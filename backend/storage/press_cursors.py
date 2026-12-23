"""Per-seat, per-channel press read cursor persistence in `public.press_read_cursors`."""

import logging
from datetime import UTC, datetime
from typing import Any
from urllib.parse import quote

import httpx
from domain.board import PowerId, validate_power_id
from storage import supabase
from storage.press import _is_saved_game
from storage.supabase import SupabaseUnavailable

logger = logging.getLogger("diplomacy.server")

# In-memory read cursors: game_id -> power -> channel_key -> last_read_seq
GAME_PRESS_CURSORS: dict[str, dict[PowerId, dict[str, int]]] = {}
PRESS_CURSORS_UNSAVED: set[str] = set()

_CURSOR_SAVES_RUNNING: dict[str, bool] = {}
_PERSISTED_CURSORS: dict[str, dict[tuple[PowerId, str], int]] = {}


def clear_press_cursors(game_id: str) -> None:
    """Clear in-memory read cursors and persistence watermarks for `game_id`."""
    GAME_PRESS_CURSORS.pop(game_id, None)
    PRESS_CURSORS_UNSAVED.discard(game_id)
    _PERSISTED_CURSORS.pop(game_id, None)


def has_unsaved_press_cursors(game_id: str) -> bool:
    """True while memory holds cursor advances for `game_id` not yet stored in Supabase."""
    return game_id in PRESS_CURSORS_UNSAVED


async def load_press_cursors_from_db(
    game_id: str, client: httpx.AsyncClient | None = None
) -> dict[PowerId, dict[str, int]]:
    """Load saved press read cursors for `game_id`. Raise SupabaseUnavailable on read failure."""
    db_id = await supabase.resolve_game_db_id(game_id, client=client)
    if not db_id:
        return {}

    url = (
        f"{supabase.get_supabase_url()}/rest/v1/press_read_cursors"
        f"?game_id=eq.{quote(db_id, safe='')}"
        f"&select=power,channel_key,last_read_seq"
    )
    rows = await supabase._execute_read_list(
        "load_press_cursors",
        url,
        supabase.get_headers(),
        client=client,
    )

    cursors: dict[PowerId, dict[str, int]] = {}
    persisted: dict[tuple[PowerId, str], int] = {}
    for row in rows or []:
        try:
            power = validate_power_id(str(row["power"]))
            channel = str(row["channel_key"])
            seq = int(row["last_read_seq"])
            if not channel or seq < 0:
                continue
        except Exception as ex:
            logger.debug("Skipping unparseable press cursor row for %s: %s", game_id, ex)
            continue
        power_map = cursors.setdefault(power, {})
        power_map[channel] = max(power_map.get(channel, 0), seq)
        persisted[(power, channel)] = max(persisted.get((power, channel), 0), seq)

    if persisted:
        _PERSISTED_CURSORS[game_id] = persisted
    return cursors


async def save_press_cursors_to_db(
    game_id: str,
    cursors: dict[PowerId, dict[str, int]],
    client: httpx.AsyncClient | None = None,
) -> bool:
    """Incrementally upsert advanced read cursors to `public.press_read_cursors`."""
    try:
        db_id = await supabase.resolve_game_db_id(game_id, client=client)
    except SupabaseUnavailable:
        return False
    if not db_id:
        return False

    persisted = _PERSISTED_CURSORS.get(game_id, {})
    now_iso = datetime.now(UTC).isoformat()
    dirty_rows: list[dict[str, Any]] = []
    dirty_pairs: list[tuple[PowerId, str, int]] = []
    for power, channels in cursors.items():
        for channel, seq in channels.items():
            seq_int = int(seq)
            if seq_int > persisted.get((power, channel), 0):
                dirty_rows.append(
                    {
                        "game_id": db_id,
                        "power": power,
                        "channel_key": channel,
                        "last_read_seq": seq_int,
                        "updated_at": now_iso,
                    }
                )
                dirty_pairs.append((power, channel, seq_int))

    if not dirty_rows:
        return True

    headers = {**supabase.get_headers(), "Prefer": "resolution=merge-duplicates,return=minimal"}
    url = f"{supabase.get_supabase_url()}/rest/v1/press_read_cursors?on_conflict=game_id,power,channel_key"
    ok = await supabase._execute_write_op(
        "save_press_cursors",
        "post",
        url,
        headers,
        (200, 201, 204),
        f"press cursors save for '{game_id}'",
        client=client,
        json_payload=dirty_rows,
    )
    if not ok:
        return False
    cache = _PERSISTED_CURSORS.setdefault(game_id, {})
    for power, channel, seq_int in dirty_pairs:
        cache[(power, channel)] = max(cache.get((power, channel), 0), seq_int)
    return True


async def press_cursors_of(game_id: str) -> dict[PowerId, dict[str, int]]:
    """Return the live read-cursor map for `game_id`, lazy-loading from Supabase on first read."""
    if game_id not in GAME_PRESS_CURSORS:
        loaded = await load_press_cursors_from_db(game_id) if _is_saved_game(game_id) else {}
        existing = GAME_PRESS_CURSORS.setdefault(game_id, {})
        for power, channels in loaded.items():
            target = existing.setdefault(power, {})
            for channel, seq in channels.items():
                target[channel] = max(target.get(channel, 0), seq)
    return GAME_PRESS_CURSORS[game_id]


def cursors_for_power(game_id: str, power: PowerId) -> dict[str, int]:
    """Return a copy of `power`'s current per-channel read cursors for `game_id`."""
    return dict(GAME_PRESS_CURSORS.get(game_id, {}).get(power, {}))


def advance_press_cursor(game_id: str, power: PowerId, channel: str, seq: int) -> bool:
    """Monotonically advance `power`'s read cursor for `channel` to `seq`. Returns True if advanced."""
    if seq <= 0:
        return False
    by_power = GAME_PRESS_CURSORS.setdefault(game_id, {})
    by_channel = by_power.setdefault(power, {})
    if seq <= by_channel.get(channel, 0):
        return False
    by_channel[channel] = seq
    return True


async def reset_press_cursors_for_power(
    game_id: str,
    power: PowerId,
    client: httpx.AsyncClient | None = None,
) -> bool:
    """Clear `power`'s read cursors in memory and in Supabase so inherited press is unread."""
    by_power = GAME_PRESS_CURSORS.get(game_id)
    if by_power is not None:
        by_power.pop(power, None)
    persisted = _PERSISTED_CURSORS.get(game_id)
    if persisted is not None:
        for key in [k for k in persisted if k[0] == power]:
            del persisted[key]
    if not _is_saved_game(game_id):
        return True
    try:
        db_id = await supabase.resolve_game_db_id(game_id, client=client)
    except SupabaseUnavailable:
        return False
    if not db_id:
        return True
    url = (
        f"{supabase.get_supabase_url()}/rest/v1/press_read_cursors"
        f"?game_id=eq.{quote(db_id, safe='')}&power=eq.{quote(power, safe='')}"
    )
    return await supabase._execute_write_op(
        "reset_press_cursors",
        "delete",
        url,
        supabase.get_headers(),
        (200, 204),
        f"press_read_cursors reset for '{game_id}' ({power})",
        client=client,
    )


async def persist_press_cursors(game_id: str) -> None:
    """Save read cursors incrementally with per-game coalescing."""
    from storage.store import GAMES, PRIVATE_SANDBOXES, UNSAVED_GAMES, persist_game

    if not _is_saved_game(game_id) or game_id in PRIVATE_SANDBOXES or game_id not in GAMES:
        return
    PRESS_CURSORS_UNSAVED.add(game_id)
    if game_id in _CURSOR_SAVES_RUNNING:
        _CURSOR_SAVES_RUNNING[game_id] = True
        return

    saved = False
    try:
        repeat = True
        while repeat:
            _CURSOR_SAVES_RUNNING[game_id] = False
            if game_id in UNSAVED_GAMES:
                await persist_game(game_id)
            cursors = GAME_PRESS_CURSORS.get(game_id)
            if cursors is None:
                return
            snapshot = {power: dict(ch_map) for power, ch_map in cursors.items()}
            saved = await save_press_cursors_to_db(game_id, snapshot)
            repeat = _CURSOR_SAVES_RUNNING[game_id]
    finally:
        _CURSOR_SAVES_RUNNING.pop(game_id, None)
    if saved:
        PRESS_CURSORS_UNSAVED.discard(game_id)
