"""The in-app notification bell (#683): notices written when a turn resolves, read through
`/api/notifications`, each account seeing and marking only its own. Without Supabase they live
in memory."""

import asyncio
import uuid

import pytest
from domain.game_state import ClockMode
from engine.order_utils import turn_label
from fastapi.testclient import TestClient
from main import app
from services.notifications import feed
from services.turn_service import execute_adjudication
from storage import notification_feed
from storage.store import GAME_SUMMARIES, GAMES
from tests.integration.api.helpers import _seated_game, make_auth_headers

pytestmark = pytest.mark.usefixtures("forget_games_made_by_test")

client = TestClient(app)

HOST = str(uuid.UUID(int=11))
BOB = str(uuid.UUID(int=12))
HOST_HEADERS = make_auth_headers(HOST, "host@example.com")
BOB_HEADERS = make_auth_headers(BOB, "bob@example.com")


@pytest.fixture(autouse=True)
def _empty_feed():
    notification_feed.forget_local_notices()
    yield
    notification_feed.forget_local_notices()


def _match(mode=ClockMode.LIVE):
    """France (host) and Germany (Bob), both signed in, in a match whose pace is `mode`."""
    game_id = _seated_game()
    for part in GAME_SUMMARIES[game_id].participants.values():
        part.user_id = HOST if part.power == "FRANCE" else BOB
    GAMES[game_id].timer_settings.mode = mode
    GAME_SUMMARIES[game_id].name = "Regression"
    return game_id


def _resolve(game_id):
    asyncio.run(execute_adjudication(GAMES[game_id]))


def _feed(headers):
    res = client.get("/api/notifications", headers=headers)
    assert res.status_code == 200, res.text
    return res.json()


@pytest.mark.parametrize("mode", [ClockMode.LIVE, ClockMode.LONG, ClockMode.OFF])
def test_every_pace_tells_the_players_whose_orders_are_due(mode):
    game_id = _match(mode)

    _resolve(game_id)

    for headers, power_name in ((HOST_HEADERS, "French Republic"), (BOB_HEADERS, "German Empire")):
        body = _feed(headers)
        assert body["unread_count"] == 1
        assert body["unread_game_ids"] == [game_id]
        (notice,) = body["notifications"]
        assert notice["kind"] == "orders_due"
        assert notice["game_id"] == game_id
        assert notice["turn"] == "Fall 1901 Movement"
        assert notice["game_name"] == "Regression"
        assert notice["power_name"] == power_name
        assert notice["read"] is False


def test_a_notice_names_nobody_but_the_reader():
    game_id = _match()
    _resolve(game_id)

    (notice,) = _feed(HOST_HEADERS)["notifications"]

    text = str(notice)
    assert "German" not in text and "bob" not in text.lower() and BOB not in text


def test_a_fast_match_keeps_one_orders_due_notice_per_player():
    game_id = _match()
    for _ in range(4):
        _resolve(game_id)

    body = _feed(BOB_HEADERS)
    assert body["unread_count"] == 1
    (notice,) = body["notifications"]
    assert notice["turn"] == turn_label(GAMES[game_id])


def test_resolving_the_same_turn_again_keeps_the_notice_as_read():
    game_id = _match()
    _resolve(game_id)
    client.post("/api/notifications/read", json={"all": True}, headers=BOB_HEADERS)

    asyncio.run(feed.record_turn_notices(GAMES[game_id], "Spring 1901 Movement"))

    assert _feed(BOB_HEADERS)["unread_count"] == 0


def test_finalizing_clears_only_the_callers_orders_due_notice():
    game_id = _match()
    _resolve(game_id)

    res = client.post(
        f"/api/finalize?game_id={game_id}",
        json={"power": "GERMANY", "turn": turn_label(GAMES[game_id]), "force": True},
        headers=BOB_HEADERS,
    )
    assert res.status_code == 200, res.text

    assert _feed(BOB_HEADERS)["unread_count"] == 0
    assert _feed(HOST_HEADERS)["unread_count"] == 1


def test_the_game_ending_retires_orders_due_and_tells_everyone_seated():
    game_id = _match()
    _resolve(game_id)
    game = GAMES[game_id]
    game.winner = "FRANCE"

    asyncio.run(feed.record_turn_notices(game, "Fall 1901 Movement"))

    for headers in (HOST_HEADERS, BOB_HEADERS):
        (notice,) = _feed(headers)["notifications"]
        assert notice["kind"] == "game_over"
        assert notice["turn"] == "Fall 1901 Movement"
        assert notice["winner_name"] == "French Republic"
        assert notice["deadline"] is None


def test_guests_and_surrendered_seats_get_no_notice():
    game_id = _match()
    summary = GAME_SUMMARIES[game_id]
    france = next(p for p in summary.participants.values() if p.power == "FRANCE")
    france.user_id = "guest_123"
    GAMES[game_id].surrendered_powers = ["GERMANY"]

    _resolve(game_id)

    assert _feed(HOST_HEADERS)["notifications"] == []
    assert _feed(BOB_HEADERS)["notifications"] == []


