"""Unit tests for the OpenAI message moderation service."""

import httpx
import pytest
from fastapi import HTTPException
from services.moderation import (
    DEFAULT_MODERATION_MODEL,
    OPENAI_MODERATION_URL,
    contains_url,
    moderate_message,
)


def _mock_client(handler) -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


@pytest.mark.anyio
async def test_moderate_message_skips_when_api_key_unset(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    called = False

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal called
        called = True
        return httpx.Response(200, json={"results": [{"flagged": True}]})

    async with _mock_client(handler) as client:
        await moderate_message("bad text", client=client)

    assert not called


@pytest.mark.anyio
async def test_moderate_message_skips_when_text_is_blank(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    called = False

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal called
        called = True
        return httpx.Response(200, json={"results": [{"flagged": True}]})

    async with _mock_client(handler) as client:
        await moderate_message("   ", client=client)

    assert not called


@pytest.mark.anyio
async def test_moderate_message_allows_unflagged_text(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test-123")
    captured: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["url"] = str(request.url)
        captured["auth"] = request.headers.get("authorization")
        captured["body"] = request.read().decode("utf-8")
        return httpx.Response(
            200,
            json={"results": [{"flagged": False, "categories": {"harassment": False}}]},
        )

    async with _mock_client(handler) as client:
        await moderate_message("Let us bounce in Burgundy.", client=client)

    assert captured["url"] == OPENAI_MODERATION_URL
    assert captured["auth"] == "Bearer sk-test-123"
    assert DEFAULT_MODERATION_MODEL in captured["body"]
    assert "Let us bounce in Burgundy." in captured["body"]


@pytest.mark.anyio
async def test_moderate_message_rejects_hate(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "results": [
                    {
                        "flagged": True,
                        "categories": {
                            "hate": True,
                            "hate/threatening": True,
                            "harassment/threatening": True,
                            "harassment": True,
                        },
                    }
                ]
            },
        )

    async with _mock_client(handler) as client:
        with pytest.raises(HTTPException) as exc_info:
            await moderate_message("harmful message", client=client)

    assert exc_info.value.status_code == 422
    assert "(hate)" in exc_info.value.detail
    assert "harmful" in exc_info.value.detail


@pytest.mark.anyio
async def test_moderate_message_allows_non_hate_threats_and_harassment(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "results": [
                    {
                        "flagged": True,
                        "categories": {
                            "harassment": True,
                            "harassment/threatening": True,
                            "violence": True,
                            "hate": False,
                            "hate/threatening": False,
                        },
                    }
                ]
            },
        )

    async with _mock_client(handler) as client:
        await moderate_message("I will destroy your country!", client=client)


@pytest.mark.anyio
async def test_moderate_message_fails_open_on_http_error(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")

    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectTimeout("timed out", request=request)

    async with _mock_client(handler) as client:
        await moderate_message("hello", client=client)


@pytest.mark.anyio
@pytest.mark.parametrize(
    ("status_code", "payload"),
    [
        (500, {"error": "server error"}),
        (429, {"error": "rate limited"}),
        (200, {"results": []}),
        (200, {"unexpected": True}),
    ],
)
async def test_moderate_message_fails_open_on_bad_response(
    monkeypatch: pytest.MonkeyPatch, status_code: int, payload: dict
):
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(status_code, json=payload)

    async with _mock_client(handler) as client:
        await moderate_message("hello", client=client)


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("https://example.com", True),
        ("Check http://evil.org/phish", True),
        ("Go to www.google.com", True),
        ("Join discord.gg/abc123", True),
        ("Visit example.com.", True),
        ("https://traitoro.us@evil.com/phish", True),
        ("https://nottraitoro.us/game/mp_123", True),
        (r"http://example.com\@traitoro.us", True),
        (r"http://example.com\.traitoro.us", True),
        (r"example.com\@traitoro.us", True),
        (r"https://traitoro.us\game\mp_123", False),
        ("https://traitoro.us/game/mp_123", False),
        ("Check out www.traitoro.us/game/mp_123!", False),
        ("Join traitoro.us/game/mp_abc", False),
        ("Move to St. Petersburg.", False),
        ("Spring 1901. Let us ally.", False),
        ("U.S. player here.", False),
    ],
)
def test_contains_url(text: str, expected: bool):
    assert contains_url(text) is expected


@pytest.mark.anyio
async def test_moderate_message_rejects_urls_even_without_api_key(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    with pytest.raises(HTTPException) as exc_info:
        await moderate_message("Check out https://example.com")
    assert exc_info.value.status_code == 422
    assert "Links and URLs" in exc_info.value.detail
