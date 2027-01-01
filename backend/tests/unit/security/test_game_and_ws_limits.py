"""Unit tests for public launch rate limits, WebSocket guards, lobby cache, and LRU unloading."""

from __future__ import annotations

import re
from pathlib import Path
from unittest.mock import patch

import pytest
from domain.game_state import GameState, MultiplayerGameSummary
from fastapi import HTTPException
from security.game_limits import (
    CREATE_GAME_RATE_LIMIT,
    MAX_HOSTED_GAMES_PER_USER,
    check_create_game_limits,
    reset_create_game_limits,
)
from security.ws_limits import (
    MAX_WS_CONNECTIONS_GLOBAL,
    SocketConnectionTracker,
    SocketMessageRateLimiter,
)
from storage import store
from ws import connection_manager as cm


def _summary(
    game_id: str, creator_id: str = "u1", status: str = "pregame"
) -> MultiplayerGameSummary:
    return MultiplayerGameSummary(
        game_id=game_id,
        name=f"Game {game_id}",
        map_id="europe_1901",
        status=status,
        season="Spring",
        year=1901,
        phase="Movement",
        created_by="",
        creator_id=creator_id,
        created_at="2026-01-01T00:00:00+00:00",
        participants={},
        finalized_powers=[],
        is_sandbox=False,
        is_private=False,
        has_passcode=False,
    )


def _dummy_state(game_id: str) -> GameState:
    return GameState(
        game_id=game_id,
        map_id="europe_1901",
        season="Spring",
        year=1901,
        phase="Movement",
        units=[],
        centers={},
        ownership={},
        orders={},
    )


def test_create_game_burst_rate_limit():
    reset_create_game_limits()
    try:
        for _ in range(CREATE_GAME_RATE_LIMIT):
            check_create_game_limits("user_burst", [])
        with pytest.raises(HTTPException) as exc:
            check_create_game_limits("user_burst", [])
        assert exc.value.status_code == 429
        # A different user is unaffected.
        check_create_game_limits("user_other", [])
    finally:
        reset_create_game_limits()


@pytest.mark.parametrize("open_status", ["pregame", "waiting", "active"])
def test_create_game_open_hosted_cap(monkeypatch, open_status):
    import security.game_limits as game_limits

    reset_create_game_limits()
    monkeypatch.setattr(game_limits, "MAX_HOSTED_GAMES_PER_USER", MAX_HOSTED_GAMES_PER_USER)
    try:
        summaries = [
            _summary(f"g{i}", creator_id="user_cap", status=open_status)
            for i in range(MAX_HOSTED_GAMES_PER_USER)
        ]
        with pytest.raises(HTTPException) as exc:
            check_create_game_limits("user_cap", summaries)
        assert exc.value.status_code == 429
        # Completed games do not count toward open hosted cap.
        completed = [
            _summary(f"c{i}", creator_id="user_done", status="completed")
            for i in range(MAX_HOSTED_GAMES_PER_USER)
        ]
        check_create_game_limits("user_done", completed)
    finally:
        reset_create_game_limits()


def test_socket_connection_tracker_caps_and_release():
    tracker = SocketConnectionTracker(max_per_ip=2, max_global=3)
    assert tracker.try_acquire("1.1.1.1") is True
    assert tracker.try_acquire("1.1.1.1") is True
    assert tracker.try_acquire("1.1.1.1") is False  # Per-IP cap
    assert tracker.try_acquire("2.2.2.2") is True
    assert tracker.try_acquire("3.3.3.3") is False  # Global cap
    tracker.release("1.1.1.1")
    assert tracker.try_acquire("1.1.1.1") is True
    tracker.release("1.1.1.1")
    tracker.release("1.1.1.1")
    tracker.release("2.2.2.2")
    assert tracker.total == 0
    assert tracker.by_ip == {}


