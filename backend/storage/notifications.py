"""Supabase calls for turn emails (#494): settings, the sent log, and reading an address.

`notification_settings` holds whether an account wants turn emails and its unsubscribe token;
`notification_log` records which (match, turn, account) has been emailed. Both belong to the
service role. Addresses are read from Supabase Auth only when an email is about to be sent and
are never stored or logged.

Without Supabase (local development) settings live in this process's memory, for any signed-in
id (demo sign-ins included), so the Account settings toggle still works; nothing is ever emailed
then, so the log is not needed.
"""

import time
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any
from urllib.parse import quote

import httpx
from storage.supabase_codec import is_valid_uuid
from storage.supabase_http import (
    _elapsed_ms,
    _execute_http,
    get_headers,
    get_supabase_url,
    is_persistence_enabled,
    logger,
)
from telemetry import record_supabase_query

# user_id -> (email_on_adjudication, unsubscribe_token), used only without Supabase.
_LOCAL_SETTINGS: dict[str, tuple[bool, str]] = {}


@dataclass(frozen=True)
class EmailSetting:
    """One account's turn-email setting."""

    user_id: str
    enabled: bool
    unsubscribe_token: str


def _now() -> str:
    return datetime.now(UTC).isoformat()


async def postgrest_request(
    operation: str,
    method: str,
    url: str,
    ok_codes: tuple[int, ...],
    *,
    prefer: str | None = None,
    json_payload: Any = None,
    client: httpx.AsyncClient | None = None,
) -> Any | None:
    """One PostgREST call. The decoded body on success, None on any failure (logged)."""
    headers = get_headers()
    if prefer:
        headers["Prefer"] = prefer
    start, status = time.perf_counter(), 0
    try:
        resp = await _execute_http(method, url, headers, client=client, json_payload=json_payload)
        status = resp.status_code
        if status not in ok_codes:
            record_supabase_query(operation, "error", status, _elapsed_ms(start))
            logger.warning("Supabase %s failed: HTTP %d", operation, status)
            return None
        record_supabase_query(operation, "ok", status, _elapsed_ms(start))
        return resp.json() if resp.content else []
    except Exception as ex:
        record_supabase_query(operation, "error", status, _elapsed_ms(start))
        logger.warning("Supabase exception during %s: %s", operation, ex)
        return None


def _in_list(user_ids: list[str]) -> str:
    return "(" + ",".join(quote(u, safe="") for u in user_ids) + ")"


def _rows_to_settings(rows: Any) -> dict[str, EmailSetting]:
    out: dict[str, EmailSetting] = {}
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, dict) or not row.get("user_id") or not row.get("unsubscribe_token"):
            continue
        uid = str(row["user_id"])
        out[uid] = EmailSetting(
            uid, bool(row.get("email_on_adjudication", True)), str(row["unsubscribe_token"])
        )
    return out


async def load_email_settings(
    user_ids: list[str], client: httpx.AsyncClient | None = None
) -> dict[str, EmailSetting] | None:
    """Each account's setting, making a row (emails on) for any account that has none.

    Reads first so existing accounts pay one round-trip; only missing ids are inserted.
    None when Supabase did not answer, so the caller sends nothing rather than guessing.
    """
    if not is_persistence_enabled():
        ids = sorted({u for u in user_ids if u})
        for uid in ids:
            _LOCAL_SETTINGS.setdefault(uid, (True, str(uuid.uuid4())))
        return {uid: EmailSetting(uid, *_LOCAL_SETTINGS[uid]) for uid in ids}
    ids = sorted({u for u in user_ids if is_valid_uuid(u)})
    if not ids:
        return {}
    base = get_supabase_url()
    rows = await postgrest_request(
        "notification_settings_load",
        "get",
        f"{base}/rest/v1/notification_settings?user_id=in.{_in_list(ids)}"
        "&select=user_id,email_on_adjudication,unsubscribe_token",
        (200,),
        client=client,
    )
    if rows is None:
        return None
    settings = _rows_to_settings(rows)
    missing = [uid for uid in ids if uid not in settings]
    if not missing:
        return settings
    created = await postgrest_request(
        "notification_settings_ensure",
        "post",
        f"{base}/rest/v1/notification_settings?on_conflict=user_id"
        "&select=user_id,email_on_adjudication,unsubscribe_token",
        (200, 201),
        prefer="resolution=ignore-duplicates,return=representation",
        json_payload=[{"user_id": uid} for uid in missing],
        client=client,
    )
    if created is None:
        return None
    settings.update(_rows_to_settings(created))
    still_missing = [uid for uid in missing if uid not in settings]
    if not still_missing:
        return settings
    # A concurrent writer beat our ignore-duplicates insert; fetch the winning rows.
    refetched = await postgrest_request(
        "notification_settings_load",
        "get",
        f"{base}/rest/v1/notification_settings?user_id=in.{_in_list(still_missing)}"
        "&select=user_id,email_on_adjudication,unsubscribe_token",
        (200,),
        client=client,
    )
    return None if refetched is None else {**settings, **_rows_to_settings(refetched)}


