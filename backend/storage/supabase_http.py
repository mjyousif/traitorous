"""Shared HTTP client pooling, Supabase configuration, and low-level PostgREST transport."""

import asyncio
import base64
import json
import logging
import os
import re
import time
from typing import Any

import httpx
from telemetry import record_supabase_query

logger = logging.getLogger("diplomacy.database")

_HTTP_CLIENT: httpx.AsyncClient | None = None
_HTTP_CLIENT_LOOP: asyncio.AbstractEventLoop | None = None
_SYNC_HTTP_CLIENT: httpx.Client | None = None

ROOM_CODE_REGEX = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")

# Matches PostgREST `max_rows = 1000` in supabase/config.toml.
POSTGREST_PAGE_SIZE = 1000

# Postgres error code for a unique index conflict; PostgREST answers it with HTTP 409.
UNIQUE_VIOLATION = "23505"

# The keys the backend has already complained about, so each problem is logged once per process
# instead of on every request.
_REJECTED_KEYS_LOGGED: set[str] = set()


class SupabaseUnavailable(Exception):
    """Supabase gave no usable answer, so nothing can be concluded about what it holds."""

    def __init__(self, message: str = "", *, status_code: int = 0) -> None:
        super().__init__(message)
        self.status_code = status_code


class SupabaseRateLimited(SupabaseUnavailable):
    """Supabase refused with HTTP 429: the caller asked too soon (e.g. the per-address email
    cooldown), not an outage. A subclass, so callers that only know `SupabaseUnavailable` still fail
    closed."""


class DisplayNameTaken(Exception):
    """Another account already holds the display name (`idx_profiles_display_name_unique`)."""


def is_valid_room_code(code: str | None) -> bool:
    """Verify that a game_id / room_code conforms to safe alphanumeric syntax."""
    return bool(code and ROOM_CODE_REGEX.match(code))


# Exceeds the 120s notification poll interval so active sessions reuse TCP/TLS connections
# instead of paying httpx's 5s default keepalive_expiry handshake cost.
SUPABASE_KEEPALIVE_EXPIRY_SECONDS = 150.0


def get_http_client() -> httpx.AsyncClient:
    """Return a shared pooled AsyncClient bound to the current running event loop."""
    global _HTTP_CLIENT, _HTTP_CLIENT_LOOP
    loop = asyncio.get_running_loop()
    if _HTTP_CLIENT is None or _HTTP_CLIENT.is_closed or _HTTP_CLIENT_LOOP is not loop:
        _HTTP_CLIENT = httpx.AsyncClient(
            timeout=10.0,
            limits=httpx.Limits(
                max_keepalive_connections=10,
                max_connections=20,
                keepalive_expiry=SUPABASE_KEEPALIVE_EXPIRY_SECONDS,
            ),
        )
        _HTTP_CLIENT_LOOP = loop
    return _HTTP_CLIENT


def get_sync_http_client() -> httpx.Client:
    """Return a shared pooled synchronous httpx.Client for sync map-store/usage queries."""
    global _SYNC_HTTP_CLIENT
    if _SYNC_HTTP_CLIENT is None or _SYNC_HTTP_CLIENT.is_closed:
        _SYNC_HTTP_CLIENT = httpx.Client(
            timeout=10.0,
            limits=httpx.Limits(
                max_keepalive_connections=5,
                max_connections=10,
                keepalive_expiry=SUPABASE_KEEPALIVE_EXPIRY_SECONDS,
            ),
        )
    return _SYNC_HTTP_CLIENT


async def close_http_client() -> None:
    """Close the shared Supabase HTTP clients (called on app shutdown)."""
    global _HTTP_CLIENT, _HTTP_CLIENT_LOOP, _SYNC_HTTP_CLIENT
    client = _HTTP_CLIENT
    loop = _HTTP_CLIENT_LOOP
    _HTTP_CLIENT = None
    _HTTP_CLIENT_LOOP = None
    if client is not None and not client.is_closed:
        try:
            if loop is asyncio.get_running_loop():
                await client.aclose()
        except RuntimeError:
            pass
    sync_client = _SYNC_HTTP_CLIENT
    _SYNC_HTTP_CLIENT = None
    if sync_client is not None and not sync_client.is_closed:
        sync_client.close()