def test_sandboxes_and_drafts_write_no_notices():
    game_id = _match()
    GAME_SUMMARIES[game_id].is_draft = True
    assert not feed.notices_turns(GAMES[game_id])
    GAME_SUMMARIES[game_id].is_draft = False
    GAME_SUMMARIES[game_id].is_sandbox = True
    assert not feed.notices_turns(GAMES[game_id])


def test_a_storage_failure_never_stops_the_turn(monkeypatch):
    game_id = _match()

    async def broken(*args, **kwargs):
        raise RuntimeError("Supabase is down")

    monkeypatch.setattr(feed, "record_notices", broken)
    _resolve(game_id)
    assert turn_label(GAMES[game_id]) == "Fall 1901 Movement"


def test_marking_one_notice_a_match_or_all_read():
    first, second = _match(), _match()
    _resolve(first)
    _resolve(second)
    notices = _feed(BOB_HEADERS)["notifications"]
    assert len(notices) == 2

    res = client.post(
        "/api/notifications/read", json={"ids": [notices[0]["id"]]}, headers=BOB_HEADERS
    )
    assert res.status_code == 200
    assert res.json()["unread_count"] == 1

    res = client.post("/api/notifications/read", json={"game_id": first}, headers=BOB_HEADERS)
    assert res.json()["unread_game_ids"] == ([] if notices[0]["game_id"] == second else [second])

    res = client.post("/api/notifications/read", json={"all": True}, headers=BOB_HEADERS)
    assert res.json() == {"unread_count": 0, "unread_game_ids": []}
    assert client.get("/api/notifications/unread", headers=BOB_HEADERS).json()["unread_count"] == 0


@pytest.mark.parametrize(
    "body",
    [{}, {"all": True, "game_id": "mp_x"}, {"ids": ["a"], "all": True}, {"all": False}],
)
def test_mark_read_takes_exactly_one_target(body):
    res = client.post("/api/notifications/read", json=body, headers=BOB_HEADERS)
    assert res.status_code == 422


def test_signed_out_callers_and_guests_have_no_feed():
    guest = make_auth_headers("guest_abc", "g@example.com")
    for headers in ({}, guest):
        assert client.get("/api/notifications", headers=headers).status_code == 401
        assert client.get("/api/notifications/unread", headers=headers).status_code == 401
        res = client.post("/api/notifications/read", json={"all": True}, headers=headers)
        assert res.status_code == 401


def test_one_player_can_neither_read_nor_mark_another_players_notices():
    game_id = _match()
    _resolve(game_id)
    (host_notice,) = _feed(HOST_HEADERS)["notifications"]
    (bob_notice,) = _feed(BOB_HEADERS)["notifications"]
    assert host_notice["id"] != bob_notice["id"]

    # Bob names the host's notice, the host's match, and asks for everything: only his own move.
    client.post("/api/notifications/read", json={"ids": [host_notice["id"]]}, headers=BOB_HEADERS)
    assert _feed(HOST_HEADERS)["unread_count"] == 1
    client.post(
        "/api/notifications/read",
        json={"all": True, "user_id": HOST},
        headers=BOB_HEADERS,
    )
    assert _feed(HOST_HEADERS)["unread_count"] == 1
    assert _feed(BOB_HEADERS)["unread_count"] == 0
    # A user_id query parameter changes nothing either.
    res = client.get(f"/api/notifications?user_id={HOST}", headers=BOB_HEADERS)
    assert [n["id"] for n in res.json()["notifications"]] == [bob_notice["id"]]


def test_the_players_told_are_pinged_on_their_open_sockets(monkeypatch):
    game_id = _match()
    pinged = []

    async def notify(user_ids):
        pinged.append(sorted(user_ids))

    monkeypatch.setattr(feed.manager, "notify_accounts", notify)
    _resolve(game_id)
    assert pinged == [sorted([HOST, BOB])]


def test_consecutive_resolutions_serialize_record_turn_notices_under_lock(monkeypatch):
    """A delayed resolution A must not delete resolution B's newer `orders_due` notice."""
    game_id = _match()
    game = GAMES[game_id]
    real_record_notices = feed.record_notices

    async def run():
        first_entered = asyncio.Event()
        release_first = asyncio.Event()
        calls = []

        async def staggered_record_notices(code, kind, turn, drafts, client=None):
            calls.append(turn)
            if len(calls) == 1:
                first_entered.set()
                await release_first.wait()
            return await real_record_notices(code, kind, turn, drafts, client=client)

        monkeypatch.setattr(feed, "record_notices", staggered_record_notices)

        task_a = asyncio.create_task(
            execute_adjudication(game, expected_turn="Spring 1901 Movement")
        )
        await asyncio.wait_for(first_entered.wait(), timeout=2.0)

        # Resolution B starts while A is still inside record_notices.
        task_b = asyncio.create_task(execute_adjudication(game, expected_turn="Fall 1901 Movement"))
        await asyncio.sleep(0.05)

        # Release A; both tasks complete.
        release_first.set()
        await asyncio.wait_for(asyncio.gather(task_a, task_b), timeout=2.0)

        assert calls == ["Fall 1901 Movement", "Spring 1902 Movement"]

    # Default Spring 1901 -> Fall 1901 -> Spring 1902 (unless adjustments occur); assert live turn.
    asyncio.run(run())
    expected_turn = turn_label(game)
    for headers in (HOST_HEADERS, BOB_HEADERS):
        body = _feed(headers)
        assert body["unread_count"] == 1
        (notice,) = body["notifications"]
        assert notice["kind"] == "orders_due"
        assert notice["turn"] == expected_turn


