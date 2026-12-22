"""Supabase calls behind notification settings (#494, #831) and reading an address."""

import asyncio
import json
import uuid

import httpx
import pytest
from storage import notifications

A = str(uuid.UUID(int=1))
B = str(uuid.UUID(int=2))


@pytest.fixture
def supabase(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_test")


def _client(handler):
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


def test_notification_log_writer_is_retired():
    assert not hasattr(notifications, "claim_turn_emails")


@pytest.mark.parametrize(
    ("user", "expected"),
    [
        ({"email": "a@example.com", "email_confirmed_at": "2026-01-01T00:00:00Z"}, "a@example.com"),
        ({"email": "a@example.com", "email_confirmed_at": None}, None),
        ({"email": None, "email_confirmed_at": "2026-01-01T00:00:00Z"}, None),
    ],
)
def test_only_a_confirmed_address_is_returned(supabase, user, expected):
    client = _client(lambda r: httpx.Response(200, json=user))
    assert asyncio.run(notifications.load_confirmed_email(A, client)) == expected


def test_existing_settings_only_issue_a_single_get(supabase):
    calls = []

    def handler(request):
        calls.append(request.method)
        assert "push_on_adjudication" in str(request.url)
        assert "timezone" in str(request.url)
        return httpx.Response(
            200,
            json=[
                {
                    "user_id": A,
                    "email_on_adjudication": False,
                    "push_on_adjudication": True,
                    "unsubscribe_token": B,
                    "timezone": "America/New_York",
                }
            ],
        )

    settings = asyncio.run(notifications.load_email_settings([A], _client(handler)))

    assert calls == ["GET"]
    assert settings[A].enabled is False
    assert settings[A].push_enabled is True
    assert settings[A].unsubscribe_token == B
    assert settings[A].timezone == "America/New_York"


def test_settings_are_made_for_accounts_that_have_none(supabase):
    calls = []

    def handler(request):
        calls.append(request.method)
        if request.method == "GET":
            return httpx.Response(200, json=[])
        assert "return=representation" in request.headers["Prefer"]
        return httpx.Response(
            201,
            json=[
                {
                    "user_id": A,
                    "email_on_adjudication": True,
                    "push_on_adjudication": False,
                    "unsubscribe_token": B,
                }
            ],
        )

    settings = asyncio.run(notifications.load_email_settings([A], _client(handler)))

    assert calls == ["GET", "POST"]
    assert settings[A].enabled is True
    assert settings[A].push_enabled is False
    assert settings[A].unsubscribe_token == B


def test_settings_refetches_when_a_concurrent_insert_wins(supabase):
    calls = []

    def handler(request):
        calls.append(request.method)
        if request.method == "GET" and len(calls) == 1:
            return httpx.Response(200, json=[])
        if request.method == "POST":
            return httpx.Response(201, json=[])
        return httpx.Response(
            200,
            json=[
                {
                    "user_id": A,
                    "email_on_adjudication": False,
                    "push_on_adjudication": False,
                    "unsubscribe_token": B,
                }
            ],
        )

    settings = asyncio.run(notifications.load_email_settings([A], _client(handler)))

    assert calls == ["GET", "POST", "GET"]
    assert settings[A].enabled is False
    assert settings[A].push_enabled is False
    assert settings[A].unsubscribe_token == B


def test_saving_one_switch_omits_the_other_and_returns_merged_row(supabase):
    seen = []

    def handler(request):
        seen.append(request)
        return httpx.Response(
            200,
            json=[
                {
                    "user_id": A,
                    "email_on_adjudication": False,
                    "push_on_adjudication": True,
                    "unsubscribe_token": B,
                }
            ],
        )

    saved = asyncio.run(
        notifications.save_notification_settings(
            A, email_on_adjudication=False, client=_client(handler)
        )
    )

    body = json.loads(seen[0].content)
    assert body["user_id"] == A
    assert body["email_on_adjudication"] is False
    assert "push_on_adjudication" not in body
    assert "timezone" not in body
    assert "merge-duplicates" in seen[0].headers["Prefer"]
    assert "return=representation" in seen[0].headers["Prefer"]
    assert saved.enabled is False
    assert saved.push_enabled is True


def test_settings_are_none_when_supabase_does_not_answer(supabase):
    client = _client(lambda r: httpx.Response(500))
    assert asyncio.run(notifications.load_email_settings([A], client)) is None
    assert (
        asyncio.run(
            notifications.save_notification_settings(A, email_on_adjudication=False, client=client)
        )
        is None
    )


def test_unsubscribing_tells_a_known_token_from_an_unknown_one(supabase):
    known = _client(lambda r: httpx.Response(200, json=[{"user_id": A}]))
    unknown = _client(lambda r: httpx.Response(200, json=[]))
    down = _client(lambda r: httpx.Response(500))
    assert asyncio.run(notifications.unsubscribe_by_token(B, known)) is True
    assert asyncio.run(notifications.unsubscribe_by_token(B, unknown)) is False
    assert asyncio.run(notifications.unsubscribe_by_token(B, down)) is None
    assert asyncio.run(notifications.unsubscribe_by_token("not-a-uuid", known)) is False
