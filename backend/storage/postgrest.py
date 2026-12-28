"""Higher-level PostgREST & Supabase Auth query helpers built on `storage.supabase_http`."""

from __future__ import annotations

import time
from collections.abc import Callable, Iterable
from typing import Any
from urllib.parse import quote

import httpx
from storage.supabase_http import (
    SupabaseUnavailable,
    _execute_http,
    _execute_read_list,
    elapsed_ms,
    fetch_all_pages,
    get_headers,
    get_supabase_url,
    get_sync_http_client,
    is_persistence_enabled,
    logger,
)
from telemetry import record_supabase_query


def encode_in_list(values: Iterable[str]) -> str:
    """Encode values for a PostgREST `col=in.(...)` filter with URL-safe quoting."""
    return "(" + ",".join(quote(v, safe="") for v in values) + ")"


def dedupe_valid(values: Iterable[str], validator: Callable[[str], bool]) -> list[str]:
    """Return unique values preserving insertion order that satisfy `validator`."""
    out: list[str] = []
    seen: set[str] = set()
    for val in values:
        if val and val not in seen and validator(val):
            seen.add(val)
            out.append(val)
    return out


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
    """Execute one PostgREST call, returning decoded JSON on success or None on failure.

    Omits response bodies from warning logs so PII/token-bearing endpoints never leak to logs.
    """
    headers = get_headers()
    if prefer:
        headers["Prefer"] = prefer
    start, status = time.perf_counter(), 0
    try:
        resp = await _execute_http(method, url, headers, client=client, json_payload=json_payload)
        status = resp.status_code
        if status not in ok_codes:
            record_supabase_query(operation, "error", status, elapsed_ms(start))
            logger.warning("Supabase %s failed: HTTP %d", operation, status)
            return None
        record_supabase_query(operation, "ok", status, elapsed_ms(start))
        return resp.json() if resp.content else []
    except Exception as ex:
        record_supabase_query(operation, "error", status, elapsed_ms(start))
        logger.warning("Supabase exception during %s: %s", operation, ex)
        return None


async def postgrest_read_all_pages(
    operation: str,
    base_url: str,
    headers: dict[str, str] | None = None,
    *,
    client: httpx.AsyncClient | None = None,
    label: str | None = None,
) -> list[Any]:
    """Fetch every page of a PostgREST collection with telemetry and status-preserving errors."""
    start, status_code = time.perf_counter(), 0
    try:
        rows, status_code = await fetch_all_pages(base_url, headers or get_headers(), client=client)
        record_supabase_query(operation, "ok", status_code, elapsed_ms(start))
        return rows
    except Exception as ex:
        err_status = ex.status_code if isinstance(ex, SupabaseUnavailable) else status_code
        record_supabase_query(operation, "error", err_status, elapsed_ms(start))
        if label:
            logger.warning("Supabase exception during %s: %s", label, ex)
        if isinstance(ex, SupabaseUnavailable):
            raise
        raise SupabaseUnavailable(str(ex), status_code=err_status) from ex


async def chunked_read_in(
    operation: str,
    table: str,
    column: str,
    values: Iterable[str],
    *,
    select: str,
    validator: Callable[[str], bool],
    extra_query: str = "",
    chunk_size: int = 100,
    raise_on_error: bool = True,
    skip_failed_chunks: bool = False,
    label: str | None = None,
    client: httpx.AsyncClient | None = None,
) -> list[Any] | None:
    """Read rows matching `column=in.(...)` in bounded chunks to avoid PostgREST URL limits.

    When `raise_on_error=False`:
    - `skip_failed_chunks=False` returns `None` on the first failed chunk (atomic partial-failure signal).
    - `skip_failed_chunks=True` skips failed chunks and returns rows gathered from successful chunks.
    """
    if not is_persistence_enabled():
        return []
    unique = dedupe_valid(values, validator)
    if not unique:
        return []

    base_url = f"{get_supabase_url()}/rest/v1/{table}"
    headers = get_headers()
    extra = f"&{extra_query.lstrip('&')}" if extra_query else ""
    collected: list[Any] = []

    for i in range(0, len(unique), chunk_size):
        chunk = unique[i : i + chunk_size]
        url = f"{base_url}?{column}=in.{encode_in_list(chunk)}&select={select}{extra}"
        rows = await _execute_read_list(
            operation,
            url,
            headers,
            client=client,
            label=label,
            raise_on_error=raise_on_error,
        )
        if rows is None:
            if skip_failed_chunks:
                continue
            return None
        collected.extend(rows)
    return collected


async def fetch_auth_admin_user(
    user_id: str,
    *,
    client: httpx.AsyncClient | None = None,
) -> dict[str, Any] | None:
    """GET `/auth/v1/admin/users/{user_id}`; return the user object, None on 404, or raise SupabaseUnavailable."""
    url = f"{get_supabase_url()}/auth/v1/admin/users/{quote(user_id, safe='')}"
    resp = await _execute_http("get", url, get_headers(), client=client)
    if resp.status_code == 404:
        return None
    if resp.status_code != 200:
        raise SupabaseUnavailable(
            f"HTTP {resp.status_code} {resp.text}", status_code=resp.status_code
        )
    data = resp.json()
    if not isinstance(data, dict):
        raise SupabaseUnavailable(f"Unexpected response: {data!r}", status_code=resp.status_code)
    return data


def sync_postgrest_get_list(
    operation: str,
    url: str,
    *,
    client: httpx.Client | None = None,
    timeout: float | None = None,
    error_cls: type[Exception] = SupabaseUnavailable,
) -> list[dict[str, Any]]:
    """Synchronous PostgREST list GET with pooling, telemetry, and JSON validation."""
    start, status_code = time.perf_counter(), 0
    http = client or get_sync_http_client()
    try:
        kwargs: dict[str, Any] = {"headers": get_headers()}
        if timeout is not None:
            kwargs["timeout"] = timeout
        resp = http.get(url, **kwargs)
        status_code = resp.status_code
        if status_code != 200:
            record_supabase_query(operation, "error", status_code, elapsed_ms(start))
            msg = f"PostgREST HTTP {status_code}: {resp.text}"
            if issubclass(error_cls, SupabaseUnavailable):
                raise error_cls(msg, status_code=status_code)
            raise error_cls(msg)
        rows = resp.json()
        if not isinstance(rows, list):
            record_supabase_query(operation, "error", status_code, elapsed_ms(start))
            msg = f"Unexpected PostgREST payload: {rows!r}"
            if issubclass(error_cls, SupabaseUnavailable):
                raise error_cls(msg, status_code=status_code)
            raise error_cls(msg)
        record_supabase_query(operation, "ok", status_code, elapsed_ms(start))
        return rows
    except Exception as ex:
        if status_code == 0:
            record_supabase_query(operation, "error", 0, elapsed_ms(start))
        if isinstance(ex, error_cls):
            raise
        if issubclass(error_cls, SupabaseUnavailable):
            raise error_cls(str(ex), status_code=status_code) from ex
        raise error_cls(str(ex)) from ex
