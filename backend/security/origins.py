"""Shared origin, IP-address, and strict `Host`-header parsing for CORS, redirects, and canonical hosts."""

from __future__ import annotations

import ipaddress
from urllib.parse import urlsplit

LOCAL_DEV_ORIGINS: tuple[str, ...] = (
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:8000",
    "http://127.0.0.1:8000",
)


def is_ip_address(host: str) -> bool:
    """Return True when `host` is a literal IPv4 or IPv6 address."""
    try:
        ipaddress.ip_address(host)
        return True
    except ValueError:
        return False


def origin_key(url: str) -> tuple[str, str, int] | None:
    """Parse `(scheme, host, port)` for an http(s) URL without userinfo, or None if invalid."""
    try:
        parsed = urlsplit(url)
        port = parsed.port
    except ValueError:
        return None
    scheme = parsed.scheme.lower()
    if scheme not in ("http", "https"):
        return None
    if not parsed.hostname or parsed.username is not None or parsed.password is not None:
        return None
    resolved_port = port if port is not None else (443 if scheme == "https" else 80)
    return (scheme, parsed.hostname.lower(), resolved_port)


def www_sibling_key(key: tuple[str, str, int]) -> tuple[str, str, int] | None:
    """Return the `www.` / apex sibling for an HTTPS apex domain (e.g. `traitoro.us` <-> `www.traitoro.us`)."""
    scheme, host, port = key
    if scheme != "https" or host == "localhost" or is_ip_address(host):
        return None
    if host.startswith("www.") and host.count(".") == 2:
        return (scheme, host[4:], port)
    if not host.startswith("www.") and host.count(".") == 1:
        return (scheme, f"www.{host}", port)
    return None


def extract_single_host(
    headers: list[tuple[bytes, bytes]], *, strip_https_port: bool = False
) -> str | None:
    """Read the sole `Host` header (lowercase ASCII, no whitespace/path/userinfo), or None if ambiguous."""
    found: bytes | None = None
    for name, value in headers:
        if name.lower() == b"host":
            if found is not None:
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
    if strip_https_port and host.endswith(":443"):
        host = host[:-4]
    return host