async def save_email_on_adjudication(
    user_id: str, enabled: bool, client: httpx.AsyncClient | None = None
) -> bool:
    """Turn the account's turn emails on or off. False when Supabase did not take it."""
    if not is_persistence_enabled():
        if not user_id:
            return False
        _, token = _LOCAL_SETTINGS.get(user_id, (True, str(uuid.uuid4())))
        _LOCAL_SETTINGS[user_id] = (enabled, token)
        return True
    if not is_valid_uuid(user_id):
        return False
    result = await postgrest_request(
        "notification_settings_save",
        "post",
        f"{get_supabase_url()}/rest/v1/notification_settings?on_conflict=user_id",
        (200, 201, 204),
        prefer="resolution=merge-duplicates,return=minimal",
        json_payload={
            "user_id": user_id,
            "email_on_adjudication": enabled,
            "updated_at": _now(),
        },
        client=client,
    )
    return result is not None


async def unsubscribe_by_token(token: str, client: httpx.AsyncClient | None = None) -> bool | None:
    """Turn off emails for the account holding `token`.

    True when it did, False when no account holds that token, None when Supabase did not answer.
    """
    if not is_valid_uuid(token):
        return False
    if not is_persistence_enabled():
        for uid, (_, held) in _LOCAL_SETTINGS.items():
            if held == token:
                _LOCAL_SETTINGS[uid] = (False, held)
                return True
        return False
    rows = await postgrest_request(
        "notification_unsubscribe",
        "patch",
        f"{get_supabase_url()}/rest/v1/notification_settings"
        f"?unsubscribe_token=eq.{quote(token, safe='')}&select=user_id",
        (200,),
        prefer="return=representation",
        json_payload={"email_on_adjudication": False, "updated_at": _now()},
        client=client,
    )
    if rows is None:
        return None
    return bool(isinstance(rows, list) and rows)


async def claim_turn_emails(
    game_code: str,
    turn: str,
    user_ids: list[str],
    client: httpx.AsyncClient | None = None,
) -> set[str]:
    """Log (match, turn, account) for each account and return the ones that were not logged yet.

    Only the returned accounts may be emailed. A failed call returns nothing, so a turn is never
    emailed twice even if that means it is not emailed at all.
    """
    ids = sorted({u for u in user_ids if is_valid_uuid(u)})
    if not ids or not is_persistence_enabled():
        return set()
    rows = await postgrest_request(
        "notification_log_claim",
        "post",
        f"{get_supabase_url()}/rest/v1/notification_log"
        "?on_conflict=game_code,turn_label,user_id&select=user_id",
        (200, 201),
        prefer="resolution=ignore-duplicates,return=representation",
        json_payload=[{"game_code": game_code, "turn_label": turn, "user_id": u} for u in ids],
        client=client,
    )
    if not isinstance(rows, list):
        return set()
    return {str(r["user_id"]) for r in rows if isinstance(r, dict) and r.get("user_id")} & set(ids)


async def load_confirmed_email(user_id: str, client: httpx.AsyncClient | None = None) -> str | None:
    """The account's email address from Supabase Auth, if it has a confirmed one.

    The address is returned to the caller only; it is never logged, cached or stored.
    """
    if not is_valid_uuid(user_id) or not is_persistence_enabled():
        return None
    user = await postgrest_request(
        "auth_user_email",
        "get",
        f"{get_supabase_url()}/auth/v1/admin/users/{quote(user_id, safe='')}",
        (200,),
        client=client,
    )
    if not isinstance(user, dict) or not user.get("email_confirmed_at"):
        return None
    email = user.get("email")
    return email.strip() if isinstance(email, str) and "@" in email else None