def test_socket_cap_leaves_cloud_run_slots_for_http():
    root = Path(__file__).resolve().parents[4]
    terraform = (root / "terraform/main.tf").read_text(encoding="utf-8")
    workflow = (root / ".github/workflows/ci.yml").read_text(encoding="utf-8")
    in_terraform = re.search(r"max_instance_request_concurrency\s*=\s*(\d+)", terraform)
    in_workflow = re.search(r"^\s*--concurrency (\d+)", workflow, re.MULTILINE)
    assert in_terraform and in_workflow
    assert in_terraform[1] == in_workflow[1]
    assert int(in_workflow[1]) - MAX_WS_CONNECTIONS_GLOBAL >= 100


def test_socket_connection_tracker_groups_ipv6_by_64():
    tracker = SocketConnectionTracker(max_per_ip=2, max_global=10)
    assert tracker.try_acquire("2001:db8:abcd:1234::1") is True
    assert tracker.try_acquire("2001:db8:abcd:1234::2") is True
    assert tracker.try_acquire("2001:db8:abcd:1234::ff") is False
    # Different /64 gets its own bucket.
    assert tracker.try_acquire("2001:db8:abcd:5678::1") is True
    tracker.release("2001:db8:abcd:1234::99")
    assert tracker.try_acquire("2001:db8:abcd:1234::3") is True


def test_socket_message_rate_limiter(monkeypatch):
    clock = {"now": 100.0}
    monkeypatch.setattr("security.ws_limits.time.monotonic", lambda: clock["now"])
    limiter = SocketMessageRateLimiter(limit=3, window=10.0)
    assert limiter.allow() is True
    assert limiter.allow() is True
    assert limiter.allow() is True
    assert limiter.allow() is False
    clock["now"] += 11.0
    assert limiter.allow() is True


def test_lobby_update_payload_cache_ttl_and_invalidation(monkeypatch):
    clock = {"now": 500.0}
    monkeypatch.setattr(cm.time, "monotonic", lambda: clock["now"])
    cm.invalidate_lobby_payload_cache()

    calls = 0

    def counting_public():
        nonlocal calls
        calls += 1
        return []

    monkeypatch.setattr(cm, "public_summaries", counting_public)
    p1 = cm.build_lobby_update_payload(use_cache=True)
    p2 = cm.build_lobby_update_payload(use_cache=True)
    assert p1 is p2
    assert calls == 1

    clock["now"] += cm.LOBBY_PAYLOAD_TTL_SECONDS + 0.1
    cm.build_lobby_update_payload(use_cache=True)
    assert calls == 2

    cm.invalidate_lobby_payload_cache()
    cm.build_lobby_update_payload(use_cache=True)
    assert calls == 3


def test_check_game_capacity_lru_unloads_idle_persisted_games_and_keeps_summaries(monkeypatch):
    old_id, connected_id, unsaved_id, recent_id = "lru_old", "lru_conn", "lru_unsaved", "lru_recent"
    ids = (old_id, connected_id, unsaved_id, recent_id)
    games = {gid: _dummy_state(gid) for gid in ids}
    summaries = {gid: _summary(gid, status="active") for gid in ids}
    last_access = {gid: float(i + 1) for i, gid in enumerate(ids)}
    monkeypatch.setattr(store, "GAMES", games)
    monkeypatch.setattr(store, "GAME_SUMMARIES", summaries)
    monkeypatch.setattr(store, "GAME_LAST_ACCESS", last_access)
    store.UNSAVED_GAMES.add(unsaved_id)
    try:
        with (
            patch.object(store.supabase, "is_persistence_enabled", return_value=True),
            patch.object(store, "MAX_ACTIVE_GAMES", len(games)),
            patch("storage.capacity._has_connections_fn", lambda gid: gid == connected_id),
        ):
            store.check_game_capacity()

        # Oldest idle persisted game is unloaded from GAMES, but its summary stays for the lobby.
        assert old_id not in games
        assert old_id in summaries
        # Connected, unsaved, and more recent games stay loaded.
        assert connected_id in games
        assert unsaved_id in games
        assert recent_id in games
    finally:
        store.UNSAVED_GAMES.discard(unsaved_id)
