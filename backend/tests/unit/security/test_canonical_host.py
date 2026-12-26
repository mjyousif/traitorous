"""Unit and security tests for CanonicalHostMiddleware (`www.<apex>` -> canonical apex)."""

from __future__ import annotations

import asyncio
from typing import Any

import main
import pytest
from fastapi.testclient import TestClient
from security.canonical_host import CanonicalHostMiddleware, parse_canonical_www_redirect


@pytest.mark.parametrize(
    "raw_url, expected",
    [
        ("https://traitoro.us", ("www.traitoro.us", "https://traitoro.us")),
        ("https://traitoro.us/", ("www.traitoro.us", "https://traitoro.us")),
        ("  https://TRAITORO.US:443/  ", ("www.traitoro.us", "https://traitoro.us")),
        ("https://example.co.uk", ("www.example.co.uk", "https://example.co.uk")),
    ],
)
def test_parse_canonical_www_redirect_accepts_https_apex(raw_url: str, expected: tuple[str, str]):
    assert parse_canonical_www_redirect(raw_url) == expected


@pytest.mark.parametrize(
    "raw_url",
    [
        "",
        "   ",
        "http://traitoro.us",
        "https://www.traitoro.us",
        "https://localhost",
        "https://127.0.0.1",
        "https://[::1]",
        "https://traitoro.us:8443",
        "https://user@traitoro.us",
        "https://user:pass@traitoro.us",
        "https://traitoro.us/subpath",
        "https://traitoro.us?foo=bar",
        "https://traitoro.us#section",
        "traitoro.us",
        "https://[invalid",
    ],
)
def test_parse_canonical_www_redirect_rejects_non_apex_or_ambiguous_urls(raw_url: str):
    assert parse_canonical_www_redirect(raw_url) is None


@pytest.mark.parametrize(
    "hosted_env",
    [
        {"K_SERVICE": "traitorous"},
        {"ENVIRONMENT": "production"},
    ],
)
def test_hosted_www_get_redirects_301_preserving_path_query_and_security_headers(
    monkeypatch: pytest.MonkeyPatch, hosted_env: dict[str, str]
):
    for key in ("K_SERVICE", "K_REVISION", "ENVIRONMENT"):
        monkeypatch.delenv(key, raising=False)
    for key, value in hosted_env.items():
        monkeypatch.setenv(key, value)
    monkeypatch.setenv("PUBLIC_APP_URL", "https://traitoro.us")

    client = TestClient(main.app)

    root = client.get("/", headers={"Host": "www.traitoro.us"}, follow_redirects=False)
    assert root.status_code == 301
    assert root.headers["location"] == "https://traitoro.us/"
    assert root.headers["x-content-type-options"] == "nosniff"
    assert root.headers["x-frame-options"] == "DENY"
    assert "strict-transport-security" in root.headers

    deep = client.get(
        "/game/mp_123?tab=orders&view=map",
        headers={"Host": "WWW.TRAITORO.US"},
        follow_redirects=False,
    )
    assert deep.status_code == 301
    assert deep.headers["location"] == "https://traitoro.us/game/mp_123?tab=orders&view=map"

    encoded = client.get(
        "/users/Archduke%20Franz",
        headers={"Host": "www.traitoro.us:443"},
        follow_redirects=False,
    )
    assert encoded.status_code == 301
    assert encoded.headers["location"] == "https://traitoro.us/users/Archduke%20Franz"


