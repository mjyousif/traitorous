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

    assert asyncio.run(delete_game_everywhere(gid)) is True

    assert gid not in store.GAMES
    assert gid not in store.GAME_SUMMARIES
    delete_mock.assert_awaited_once_with(gid)


def test_delete_game_everywhere_keeps_memory_when_db_delete_fails(monkeypatch):
    from storage.game_results import RESULTS_BY_GAME

    gid = "mp_delete_fails"
    game = build_scenario("standard_1901", "FRANCE", gid)
    summary = MultiplayerGameSummary(game_id=gid, name="Keep", created_at="2026-11-13T00:00:00Z")
    sentinel_record = object()
    monkeypatch.setitem(GAMES, gid, game)
    monkeypatch.setitem(GAME_SUMMARIES, gid, summary)
    monkeypatch.setitem(RESULTS_BY_GAME, gid, sentinel_record)

    delete_mock = AsyncMock(return_value=False)
    monkeypatch.setattr(supabase, "is_persistence_enabled", lambda: True)
    monkeypatch.setattr(supabase, "delete_game_from_db", delete_mock)

    assert asyncio.run(delete_game_everywhere(gid)) is False

    assert store.GAMES[gid] is game
    assert store.GAME_SUMMARIES[gid] is summary
    assert RESULTS_BY_GAME[gid] is sentinel_record
    delete_mock.assert_awaited_once_with(gid)


def test_delete_game_everywhere_skips_db_for_private_sandbox(monkeypatch):
    sbx_id = "sbx_ephemeral"
    monkeypatch.setitem(GAMES, sbx_id, build_scenario("standard_1901", "FRANCE", sbx_id))
    monkeypatch.setitem(PRIVATE_SANDBOXES, sbx_id, ("mp_parent", "FRANCE"))
    delete_mock = AsyncMock(return_value=False)
    monkeypatch.setattr(supabase, "is_persistence_enabled", lambda: True)
    monkeypatch.setattr(supabase, "delete_game_from_db", delete_mock)

    assert asyncio.run(delete_game_everywhere(sbx_id)) is True

    assert sbx_id not in store.GAMES
    assert sbx_id not in store.PRIVATE_SANDBOXES
    delete_mock.assert_not_awaited()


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


def test_delete_game_everywhere_waits_for_inflight_persist_game(monkeypatch):
    async def _run() -> None:
        gid = "mp_del_race"
        db_rows: set[str] = {gid}
        save_entered = asyncio.Event()
        release_save = asyncio.Event()
        delete_called = asyncio.Event()

        monkeypatch.setitem(GAMES, gid, build_scenario("standard_1901", "FRANCE", gid))
        monkeypatch.setitem(
            GAME_SUMMARIES,
            gid,
            MultiplayerGameSummary(game_id=gid, name="Race", created_at="2026-11-13T00:00:00Z"),
        )
        monkeypatch.setattr(supabase, "is_persistence_enabled", lambda: True)

        async def _fake_save_game_to_db(game_id: str, **_kwargs) -> bool:
            save_entered.set()
            await release_save.wait()
            # Simulate upsert landing in Postgres after the HTTP round-trip.
            db_rows.add(game_id)
            if game_id not in getattr(supabase, "DELETING_GAMES", set()):
                supabase.GAME_DB_IDS[game_id] = "uuid-resurrected"
            return True

        async def _fake_delete_game_from_db(game_id: str) -> bool:
            delete_called.set()
            db_rows.discard(game_id)
            supabase.GAME_DB_IDS.pop(game_id, None)
            return True

        monkeypatch.setattr(supabase, "save_game_to_db", _fake_save_game_to_db)
        monkeypatch.setattr(supabase, "delete_game_from_db", _fake_delete_game_from_db)

        save_task = asyncio.create_task(store.persist_game(gid))
        await save_entered.wait()

        delete_task = asyncio.create_task(delete_game_everywhere(gid))
        await asyncio.sleep(0.02)

        # Delete must wait for the in-flight upsert so the upsert cannot resurrect the row.
        assert not delete_called.is_set()

        release_save.set()
        await asyncio.gather(save_task, delete_task)

        assert gid not in db_rows
        assert gid not in store.GAMES
        assert gid not in store.GAME_SUMMARIES
        assert gid not in supabase.GAME_DB_IDS

    asyncio.run(_run())


def test_save_game_to_db_skips_game_db_id_and_participants_when_deleting(monkeypatch):
    async def _run() -> None:
        gid = "mp_123456"
        state = build_scenario("standard_1901", "FRANCE", gid)
        summary = MultiplayerGameSummary(
            game_id=gid, name="Deleting", created_at="2026-11-13T00:00:00Z"
        )
        monkeypatch.setattr(supabase, "is_persistence_enabled", lambda: True)
        monkeypatch.setattr(supabase, "get_supabase_url", lambda: "https://example.supabase.co")
        monkeypatch.setattr(supabase, "get_headers", lambda: {"apikey": "test"})
        monkeypatch.delitem(supabase.GAME_DB_IDS, gid, raising=False)

        sync_mock = AsyncMock(return_value=True)
        monkeypatch.setattr(supabase, "sync_participants_to_db", sync_mock)

        class _FakeResp:
            status_code = 201
            content = b'[{"id": "uuid-from-upsert"}]'
            text = ""

            def json(self):
                return [{"id": "uuid-from-upsert"}]

        async def _fake_execute_http(*_args, **_kwargs):
            # Delete starts while the HTTP POST is in flight.
            supabase.DELETING_GAMES.add(gid)
            return _FakeResp()

        monkeypatch.setattr(supabase, "_execute_http", _fake_execute_http)
        try:
            saved = await supabase.save_game_to_db(
                game_id=gid, state=state, summary=summary, sync_participants=True
            )
        finally:
            supabase.DELETING_GAMES.discard(gid)

        assert saved is False
        assert gid not in supabase.GAME_DB_IDS
        sync_mock.assert_not_awaited()

    asyncio.run(_run())
