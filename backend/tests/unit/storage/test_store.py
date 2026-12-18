"""Unit tests for shared store helpers: resolve_game_with_summary, delete_game_everywhere, is_private_sandbox."""

import asyncio
from unittest.mock import AsyncMock

import pytest
from domain.game_state import GameBan, MultiplayerGameSummary
from fastapi import HTTPException
from scenarios.presets import build_scenario
from storage import store, supabase
from storage.store import (
    GAME_SUMMARIES,
    GAMES,
    PRIVATE_SANDBOXES,
    delete_game_everywhere,
    is_private_sandbox,
    persist_game,
    resolve_game_with_summary,
)


def test_is_private_sandbox_recognizes_prefix_and_registry(monkeypatch):
    monkeypatch.setitem(PRIVATE_SANDBOXES, "custom_copy", ("mp_1", "FRANCE"))
    assert is_private_sandbox("sbx_12345678") is True
    assert is_private_sandbox("custom_copy") is True
    assert is_private_sandbox("mp_123456") is False
    assert is_private_sandbox(None) is False
    assert is_private_sandbox("") is False


def test_resolve_game_with_summary_returns_pair_or_404(monkeypatch):
    gid = "mp_store_helper"
    game = build_scenario("standard_1901", "FRANCE", gid)
    summary = MultiplayerGameSummary(
        game_id=gid,
        name="Helper Test",
        created_at="2026-11-13T00:00:00Z",
    )
    monkeypatch.setitem(GAMES, gid, game)
    monkeypatch.setitem(GAME_SUMMARIES, gid, summary)

    resolved_game, resolved_summary = asyncio.run(resolve_game_with_summary(gid))
    assert resolved_game is game
    assert resolved_summary is summary

    monkeypatch.delitem(GAME_SUMMARIES, gid)
    with pytest.raises(HTTPException) as exc:
        asyncio.run(resolve_game_with_summary(gid))
    assert exc.value.status_code == 404


def test_delete_game_everywhere_evicts_memory_and_deletes_db(monkeypatch):
    gid = "mp_delete_everywhere"
    monkeypatch.setitem(GAMES, gid, build_scenario("standard_1901", "FRANCE", gid))
    monkeypatch.setitem(
        GAME_SUMMARIES,
        gid,
        MultiplayerGameSummary(game_id=gid, name="Del", created_at="2026-11-13T00:00:00Z"),
    )
    delete_mock = AsyncMock(return_value=True)
    monkeypatch.setattr(supabase, "is_persistence_enabled", lambda: True)
    monkeypatch.setattr(supabase, "delete_game_from_db", delete_mock)

    asyncio.run(delete_game_everywhere(gid))

    assert gid not in store.GAMES
    assert gid not in store.GAME_SUMMARIES
    delete_mock.assert_awaited_once_with(gid)


def test_persist_game_syncs_bans_for_ban_unban_and_reban(monkeypatch):
    """Issue #859: bans, unbans, and re-bans of former players must trigger sync_participants=True."""
    gid = "mp_ban_sig_test"
    host_id = "11111111-1111-1111-1111-111111111111"
    former_id = "22222222-2222-2222-2222-222222222222"
    game = build_scenario("standard_1901", "FRANCE", gid)
    summary = MultiplayerGameSummary(
        game_id=gid,
        name="Ban Sig Test",
        created_at="2026-11-13T00:00:00Z",
    )
    monkeypatch.setitem(GAMES, gid, game)
    monkeypatch.setitem(GAME_SUMMARIES, gid, summary)
    monkeypatch.setattr(store, "_LAST_PARTICIPANTS_SIG", {})

    save_mock = AsyncMock(return_value=True)
    monkeypatch.setattr(supabase, "is_persistence_enabled", lambda: True)
    monkeypatch.setattr(supabase, "save_game_to_db", save_mock)

    # Initial persist establishes baseline signature.
    asyncio.run(persist_game(gid))
    assert save_mock.call_args.kwargs["sync_participants"] is True

    # No-op persist skips seat/ban sync.
    asyncio.run(persist_game(gid))
    assert save_mock.call_args.kwargs["sync_participants"] is False

    # Host bans a former (non-seated) player.
    summary.bans = [
        GameBan(
            user_id=former_id,
            reason="host_ban",
            banned_by=host_id,
            banned_at="2026-11-13T01:00:00Z",
        )
    ]
    asyncio.run(persist_game(gid))
    assert save_mock.call_args.kwargs["sync_participants"] is True

    # Unchanged ban list skips sync.
    asyncio.run(persist_game(gid))
    assert save_mock.call_args.kwargs["sync_participants"] is False

    # Host unbans the player (sets lifted_by / lifted_at).
    summary.bans[0].lifted_by = host_id
    summary.bans[0].lifted_at = "2026-11-13T02:00:00Z"
    asyncio.run(persist_game(gid))
    assert save_mock.call_args.kwargs["sync_participants"] is True

    # Host re-bans the player (new banned_at, lifted fields cleared).
    summary.bans[0] = GameBan(
        user_id=former_id,
        reason="host_ban",
        banned_by=host_id,
        banned_at="2026-11-13T03:00:00Z",
        lifted_by=None,
        lifted_at=None,
    )
    asyncio.run(persist_game(gid))
    assert save_mock.call_args.kwargs["sync_participants"] is True


def test_participants_signature_handles_multiple_bans_with_none_fields():
    """Sorting bans with None fields (e.g. banned_by=None on surrender bans) must not raise TypeError."""
    gid = "mp_ban_sort_test"
    game = build_scenario("standard_1901", "FRANCE", gid)
    summary = MultiplayerGameSummary(
        game_id=gid,
        name="Ban Sort Test",
        created_at="2026-11-13T00:00:00Z",
        bans=[
            GameBan(
                user_id="33333333-3333-3333-3333-333333333333",
                reason="surrender",
                banned_by=None,
                banned_at="2026-11-13T01:00:00Z",
            ),
            GameBan(
                user_id="22222222-2222-2222-2222-222222222222",
                reason="host_ban",
                banned_by="11111111-1111-1111-1111-111111111111",
                banned_at="2026-11-13T02:00:00Z",
            ),
        ],
    )
    sig_a = store._participants_signature(summary, game)
    summary.bans.reverse()
    sig_b = store._participants_signature(summary, game)
    assert sig_a == sig_b
