"""Supabase PostgREST queries for `public.profiles`."""

from collections.abc import Iterable
from datetime import UTC, datetime
from urllib.parse import quote

import httpx
from storage.identity_codec import is_valid_uuid, sanitize_public_name
from storage.postgrest import chunked_read_in
from storage.supabase_http import (
    DisplayNameTaken,
    _execute_read_list,
    _execute_write_op,
    escape_ilike,
    get_headers,
    get_supabase_url,
    is_persistence_enabled,
)

_PROFILE_ID_BATCH_SIZE = 100


def _collect_profile_names(rows: list[object], target: dict[str, str]) -> dict[str, str]:
    for r in rows:
        if not isinstance(r, dict) or not r.get("id"):
            continue
        raw_name = r.get("display_name")
        clean = sanitize_public_name(raw_name if isinstance(raw_name, str) else None)
        if clean:
            target[str(r["id"])] = clean
    return target


async def load_profile_names_from_db(client: httpx.AsyncClient | None = None) -> dict[str, str]:
    """Load user_id -> display_name mappings from public.profiles."""
    if not is_persistence_enabled():
        return {}

    url = f"{get_supabase_url()}/rest/v1/profiles?select=id,display_name"
    rows = await _execute_read_list(
        "load_profiles",
        url,
        get_headers(),
        client=client,
        label="profiles read",
        raise_on_error=False,
    )
    if rows is None:
        return {}
    return _collect_profile_names(rows, {})


async def load_profile_names_by_ids_from_db(
    user_ids: Iterable[str],
    client: httpx.AsyncClient | None = None,
) -> dict[str, str] | None:
    """Load `user_id -> display_name` for specific UUIDs via `id=in.(...)`.

    Returns `None` on network/HTTP/response errors so callers can avoid stamping TTL freshness.
    """
    rows = await chunked_read_in(
        "load_profiles",
        "profiles",
        "id",
        user_ids,
        select="id,display_name",
        validator=is_valid_uuid,
        chunk_size=_PROFILE_ID_BATCH_SIZE,
        raise_on_error=False,
        label="profiles-by-id read",
        client=client,
    )
    if rows is None:
        return None
    return _collect_profile_names(rows, {})


async def load_profile_name_from_db(
    user_id: str, client: httpx.AsyncClient | None = None
) -> str | None:
    """Load a single registered user's display_name from public.profiles by UUID.

    Raises `SupabaseUnavailable` on HTTP, network, or response-shape errors.
    """
    if not is_persistence_enabled() or not is_valid_uuid(user_id):
        return None

    url = (
        f"{get_supabase_url()}/rest/v1/profiles?id=eq.{quote(user_id, safe='')}&select=display_name"
    )
    rows = await _execute_read_list(
        "load_profile",
        url,
        get_headers(),
        client=client,
        label=f"profile read ({user_id})",
    )
    if not rows:
        return None
    raw_name = rows[0].get("display_name")
    return sanitize_public_name(raw_name if isinstance(raw_name, str) else None)


async def load_profile_row_from_db(
    user_id: str, client: httpx.AsyncClient | None = None
) -> dict[str, str | None] | None:
    """Load id, display_name, avatar_url, and created_at for a single user from public.profiles.

    Raises `SupabaseUnavailable` on HTTP, network, or response-shape errors.
    """
    if not is_persistence_enabled() or not is_valid_uuid(user_id):
        return None

    url = (
        f"{get_supabase_url()}/rest/v1/profiles"
        f"?id=eq.{quote(user_id, safe='')}"
        f"&select=id,display_name,full_name,avatar_url,created_at&limit=1"
    )
    rows = await _execute_read_list(
        "load_profile_row",
        url,
        get_headers(),
        client=client,
        label=f"profile row read ({user_id})",
    )
    parsed = _parse_profile_rows(rows)
    return parsed[0] if parsed else None


async def upsert_profile_display_name(
    user_id: str, display_name: str, client: httpx.AsyncClient | None = None
) -> bool:
    """Persist a user's display_name into public.profiles.

    Raises `DisplayNameTaken` when another account holds the name.
    """
    if not is_persistence_enabled() or not is_valid_uuid(user_id):
        return False
    url = f"{get_supabase_url()}/rest/v1/profiles?on_conflict=id"
    headers = {**get_headers(), "Prefer": "resolution=merge-duplicates,return=minimal"}
    payload = {
        "id": user_id,
        "display_name": display_name,
        "updated_at": datetime.now(UTC).isoformat(),
    }
    return await _execute_write_op(
        "upsert_profile",
        "post",
        url,
        headers,
        (200, 201, 204),
        "profile upsert",
        client=client,
        json_payload=payload,
        duplicate_error=DisplayNameTaken,
    )


