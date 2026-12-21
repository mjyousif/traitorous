"""Integration tests for press message moderation via POST /api/press."""

import httpx
import pytest
from api.press import _recent_posts
from storage.store import GAME_PRESS
from tests.integration.security.helpers import alice_headers, client

pytestmark = pytest.mark.usefixtures("forget_games_made_by_test")


@pytest.fixture(autouse=True)
def no_rate_limit_carryover():
    _recent_posts.clear()


def _create_match() -> str:
    created = client.post(
        "/api/games",
        json={"name": "Moderation Match", "creator_power": "FRANCE"},
        headers=alice_headers(),
    )
    assert created.status_code == 200, created.text
    return created.json()["game_id"]


def test_flagged_press_message_is_rejected_and_not_stored(monkeypatch: pytest.MonkeyPatch):
    gid = _create_match()
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={"results": [{"flagged": True, "categories": {"hate": True}}]},
        )

    mock_http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    monkeypatch.setattr("services.moderation.get_moderation_client", lambda: mock_http)

    res = client.post(
        f"/api/press?game_id={gid}",
        json={"power": "FRANCE", "body": "Something harmful", "recipients": []},
        headers=alice_headers(),
    )
    assert res.status_code == 422
    assert "flagged by moderation as harmful (hate)" in res.json()["detail"]
    assert not GAME_PRESS.get(gid)


def test_clean_press_message_is_accepted_and_stored(monkeypatch: pytest.MonkeyPatch):
    gid = _create_match()
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={"results": [{"flagged": False, "categories": {"hate": False}}]},
        )

    mock_http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    monkeypatch.setattr("services.moderation.get_moderation_client", lambda: mock_http)

    res = client.post(
        f"/api/press?game_id={gid}",
        json={"power": "FRANCE", "body": "Let us ally against England.", "recipients": []},
        headers=alice_headers(),
    )
    assert res.status_code == 200, res.text
    assert len(GAME_PRESS[gid]) == 1
    assert GAME_PRESS[gid][0].body == "Let us ally against England."


def test_order_suggestion_without_text_skips_moderation(monkeypatch: pytest.MonkeyPatch):
    gid = _create_match()
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    called = False

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal called
        called = True
        return httpx.Response(200, json={"results": [{"flagged": True}]})

    mock_http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    monkeypatch.setattr("services.moderation.get_moderation_client", lambda: mock_http)

    res = client.post(
        f"/api/press?game_id={gid}",
        json={
            "power": "FRANCE",
            "body": "",
            "recipients": [],
            "orders": [
                {
                    "unit_id": "FRA_A_PAR",
                    "power": "FRANCE",
                    "unit_type": "A",
                    "origin": "PAR",
                    "order_type": "HOLD",
                    "is_explicit": True,
                }
            ],
        },
        headers=alice_headers(),
    )
    assert res.status_code == 200, res.text
    assert not called


def test_press_rejects_urls_without_calling_openai(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    gid = _create_match()
    called = False

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal called
        called = True
        return httpx.Response(200, json={"results": [{"flagged": False, "categories": {}}]})

    mock_http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    monkeypatch.setattr("services.moderation.get_moderation_client", lambda: mock_http)

    res = client.post(
        f"/api/press?game_id={gid}",
        json={
            "power": "FRANCE",
            "body": "Join my server at https://discord.gg/abc",
            "recipients": [],
        },
        headers=alice_headers(),
    )
    assert res.status_code == 422
    assert "Links and URLs" in res.json()["detail"]
    assert not called
    assert not GAME_PRESS.get(gid)


def test_press_allows_traitorous_game_urls(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    gid = _create_match()

    res = client.post(
        f"/api/press?game_id={gid}",
        json={
            "power": "FRANCE",
            "body": "Join my other game at https://traitoro.us/game/mp_abc123",
            "recipients": [],
        },
        headers=alice_headers(),
    )
    assert res.status_code == 200, res.text
    assert res.json()["body"] == "Join my other game at https://traitoro.us/game/mp_abc123"
