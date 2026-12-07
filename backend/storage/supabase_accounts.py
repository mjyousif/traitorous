"""Supabase calls for deleting an account (#591): finding its games, forgetting it, removing it.

Deleting the Auth user cascades in the database (`profiles` is deleted; `game_participants`,
`multiplayer_games.host_user_id` and `map_packs.author_id` are set null), so the only calls the
backend makes are a read of the account's games, the `forget_account` RPC that removes the id
from stored admin logs, and the Auth admin delete itself.
"""

import time
from urllib.parse import quote

import httpx
from storage.supabase_codec import is_valid_uuid
from storage.supabase_http import (
    SupabaseUnavailable,
    _elapsed_ms,
    _execute_http,
    _execute_write_op,
    get_headers,
    get_supabase_url,
    is_persistence_enabled,
    logger,
)
from telemetry import record_supabase_query


async def load_account_game_ids(user_id: str, client: httpx.AsyncClient | None = None) -> set[str]:
    """Room codes of every saved game the account holds an active seat in or hosts.

    Raises `SupabaseUnavailable` when either read fails, so a failed read is never taken for an
    account with no games.
    """
    if not is_persistence_enabled() or not is_valid_uuid(user_id):
        return set()
    uid = quote(user_id, safe="")
    base = get_supabase_url()
    queries = (
        f"{base}/rest/v1/game_participants?user_id=eq.{uid}&left_at=is.null"
        "&select=multiplayer_games(room_code)",
        f"{base}/rest/v1/multiplayer_games?host_user_id=eq.{uid}&select=room_code",
    )
    codes: set[str] = set()
    start, status_code = time.perf_counter(), 0
    try:
        for url in queries:
            resp = await _execute_http("get", url, get_headers(), client=client)
            status_code = resp.status_code
            if resp.status_code != 200:
                raise SupabaseUnavailable(f"HTTP {resp.status_code} {resp.text}")
            rows = resp.json()
            if not isinstance(rows, list):
                raise SupabaseUnavailable(f"Unexpected response: {rows!r}")
            for row in rows:
                game = row.get("multiplayer_games", row) if isinstance(row, dict) else None
                code = game.get("room_code") if isinstance(game, dict) else None
                if code:
                    codes.add(str(code))
        record_supabase_query("load_account_games", "ok", status_code, _elapsed_ms(start))
        return codes
    except SupabaseUnavailable:
        record_supabase_query("load_account_games", "error", status_code, _elapsed_ms(start))
        raise
    except Exception as ex:
        record_supabase_query("load_account_games", "error", status_code, _elapsed_ms(start))
        logger.warning("Supabase exception loading an account's games: %s", ex)
        raise SupabaseUnavailable(str(ex)) from ex


async def forget_account_in_db(user_id: str, client: httpx.AsyncClient | None = None) -> bool:
    """Remove the account's id from every stored game's admin log (`public.forget_account`)."""
    if not is_persistence_enabled() or not is_valid_uuid(user_id):
        return True
    return await _execute_write_op(
        "forget_account",
        "post",
        f"{get_supabase_url()}/rest/v1/rpc/forget_account",
        get_headers(),
        (200, 204),
        "account scrub",
        client=client,
        json_payload={"p_user_id": user_id},
    )


async def delete_auth_user(user_id: str, client: httpx.AsyncClient | None = None) -> bool:
    """Delete the Supabase Auth user with the service role key. An already deleted one counts."""
    if not is_persistence_enabled() or not is_valid_uuid(user_id):
        return True
    return await _execute_write_op(
        "delete_auth_user",
        "delete",
        f"{get_supabase_url()}/auth/v1/admin/users/{quote(user_id, safe='')}",
        get_headers(),
        (200, 204, 404),
        "auth user delete",
        client=client,
    )