def get_supabase_url() -> str:
    url = (os.environ.get("SUPABASE_URL") or os.environ.get("VITE_SUPABASE_URL") or "").strip()
    return url.rstrip("/")


def _key_role(key: str) -> str | None:
    """Return the Postgres role for a Supabase API key (prefix or JWT `role` claim)."""
    if key.startswith("sb_publishable_"):
        return "anon"
    if key.startswith("sb_secret_"):
        return "service_role"
    parts = key.split(".")
    if len(parts) != 3:
        return None
    try:
        payload = parts[1] + "=" * (-len(parts[1]) % 4)
        claims = json.loads(base64.urlsafe_b64decode(payload))
    except (ValueError, TypeError):
        return None
    role = claims.get("role") if isinstance(claims, dict) else None
    return role if isinstance(role, str) else None


def _log_rejected_key_once(reason: str, message: str) -> None:
    if reason in _REJECTED_KEYS_LOGGED:
        return
    _REJECTED_KEYS_LOGGED.add(reason)
    logger.error(message)


def get_supabase_key() -> str:
    """Return the service_role key or "" (never the anon key, which RLS gives zero rows)."""
    key = (
        os.environ.get("SUPABASE_SERVICE_ROLE_KEY") or os.environ.get("SUPABASE_KEY") or ""
    ).strip()
    if not key:
        if get_supabase_url():
            _log_rejected_key_once(
                "missing",
                "SUPABASE_URL is set but SUPABASE_SERVICE_ROLE_KEY is not. Game persistence is OFF: "
                "games live in memory only and are lost when the server restarts. The anon key is "
                "never used for persistence.",
            )
        return ""

    anon_keys = {
        (os.environ.get("VITE_SUPABASE_ANON_KEY") or "").strip(),
        (os.environ.get("SUPABASE_ANON_KEY") or "").strip(),
    } - {""}
    role = _key_role(key)
    if key in anon_keys or (role is not None and role != "service_role"):
        _log_rejected_key_once(
            "anon",
            "The Supabase key the backend was given is not a service role key "
            f"(role: {role or 'same as the anon key'}). Game persistence is OFF: RLS would give "
            "this key zero rows, and the lobby would drop every saved game. Set "
            "SUPABASE_SERVICE_ROLE_KEY to the service_role key.",
        )
        return ""
    return key


def is_persistence_enabled() -> bool:
    url, key = get_supabase_url(), get_supabase_key()
    return bool(url and key and "your-project-ref" not in url and "your-supabase" not in url)


def get_auth_headers() -> dict[str, str]:
    """Supabase auth headers without `Content-Type` (for binary Storage uploads/downloads)."""
    key = get_supabase_key()
    return {"apikey": key, "Authorization": f"Bearer {key}"}


def get_headers() -> dict[str, str]:
    return {**get_auth_headers(), "Content-Type": "application/json"}


def elapsed_ms(start_time: float) -> float:
    return (time.perf_counter() - start_time) * 1000.0


_elapsed_ms = elapsed_ms


async def _execute_http(
    method: str,
    url: str,
    headers: dict[str, str],
    client: httpx.AsyncClient | None = None,
    json_payload: Any = None,
) -> httpx.Response:
    kwargs: dict[str, Any] = {"headers": headers, "timeout": 10.0}
    if json_payload is not None:
        kwargs["json"] = json_payload
    c = client or get_http_client()
    return await getattr(c, method)(url, **kwargs)


def escape_ilike(value: str, *, strip_or_delimiters: bool = False) -> str:
    """Escape PostgREST `ilike` wildcard characters (and `or=(...)` delimiters when requested)."""
    escaped = value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_").replace("*", "")
    if strip_or_delimiters:
        for ch in ("(", ")", ",", '"'):
            escaped = escaped.replace(ch, "")
    return escaped