def test_accepting_a_draw_retires_orders_due_and_sends_game_over_notice():
    """Unanimous draw acceptance retires `orders_due` and writes `game_over` for seated players."""
    game_id = _match()
    _resolve(game_id)
    draw_turn = turn_label(GAMES[game_id])

    res = client.post(
        f"/api/games/{game_id}/draw/propose",
        json={"power": "FRANCE", "powers": []},
        headers=HOST_HEADERS,
    )
    assert res.status_code == 200, res.text

    res = client.post(
        f"/api/games/{game_id}/draw/accept",
        json={"power": "GERMANY"},
        headers=BOB_HEADERS,
    )
    assert res.status_code == 200, res.text

    for headers in (HOST_HEADERS, BOB_HEADERS):
        body = _feed(headers)
        assert body["unread_count"] == 1
        (notice,) = body["notifications"]
        assert notice["kind"] == "game_over"
        assert notice["turn"] == draw_turn
        assert notice["winner_name"] is None
        assert set(notice["draw_powers"]) == {"French Republic", "German Empire"}
        assert notice["deadline"] is None


def test_persisted_unread_endpoint_caches_until_marked_read_and_fails_closed(monkeypatch):
    calls: list[str] = []
    fail_unread = False

    async def fake_postgrest(op, method, url, ok_codes, **kwargs):
        calls.append(op)
        if op == "notifications_unread":
            if fail_unread:
                return None
            return [{"game_code": "mp_cached"}]
        if op == "notifications_mark_read":
            return []
        if op == "notifications_list":
            await asyncio.sleep(0)
            return []
        return []

    monkeypatch.setattr(notification_feed, "is_persistence_enabled", lambda: True)
    monkeypatch.setattr(notification_feed, "postgrest_request", fake_postgrest)

    # First two unread polls hit Supabase once.
    r1 = client.get("/api/notifications/unread", headers=HOST_HEADERS)
    r2 = client.get("/api/notifications/unread", headers=HOST_HEADERS)
    assert r1.status_code == 200 and r2.status_code == 200
    assert r1.json() == {"unread_count": 1, "unread_game_ids": ["mp_cached"]}
    assert r2.json() == {"unread_count": 1, "unread_game_ids": ["mp_cached"]}
    assert calls.count("notifications_unread") == 1

    # Marking read invalidates and refreshes the cached count.
    r3 = client.post("/api/notifications/read", json={"all": True}, headers=HOST_HEADERS)
    assert r3.status_code == 200
    assert calls.count("notifications_mark_read") == 1
    assert calls.count("notifications_unread") == 2

    # A Supabase error returns 503 and is not cached for subsequent reads.
    fail_unread = True
    client.post("/api/notifications/read", json={"all": True}, headers=HOST_HEADERS)
    r_err = client.get("/api/notifications/unread", headers=HOST_HEADERS)
    assert r_err.status_code == 503
    fail_unread = False
    r_ok = client.get("/api/notifications/unread", headers=HOST_HEADERS)
    assert r_ok.status_code == 200
    assert r_ok.json() == {"unread_count": 1, "unread_game_ids": ["mp_cached"]}


def test_get_notifications_fetches_list_and_unread_summary_concurrently(monkeypatch):
    both_entered = asyncio.Event()
    entered = 0

    async def fake_list(user_id, limit, offset=0, client=None):
        nonlocal entered
        entered += 1
        if entered == 2:
            both_entered.set()
        await asyncio.wait_for(both_entered.wait(), timeout=1.0)
        return []

    async def fake_unread(user_id, client=None):
        nonlocal entered
        entered += 1
        if entered == 2:
            both_entered.set()
        await asyncio.wait_for(both_entered.wait(), timeout=1.0)
        return 2, ["mp_a"]

    monkeypatch.setattr("api.notification_feed.list_notices", fake_list)
    monkeypatch.setattr("api.notification_feed.unread_summary", fake_unread)

    res = client.get("/api/notifications", headers=HOST_HEADERS)
    assert res.status_code == 200
    assert res.json() == {
        "unread_count": 2,
        "unread_game_ids": ["mp_a"],
        "notifications": [],
        "has_more": False,
    }
