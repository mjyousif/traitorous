"""Pure-ASGI middleware redirecting `www.<apex>` to the canonical apex `PUBLIC_APP_URL`.

When hosted (`runtime_mode.is_hosted()`) and `PUBLIC_APP_URL` is configured to an HTTPS apex
origin (for example `https://traitoro.us`), HTTP requests arriving with `Host: www.<apex>` are
permanently redirected to `https://<apex>` with the path and query string preserved.

This keeps browsers on a single origin so WebAuthn passkeys, OAuth callbacks, and `localStorage`
sessions are never split across `www.` and apex hosts. Only the `Host` header is inspected (never
`X-Forwarded-Host`), and the redirect target is always built from the configured `PUBLIC_APP_URL`
origin rather than from client-supplied headers.
"""

from __future__ import annotations

import ipaddress
import os
from functools import lru_cache
from typing import Any
from urllib.parse import quote, urlsplit

from runtime_mode import is_hosted


def _is_ip_address(host: str) -> bool:
    try:
        ipaddress.ip_address(host)
        return True
    except ValueError:
        return False


@lru_cache(maxsize=16)
def parse_canonical_www_redirect(public_app_url: str) -> tuple[str, str] | None:
    """Return `(www_host, canonical_origin)` for an HTTPS apex `PUBLIC_APP_URL`, else None.

    Only unambiguous HTTPS origins on a non-`www.` domain name without a custom port, userinfo,
    or path activate the redirect (e.g. `https://traitoro.us` -> `("www.traitoro.us",
    "https://traitoro.us")`).
    """
    cleaned = public_app_url.strip()
    if not cleaned:
        return None
    try:
        parsed = urlsplit(cleaned)
        port = parsed.port
    except ValueError:
        return None
    if parsed.scheme.lower() != "https":
        return None
    if parsed.username is not None or parsed.password is not None:
        return None
    if port not in (None, 443):
        return None
    if parsed.path not in ("", "/") or parsed.query or parsed.fragment:
        return None
    host = (parsed.hostname or "").lower()
    if not host or "." not in host or host == "localhost" or host.startswith("www."):
        return None
    if _is_ip_address(host):
        return None
    return (f"www.{host}", f"https://{host}")


def _extract_single_host(headers: list[tuple[bytes, bytes]]) -> str | None:
    """Read the sole `Host` header (normalized lowercase, stripping optional `:443`), or None."""
    found: bytes | None = None
    for name, value in headers:
        if name.lower() == b"host":
            if found is not None:
                # Multiple Host headers are ambiguous; never redirect on them.
                return None
            found = value
    if found is None:
        return None
    try:
        host = found.decode("ascii").strip().lower()
    except UnicodeDecodeError:
        return None
    if not host or "/" in host or "@" in host or any(ch.isspace() for ch in host):
        return None
    if host.endswith(":443"):
        host = host[:-4]
    return host


def _is_safe_ascii_uri_bytes(data: bytes) -> bool:
    """True when every byte is printable non-whitespace ASCII (blocks CR/LF/control injection)."""
    return all(0x21 <= b <= 0x7E for b in data)


def _build_location(canonical_origin: str, scope: dict[str, Any]) -> bytes:
    """Build an ASCII `Location` header value targeting `canonical_origin` with path & query."""
    raw_path = scope.get("raw_path")
    if isinstance(raw_path, bytes) and raw_path and _is_safe_ascii_uri_bytes(raw_path):
        path_bytes = b"/" + raw_path.lstrip(b"/")
    else:
        path_str = str(scope.get("path") or "/")
        encoded = quote(path_str, safe="/:@!$&'()*+,;=-._~").encode("ascii")
        path_bytes = b"/" + encoded.lstrip(b"/")

    location = canonical_origin.encode("ascii") + path_bytes

    query = scope.get("query_string")
    if isinstance(query, bytes) and query:
        if _is_safe_ascii_uri_bytes(query):
            location += b"?" + query
        else:
            safe_query = quote(
                query.decode("latin-1"),
                safe="=&/:@!$'()*+,;=-._~%",
            ).encode("ascii")
            location += b"?" + safe_query

    return location


class CanonicalHostMiddleware:
    """Pure-ASGI redirect from `www.<apex>` to the canonical apex `PUBLIC_APP_URL` when hosted."""

    def __init__(self, app: Any) -> None:
        self.app = app

    async def __call__(self, scope: dict[str, Any], receive: Any, send: Any) -> None:
        if scope.get("type") != "http" or not is_hosted():
            await self.app(scope, receive, send)
            return

        redirect_pair = parse_canonical_www_redirect(os.getenv("PUBLIC_APP_URL") or "")
        if redirect_pair is None:
            await self.app(scope, receive, send)
            return

        www_host, canonical_origin = redirect_pair
        req_host = _extract_single_host(scope.get("headers") or [])
        if req_host != www_host:
            await self.app(scope, receive, send)
            return

        method = str(scope.get("method") or "GET").upper()
        status_code = 301 if method in ("GET", "HEAD") else 308
        location = _build_location(canonical_origin, scope)

        await send(
            {
                "type": "http.response.start",
                "status": status_code,
                "headers": [
                    (b"location", location),
                    (b"content-length", b"0"),
                ],
            }
        )
        await send({"type": "http.response.body", "body": b"", "more_body": False})
