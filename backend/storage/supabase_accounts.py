"""Supabase calls for deleting an account (#591): finding its games, forgetting it, removing it;
and reading its Auth record for the player's own data export (#693).

Deleting the Auth user cascades in the database (`profiles` is deleted; `game_participants`,
`multiplayer_games.host_user_id` and `map_packs.author_id` are set null), so the only calls the
backend makes are a read of the account's games, the `forget_account` RPC that removes the id
from stored admin logs, and the Auth admin delete itself.
"""

import time
from collections.abc import Callable
from typing import Any
from urllib.parse import quote

import httpx
from storage.supabase_codec import is_valid_uuid
from storage.supabase_http import (
    SupabaseRateLimited,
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


async def _resolve_email_for_username(
    username: str, client: httpx.AsyncClient | None = None
) -> str | None:
    """Resolve a public display name to its private auth email strictly on the server."""
    clean = " ".join((username or "").split())
    if not clean or "@" in clean:
        return None
    base = get_supabase_url()
    prof_url = (
        f"{base}/rest/v1/profiles"
        f"?display_name=ilike.{quote(clean, safe='')}&select=id,display_name&limit=10"
    )
    prof_resp = await _execute_http("get", prof_url, get_headers(), client=client)
    if prof_resp.status_code != 200:
        raise SupabaseUnavailable(f"HTTP {prof_resp.status_code} {prof_resp.text}")
    rows = prof_resp.json()
    if not isinstance(rows, list):
        raise SupabaseUnavailable(f"Unexpected response: {rows!r}")
    matched_id = next(
        (
            str(r["id"])
            for r in rows
            if isinstance(r, dict)
            and r.get("id")
            and str(r.get("display_name") or "").strip().lower() == clean.lower()
        ),
        None,
    )
    if not matched_id or not is_valid_uuid(matched_id):
        return None

    user_url = f"{base}/auth/v1/admin/users/{quote(matched_id, safe='')}"
    user_resp = await _execute_http("get", user_url, get_headers(), client=client)
    if user_resp.status_code == 404:
        return None
    if user_resp.status_code != 200:
        raise SupabaseUnavailable(f"HTTP {user_resp.status_code} {user_resp.text}")
    user_obj = user_resp.json()
    if not isinstance(user_obj, dict):
        raise SupabaseUnavailable(f"Unexpected response: {user_obj!r}")
    raw_email = user_obj.get("email")
    return (
        str(raw_email).strip().lower() if isinstance(raw_email, str) and raw_email.strip() else None
    )


async def _send_identifier_auth_email(
    identifier: str,
    endpoint: str,
    redirect_to: str | None,
    telemetry_op: str,
    log_label: str,
    build_payload: Callable[[str, bool], dict[str, Any]],
    client: httpx.AsyncClient | None = None,
) -> None:
    """Resolve an email or username server-side and POST a Supabase Auth email action."""
    clean = " ".join((identifier or "").split())
    if not clean or not is_persistence_enabled():
        return

    base = get_supabase_url()
    start, status_code = time.perf_counter(), 0
    try:
        is_email = "@" in clean
        email = clean.lower() if is_email else await _resolve_email_for_username(clean, client)
        if not email:
            record_supabase_query(telemetry_op, "ok", 200, _elapsed_ms(start))
            return

        url = f"{base}{endpoint}"
        if redirect_to and redirect_to.startswith(("http://", "https://")):
            url = f"{url}?redirect_to={quote(redirect_to, safe='')}"
        resp = await _execute_http(
            "post",
            url,
            get_headers(),
            json_payload=build_payload(email, is_email),
            client=client,
        )
        status_code = resp.status_code
        if resp.status_code == 429:
            raise SupabaseRateLimited(f"HTTP 429 {resp.text}")
        if resp.status_code not in (200, 204):
            raise SupabaseUnavailable(f"HTTP {resp.status_code} {resp.text}")
        record_supabase_query(telemetry_op, "ok", status_code, _elapsed_ms(start))
    except SupabaseUnavailable:
        record_supabase_query(telemetry_op, "error", status_code, _elapsed_ms(start))
        raise
    except Exception as ex:
        record_supabase_query(telemetry_op, "error", status_code, _elapsed_ms(start))
        logger.warning("Supabase exception %s: %s", log_label, ex)
        raise SupabaseUnavailable(str(ex)) from ex


async def send_magic_link_for_identifier(
    identifier: str,
    redirect_to: str | None = None,
    client: httpx.AsyncClient | None = None,
) -> None:
    """Send a Supabase OTP magic link for an email or username without returning the email."""
    await _send_identifier_auth_email(
        identifier,
        "/auth/v1/otp",
        redirect_to,
        "magic_link_identifier",
        "sending identifier magic link",
        lambda email, is_email: {"email": email, "create_user": is_email},
        client=client,
    )


async def send_password_reset_for_identifier(
    identifier: str,
    redirect_to: str | None = None,
    client: httpx.AsyncClient | None = None,
) -> None:
    """Send a Supabase password recovery email for an email or username without returning the email."""
    await _send_identifier_auth_email(
        identifier,
        "/auth/v1/recover",
        redirect_to,
        "password_reset_identifier",
        "sending identifier password reset",
        lambda email, _is_email: {"email": email},
        client=client,
    )


async def sign_in_with_identifier(
    identifier: str, password: str, client: httpx.AsyncClient | None = None
) -> tuple[str, str] | None:
    """Authenticate by email or username via Supabase Auth; return (access_token, refresh_token) or None."""
    clean = " ".join((identifier or "").split())
    if not clean or not password or not is_persistence_enabled():
        return None

    base = get_supabase_url()
    start, status_code = time.perf_counter(), 0
    try:
        email = clean.lower() if "@" in clean else await _resolve_email_for_username(clean, client)
        if not email:
            record_supabase_query("login_identifier", "ok", 200, _elapsed_ms(start))
            return None

        token_url = f"{base}/auth/v1/token?grant_type=password"
        resp = await _execute_http(
            "post",
            token_url,
            get_headers(),
            json_payload={"email": email, "password": password},
            client=client,
        )
        status_code = resp.status_code
        if resp.status_code in (400, 401, 422):
            record_supabase_query("login_identifier", "ok", status_code, _elapsed_ms(start))
            return None
        if resp.status_code != 200:
            raise SupabaseUnavailable(f"HTTP {resp.status_code} {resp.text}")
        data = resp.json()
        access_token = data.get("access_token") if isinstance(data, dict) else None
        refresh_token = data.get("refresh_token") if isinstance(data, dict) else None
        if not isinstance(access_token, str) or not isinstance(refresh_token, str):
            raise SupabaseUnavailable(f"Unexpected token response: {data!r}")
        record_supabase_query("login_identifier", "ok", status_code, _elapsed_ms(start))
        return access_token, refresh_token
    except SupabaseUnavailable:
        record_supabase_query("login_identifier", "error", status_code, _elapsed_ms(start))
        raise
    except Exception as ex:
        record_supabase_query("login_identifier", "error", status_code, _elapsed_ms(start))
        logger.warning("Supabase exception during identifier login: %s", ex)
        raise SupabaseUnavailable(str(ex)) from ex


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


async def load_auth_user(user_id: str, client: httpx.AsyncClient | None = None) -> dict[str, Any]:
    """The account's Supabase Auth record, for the player's own data export (#693).

    Empty when persistence is off or `user_id` names no account. Raises `SupabaseUnavailable` on a
    failed read, so an export never goes out without the account it belongs to.
    """
    if not is_persistence_enabled() or not is_valid_uuid(user_id):
        return {}
    start, status_code = time.perf_counter(), 0
    try:
        resp = await _execute_http(
            "get",
            f"{get_supabase_url()}/auth/v1/admin/users/{quote(user_id, safe='')}",
            get_headers(),
            client=client,
        )
        status_code = resp.status_code
        if status_code != 200:
            raise SupabaseUnavailable(f"HTTP {status_code}")
        user = resp.json()
        if not isinstance(user, dict):
            raise SupabaseUnavailable("Unexpected auth user response")
        record_supabase_query("load_auth_user", "ok", status_code, _elapsed_ms(start))
        return user
    except SupabaseUnavailable:
        record_supabase_query("load_auth_user", "error", status_code, _elapsed_ms(start))
        raise
    except Exception as ex:
        record_supabase_query("load_auth_user", "error", status_code, _elapsed_ms(start))
        logger.warning("Supabase exception reading an auth user: %s", ex)
        raise SupabaseUnavailable(str(ex)) from ex