def test_hosted_www_head_uses_301_and_non_get_uses_308(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("K_SERVICE", "traitorous")
    monkeypatch.setenv("PUBLIC_APP_URL", "https://traitoro.us")
    client = TestClient(main.app)

    head = client.head("/api/features", headers={"Host": "www.traitoro.us"}, follow_redirects=False)
    assert head.status_code == 301
    assert head.headers["location"] == "https://traitoro.us/api/features"

    post = client.post("/api/features", headers={"Host": "www.traitoro.us"}, follow_redirects=False)
    assert post.status_code == 308
    assert post.headers["location"] == "https://traitoro.us/api/features"


def test_hosted_apex_and_other_hosts_and_x_forwarded_host_do_not_redirect(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setenv("K_SERVICE", "traitorous")
    monkeypatch.setenv("PUBLIC_APP_URL", "https://traitoro.us")
    client = TestClient(main.app)

    apex = client.get("/api/features", headers={"Host": "traitoro.us"}, follow_redirects=False)
    assert apex.status_code == 200

    # Spoofed X-Forwarded-Host must never trigger a redirect.
    forwarded = client.get(
        "/api/features",
        headers={"Host": "traitoro.us", "X-Forwarded-Host": "www.traitoro.us"},
        follow_redirects=False,
    )
    assert forwarded.status_code == 200

    for host in ("evil.com", "www.traitoro.us.evil.com", "www.traitoro.us:8443"):
        resp = client.get("/api/features", headers={"Host": host}, follow_redirects=False)
        assert resp.status_code == 200, f"Host {host!r} should not redirect"


def test_local_dev_and_unset_public_app_url_never_redirect(monkeypatch: pytest.MonkeyPatch):
    for key in ("K_SERVICE", "K_REVISION"):
        monkeypatch.delenv(key, raising=False)
    monkeypatch.setenv("ENVIRONMENT", "development")
    monkeypatch.setenv("PUBLIC_APP_URL", "https://traitoro.us")
    client = TestClient(main.app)

    local = client.get("/api/features", headers={"Host": "www.traitoro.us"}, follow_redirects=False)
    assert local.status_code == 200

    monkeypatch.setenv("K_SERVICE", "traitorous")
    monkeypatch.delenv("PUBLIC_APP_URL", raising=False)
    unset = client.get("/api/features", headers={"Host": "www.traitoro.us"}, follow_redirects=False)
    assert unset.status_code == 200


def _run_asgi(
    middleware: CanonicalHostMiddleware, scope: dict[str, Any]
) -> tuple[bool, list[dict[str, Any]]]:
    called = False
    sent: list[dict[str, Any]] = []

    async def inner(_scope, _receive, _send):
        nonlocal called
        called = True

    async def receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    async def send(message: dict[str, Any]):
        sent.append(message)

    app = CanonicalHostMiddleware(inner)
    asyncio.run(app(scope, receive, send))
    return called, sent


def test_asgi_blocks_protocol_relative_paths_crlf_and_duplicate_hosts(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setenv("K_SERVICE", "traitorous")
    monkeypatch.setenv("PUBLIC_APP_URL", "https://traitoro.us")
    mw = CanonicalHostMiddleware(None)

    # Leading double slashes are collapsed so Location stays strictly on traitoro.us.
    called, sent = _run_asgi(
        mw,
        {
            "type": "http",
            "method": "GET",
            "path": "//evil.com/phish",
            "raw_path": b"//evil.com/phish",
            "query_string": b"",
            "headers": [(b"host", b"www.traitoro.us")],
        },
    )
    assert not called
    location = dict(sent[0]["headers"])[b"location"]
    assert location == b"https://traitoro.us/evil.com/phish"

    # Control bytes / CRLF in path or query are safely percent-encoded (no header injection).
    called, sent = _run_asgi(
        mw,
        {
            "type": "http",
            "method": "GET",
            "path": "/ok\r\nX-Injected: 1",
            "raw_path": b"/ok\r\nX-Injected: 1",
            "query_string": b"a=1\r\nSet-Cookie: bad=1",
            "headers": [(b"host", b"www.traitoro.us")],
        },
    )
    assert not called
    location = dict(sent[0]["headers"])[b"location"]
    assert b"\r" not in location and b"\n" not in location
    assert location.startswith(b"https://traitoro.us/")

    # Multiple Host headers are refused rather than trusted.
    called, sent = _run_asgi(
        mw,
        {
            "type": "http",
            "method": "GET",
            "path": "/",
            "raw_path": b"/",
            "query_string": b"",
            "headers": [(b"host", b"www.traitoro.us"), (b"host", b"evil.com")],
        },
    )
    assert called
    assert sent == []

    # Non-HTTP scopes (WebSocket / lifespan) pass through untouched.
    called, sent = _run_asgi(
        mw,
        {
            "type": "websocket",
            "path": "/ws/games/mp_123",
            "headers": [(b"host", b"www.traitoro.us")],
        },
    )
    assert called
    assert sent == []