async def _get_json_list(
    url: str,
    headers: dict[str, str],
    *,
    client: httpx.AsyncClient | None = None,
) -> tuple[list[Any], int]:
    """GET a PostgREST collection URL and verify HTTP 200 with a JSON list body."""
    resp = await _execute_http("get", url, headers, client=client)
    if resp.status_code != 200:
        raise SupabaseUnavailable(
            f"HTTP {resp.status_code} {resp.text}", status_code=resp.status_code
        )
    rows = resp.json()
    if not isinstance(rows, list):
        raise SupabaseUnavailable(f"Unexpected response: {rows!r}", status_code=resp.status_code)
    return rows, resp.status_code


async def _execute_read_list(
    operation: str,
    url: str,
    headers: dict[str, str],
    *,
    client: httpx.AsyncClient | None = None,
    label: str | None = None,
    raise_on_error: bool = True,
    empty_status: str = "ok",
) -> list[Any] | None:
    """Execute a Supabase list GET request, record telemetry, and fail closed on errors."""
    start, status_code = time.perf_counter(), 0
    try:
        resp = await _execute_http("get", url, headers, client=client)
        status_code = resp.status_code
        if status_code != 200:
            record_supabase_query(operation, "error", status_code, elapsed_ms(start))
            if label:
                logger.warning("Supabase %s failed: HTTP %d %s", label, status_code, resp.text)
            if raise_on_error:
                raise SupabaseUnavailable(
                    f"HTTP {status_code} {resp.text}", status_code=status_code
                )
            return None
        rows = resp.json()
        if not isinstance(rows, list):
            record_supabase_query(operation, "error", status_code, elapsed_ms(start))
            if raise_on_error:
                raise SupabaseUnavailable(f"Unexpected response: {rows!r}", status_code=status_code)
            return None
        record_supabase_query(
            operation, "ok" if rows else empty_status, status_code, elapsed_ms(start)
        )
        return rows
    except SupabaseUnavailable:
        raise
    except Exception as ex:
        record_supabase_query(operation, "error", status_code, elapsed_ms(start))
        if label:
            logger.warning("Supabase exception during %s: %s", label, ex)
        if raise_on_error:
            raise SupabaseUnavailable(str(ex), status_code=status_code) from ex
        return None


async def fetch_all_pages(
    base_url: str,
    headers: dict[str, str],
    *,
    client: httpx.AsyncClient | None = None,
    page_size: int = POSTGREST_PAGE_SIZE,
) -> tuple[list[Any], int]:
    """Fetch every row from a PostgREST collection URL using `limit`/`offset` pagination.

    Callers must include a deterministic `order=` clause on `base_url` so pages never skip or
    duplicate rows.
    """
    rows: list[Any] = []
    offset = 0
    status_code = 200
    separator = "&" if "?" in base_url else "?"
    while True:
        page_url = f"{base_url}{separator}limit={page_size}&offset={offset}"
        page, status_code = await _get_json_list(page_url, headers, client=client)
        rows.extend(page)
        if len(page) < page_size:
            break
        offset += len(page)
    return rows, status_code


async def _execute_write_op(
    operation: str,
    method: str,
    url: str,
    headers: dict[str, str],
    ok_codes: tuple[int, ...],
    label: str,
    client: httpx.AsyncClient | None = None,
    json_payload: Any = None,
    duplicate_error: type[Exception] | None = None,
) -> bool:
    """Execute a Supabase write/delete HTTP request and record telemetry.

    Returns False on failure. With `duplicate_error`, a write refused by a unique index raises it.
    """
    start = time.perf_counter()
    try:
        resp = await _execute_http(method, url, headers, client=client, json_payload=json_payload)
        if resp.status_code in ok_codes:
            record_supabase_query(operation, "ok", resp.status_code, _elapsed_ms(start))
            logger.debug("Supabase %s succeeded.", label)
            return True
        if duplicate_error and resp.status_code == 409 and UNIQUE_VIOLATION in resp.text:
            record_supabase_query(operation, "ok", resp.status_code, _elapsed_ms(start))
            raise duplicate_error()
        record_supabase_query(operation, "error", resp.status_code, _elapsed_ms(start))
        logger.warning("Supabase %s failed: HTTP %d %s", label, resp.status_code, resp.text)
        return False
    except Exception as ex:
        if duplicate_error and isinstance(ex, duplicate_error):
            raise
        record_supabase_query(operation, "error", 0, _elapsed_ms(start))
        logger.warning("Supabase exception during %s: %s", label, ex)
        return False