async def _patch_profile_field(
    user_id: str,
    field: str,
    value: str | None,
    operation: str,
    label: str,
    client: httpx.AsyncClient | None = None,
) -> bool:
    if not is_persistence_enabled() or not is_valid_uuid(user_id):
        return False
    url = f"{get_supabase_url()}/rest/v1/profiles?id=eq.{quote(user_id, safe='')}"
    headers = {**get_headers(), "Prefer": "return=minimal"}
    payload = {field: value, "updated_at": datetime.now(UTC).isoformat()}
    return await _execute_write_op(
        operation,
        "patch",
        url,
        headers,
        (200, 204),
        label,
        client=client,
        json_payload=payload,
    )


async def update_profile_full_name(
    user_id: str, full_name: str | None, client: httpx.AsyncClient | None = None
) -> bool:
    """Persist (or clear, with None) a user's `full_name` in public.profiles."""
    return await _patch_profile_field(
        user_id,
        "full_name",
        full_name,
        "update_profile_full_name",
        "profile full_name update",
        client=client,
    )


async def update_profile_avatar(
    user_id: str, avatar_url: str | None, client: httpx.AsyncClient | None = None
) -> bool:
    """Persist (or clear, with None) a user's `avatar_url` in public.profiles."""
    return await _patch_profile_field(
        user_id,
        "avatar_url",
        avatar_url,
        "update_profile_avatar",
        "profile avatar update",
        client=client,
    )


def _parse_profile_rows(rows: object) -> list[dict[str, str | None]]:
    if not isinstance(rows, list):
        return []
    out: list[dict[str, str | None]] = []
    for r in rows:
        if not isinstance(r, dict) or not r.get("id"):
            continue
        raw_name = r.get("display_name")
        clean = sanitize_public_name(raw_name if isinstance(raw_name, str) else None)
        if not clean:
            continue
        out.append(
            {
                "id": str(r["id"]),
                "display_name": clean,
                "full_name": r.get("full_name") if isinstance(r.get("full_name"), str) else None,
                "avatar_url": r.get("avatar_url") if isinstance(r.get("avatar_url"), str) else None,
                "created_at": r.get("created_at") if isinstance(r.get("created_at"), str) else None,
            }
        )
    return out


async def search_profiles_in_db(
    query: str,
    *,
    limit: int = 10,
    client: httpx.AsyncClient | None = None,
) -> list[dict[str, str | None]]:
    """Search public.profiles by display_name via trigram-indexed `ilike`.

    Raises `SupabaseUnavailable` on HTTP, network, or response-shape errors.
    """
    clean_q = query.strip()
    if not is_persistence_enabled() or not clean_q:
        return []
    escaped = escape_ilike(clean_q)
    if not escaped:
        return []
    safe_limit = max(1, min(int(limit), 50))
    url = (
        f"{get_supabase_url()}/rest/v1/profiles"
        f"?display_name=ilike.{quote(f'*{escaped}*', safe='')}"
        f"&select=id,display_name,avatar_url,created_at&limit={safe_limit}"
    )
    rows = await _execute_read_list(
        "search_profiles",
        url,
        get_headers(),
        client=client,
        label="profile search",
    )
    return _parse_profile_rows(rows)


async def load_profile_by_display_name_from_db(
    display_name: str,
    *,
    client: httpx.AsyncClient | None = None,
) -> list[dict[str, str | None]]:
    """Lookup profile rows matching `display_name` case-insensitively.

    Raises `SupabaseUnavailable` on HTTP, network, or response-shape errors.
    """
    clean_name = display_name.strip()
    if not is_persistence_enabled() or not clean_name or "@" in clean_name:
        return []
    escaped = escape_ilike(clean_name)
    url = (
        f"{get_supabase_url()}/rest/v1/profiles"
        f"?display_name=ilike.{quote(escaped, safe='')}"
        f"&select=id,display_name,avatar_url,created_at&limit=5"
    )
    rows = await _execute_read_list(
        "lookup_profile_name",
        url,
        get_headers(),
        client=client,
        label=f"profile lookup ({clean_name})",
    )
    return _parse_profile_rows(rows)
