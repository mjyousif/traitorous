"""Supabase calls behind the notification bell (#683): retiring stale notices, writing new ones,
and marking only the caller's own read."""

import asyncio
import json
import uuid
from urllib.parse import unquote

import httpx
import pytest
from domain.notifications import NotificationKind
from storage import notification_feed
from storage.notification_feed import NoticeDraft

A = str(uuid.UUID(int=1))
B = str(uuid.UUID(int=2))


@pytest.fixture(autouse=True)
def _reset_cache():
    notification_feed.forget_local_notices()
    yield
    notification_feed.forget_local_notices()


@pytest.fixture
def supabase(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_test")


def _client(handler):
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


def _record(kind, drafts, handler):
    return asyncio.run(
        notification_feed.record_notices(
            "mp_x", kind, "Fall 1901 Movement", drafts, _client(handler)
        )
    )


def test_orders_due_retires_the_matchs_other_turns_then_inserts(supabase):
    seen = []

    def handler(request):
        seen.append(request)
        if request.method == "DELETE":
            return httpx.Response(204)
        return httpx.Response(201, json=[{"user_id": A}])

    written = _record(
        NotificationKind.ORDERS_DUE,
        [NoticeDraft(A, {"power_name": "France"}), NoticeDraft("guest_1")],
        handler,
    )

    assert written == {A}
    delete, insert = seen
    assert delete.method == "DELETE"
    query = unquote(str(delete.url))
    assert "game_code=eq.mp_x" in query and "kind=eq.orders_due" in query
    assert "turn_label=neq.Fall 1901 Movement" in query
    assert "ignore-duplicates" in insert.headers["Prefer"]
    assert json.loads(insert.content) == [
        {
            "user_id": A,
            "game_code": "mp_x",
            "kind": "orders_due",
            "turn_label": "Fall 1901 Movement",
            "payload": {"power_name": "France"},
        }
    ]


def test_game_over_retires_every_orders_due_notice_of_the_match(supabase):
    seen = []

    def handler(request):
        seen.append(request)
        return httpx.Response(204) if request.method == "DELETE" else httpx.Response(201, json=[])

    _record(NotificationKind.GAME_OVER, [NoticeDraft(A)], handler)

    assert "turn_label" not in str(seen[0].url)


def test_a_failed_retire_writes_nothing(supabase):
    seen = []

    def handler(request):
        seen.append(request)
        return httpx.Response(503)

    assert _record(NotificationKind.ORDERS_DUE, [NoticeDraft(A)], handler) is None
    assert len(seen) == 1


def test_marking_read_is_always_scoped_to_the_account(supabase):
    seen = []

    def handler(request):
        seen.append(request)
        return httpx.Response(204)

    ok = asyncio.run(
        notification_feed.mark_read(
            A, ids=[B, "not-a-uuid"], kind=NotificationKind.ORDERS_DUE, client=_client(handler)
        )
    )

    assert ok
    url = unquote(str(seen[0].url))
    assert f"user_id=eq.{A}" in url and "read_at=is.null" in url
    assert f"id=in.({B})" in url and "not-a-uuid" not in url
    assert "kind=eq.orders_due" in url


def test_guests_hold_no_notices(supabase):
    def handler(request):
        raise AssertionError("no call expected")

    assert asyncio.run(notification_feed.mark_read("guest_1", client=_client(handler))) is False
    assert asyncio.run(notification_feed.list_notices("guest_1", 10, client=_client(handler))) == []
    assert asyncio.run(notification_feed.unread_summary("guest_1", client=_client(handler))) == (
        0,
        [],
    )


def test_the_unread_summary_counts_and_names_the_matches(supabase):
    rows = [{"game_code": "mp_a"}, {"game_code": "mp_b"}, {"game_code": "mp_a"}]
    summary = asyncio.run(
        notification_feed.unread_summary(A, _client(lambda r: httpx.Response(200, json=rows)))
    )
    assert summary == (3, ["mp_a", "mp_b"])
    failed = asyncio.run(
        notification_feed.unread_summary(B, _client(lambda r: httpx.Response(500)))
    )
    assert failed is None


def test_unread_summary_is_cached_invalidated_and_never_caches_errors(supabase):
    calls = 0

    def ok_handler(request):
        nonlocal calls
        calls += 1
        return httpx.Response(200, json=[{"game_code": "mp_a"}])

    c = _client(ok_handler)
    first = asyncio.run(notification_feed.unread_summary(A, c))
    first[1].append("mutated_by_caller")
    second = asyncio.run(notification_feed.unread_summary(A, c))
    assert first[0] == 1 and second == (1, ["mp_a"])
    assert calls == 1

    # Retiring another match does not drop A's entry, but retiring mp_a invalidates A.
    asyncio.run(
        notification_feed.record_notices(
            "mp_other",
            NotificationKind.ORDERS_DUE,
            "Spring 1901 Movement",
            [],
            _client(lambda r: httpx.Response(204)),
        )
    )
    assert asyncio.run(notification_feed.unread_summary(A, c)) == (1, ["mp_a"])
    assert calls == 1

    asyncio.run(
        notification_feed.record_notices(
            "mp_a",
            NotificationKind.GAME_OVER,
            "Fall 1901 Movement",
            [],
            _client(lambda r: httpx.Response(204)),
        )
    )
    assert asyncio.run(notification_feed.unread_summary(A, c)) == (1, ["mp_a"])
    assert calls == 2

    # mark_read invalidates A as well.
    asyncio.run(notification_feed.mark_read(A, client=_client(lambda r: httpx.Response(204))))
    assert asyncio.run(notification_feed.unread_summary(A, c)) == (1, ["mp_a"])
    assert calls == 3

    # Failures are never cached.
    err_calls = 0

    def err_handler(request):
        nonlocal err_calls
        err_calls += 1
        return httpx.Response(503) if err_calls == 1 else httpx.Response(200, json=[])

    ec = _client(err_handler)
    assert asyncio.run(notification_feed.unread_summary(B, ec)) is None
    assert asyncio.run(notification_feed.unread_summary(B, ec)) == (0, [])
    assert err_calls == 2
