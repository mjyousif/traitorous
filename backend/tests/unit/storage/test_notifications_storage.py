"""Supabase calls behind turn emails (#494): the claim log, settings and reading an address."""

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


def test_claiming_returns_only_the_accounts_not_logged_yet(supabase):
    seen = []

    def handler(request):
        seen.append(request)
        return httpx.Response(201, json=[{"user_id": B}])

    claimed = asyncio.run(
        notifications.claim_turn_emails("mp_x", "Spring 1901 Movement", [A, B], _client(handler))
    )

    assert claimed == {B}
    assert "ignore-duplicates" in seen[0].headers["Prefer"]
    assert json.loads(seen[0].content) == [
        {"game_code": "mp_x", "turn_label": "Spring 1901 Movement", "user_id": A},
        {"game_code": "mp_x", "turn_label": "Spring 1901 Movement", "user_id": B},
    ]


def test_a_failed_claim_emails_nobody(supabase):
    claimed = asyncio.run(
        notifications.claim_turn_emails(
            "mp_x", "Spring 1901 Movement", [A], _client(lambda r: httpx.Response(503))
        )
    )
    assert claimed == set()


def test_guests_are_never_claimed(supabase):
    def handler(request):
        raise AssertionError("no call expected")

    assert (
        asyncio.run(notifications.claim_turn_emails("mp_x", "t", ["guest_1"], _client(handler)))
        == set()
    )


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
        return httpx.Response(
            200,
            json=[{"user_id": A, "email_on_adjudication": False, "unsubscribe_token": B}],
        )

    settings = asyncio.run(notifications.load_email_settings([A], _client(handler)))

    assert calls == ["GET"]
    assert settings[A].enabled is False
    assert settings[A].unsubscribe_token == B


def test_settings_are_made_for_accounts_that_have_none(supabase):
    calls = []

    def handler(request):
        calls.append(request.method)
        if request.method == "GET":
            return httpx.Response(200, json=[])
        assert "return=representation" in request.headers["Prefer"]
        return httpx.Response(
            201,
            json=[{"user_id": A, "email_on_adjudication": True, "unsubscribe_token": B}],
        )

    settings = asyncio.run(notifications.load_email_settings([A], _client(handler)))

    assert calls == ["GET", "POST"]
    assert settings[A].enabled is True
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
            json=[{"user_id": A, "email_on_adjudication": False, "unsubscribe_token": B}],
        )

    settings = asyncio.run(notifications.load_email_settings([A], _client(handler)))

    assert calls == ["GET", "POST", "GET"]
    assert settings[A].enabled is False
    assert settings[A].unsubscribe_token == B


def test_settings_are_none_when_supabase_does_not_answer(supabase):
    client = _client(lambda r: httpx.Response(500))
    assert asyncio.run(notifications.load_email_settings([A], client)) is None


def test_unsubscribing_tells_a_known_token_from_an_unknown_one(supabase):
    known = _client(lambda r: httpx.Response(200, json=[{"user_id": A}]))
    unknown = _client(lambda r: httpx.Response(200, json=[]))
    down = _client(lambda r: httpx.Response(500))
    assert asyncio.run(notifications.unsubscribe_by_token(B, known)) is True
    assert asyncio.run(notifications.unsubscribe_by_token(B, unknown)) is False
    assert asyncio.run(notifications.unsubscribe_by_token(B, down)) is None
    assert asyncio.run(notifications.unsubscribe_by_token("not-a-uuid", known)) is False
