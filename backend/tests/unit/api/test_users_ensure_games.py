"""Unit tests for _ensure_user_games_loaded concurrency and profile hydration (#863)."""

import asyncio

from api import users
from domain.game_state import BoardPreview, GameParticipant, MultiplayerGameSummary
from scenarios.presets import build_scenario
from storage import store, supabase


def test_ensure_user_games_loaded_does_not_overwrite_live_summary(monkeypatch):
    async def _run() -> None:
        user_id = "11111111-1111-1111-1111-111111111111"
        gid = "mp_live_race"
        read_entered = asyncio.Event()
        release_read = asyncio.Event()

        stale_summary = MultiplayerGameSummary(
            game_id=gid,
            name="Stale DB Snapshot",
            status="waiting",
            created_at="2026-11-13T00:00:00Z",
        )
        live_summary = MultiplayerGameSummary(
            game_id=gid,
            name="Live In-Memory State",
            status="active",
            created_at="2026-11-13T00:00:00Z",
            board=BoardPreview(ownership={}, units=[]),
        )

        monkeypatch.setattr(supabase, "is_persistence_enabled", lambda: True)

        async def _noop_refresh() -> None:
            return None

        async def _fake_user_game_ids(_uid: str) -> list[str]:
            return [gid]

        async def _fake_load_summaries(_codes: list[str]) -> dict[str, MultiplayerGameSummary]:
            read_entered.set()
            await release_read.wait()
            return {gid: stale_summary}

        monkeypatch.setattr(users, "refresh_lobby_summaries", _noop_refresh)
        monkeypatch.setattr(users, "load_user_game_ids_from_db", _fake_user_game_ids)
        monkeypatch.setattr(users, "load_summaries_by_room_codes_from_db", _fake_load_summaries)
        monkeypatch.delitem(store.GAMES, gid, raising=False)
        monkeypatch.delitem(store.GAME_SUMMARIES, gid, raising=False)

        load_task = asyncio.create_task(users._ensure_user_games_loaded(user_id))
        await read_entered.wait()

        # Cold-load and mutate the game in memory while the DB summary read is in flight.
        store.GAMES[gid] = build_scenario("standard_1901", "FRANCE", gid)
        store.GAME_SUMMARIES[gid] = live_summary

        release_read.set()
        try:
            await load_task
            assert store.GAME_SUMMARIES[gid] is live_summary
            assert store.GAME_SUMMARIES[gid].status == "active"
            assert store.GAME_SUMMARIES[gid].board is not None
        finally:
            store.GAMES.pop(gid, None)
            store.GAME_SUMMARIES.pop(gid, None)

    asyncio.run(_run())


def test_ensure_user_games_loaded_batch_loads_profiles_before_hydration(monkeypatch):
    async def _run() -> None:
        viewer_id = "11111111-1111-1111-1111-111111111111"
        other_id = "22222222-2222-2222-2222-222222222222"
        gid = "mp_profile_hydrate"
        loaded_batches: list[set[str]] = []

        summary = MultiplayerGameSummary(
            game_id=gid,
            name="Profile Hydration Test",
            status="active",
            created_at="2026-11-13T00:00:00Z",
            participants={
                "FRANCE": GameParticipant(
                    user_id=other_id,
                    power="FRANCE",
                    display_name="Envoy",
                    joined_at="2026-11-13T00:00:00Z",
                )
            },
        )

        monkeypatch.setattr(supabase, "is_persistence_enabled", lambda: True)
        monkeypatch.delitem(store.GAMES, gid, raising=False)
        monkeypatch.delitem(store.GAME_SUMMARIES, gid, raising=False)
        monkeypatch.delitem(store.PROFILE_NAMES, other_id, raising=False)

        async def _noop_refresh() -> None:
            return None

        async def _fake_user_game_ids(_uid: str) -> list[str]:
            return [gid]

        async def _fake_load_summaries(_codes: list[str]) -> dict[str, MultiplayerGameSummary]:
            return {gid: summary}

        async def _fake_ensure_profiles_loaded(ids: set[str]) -> None:
            loaded_batches.append(set(ids))
            if other_id in ids:
                store.PROFILE_NAMES[other_id] = "Napoleon"

        monkeypatch.setattr(users, "refresh_lobby_summaries", _noop_refresh)
        monkeypatch.setattr(users, "load_user_game_ids_from_db", _fake_user_game_ids)
        monkeypatch.setattr(users, "load_summaries_by_room_codes_from_db", _fake_load_summaries)
        monkeypatch.setattr(users, "ensure_profiles_loaded", _fake_ensure_profiles_loaded)

        try:
            await users._ensure_user_games_loaded(viewer_id)
            assert loaded_batches == [{other_id}]
            assert store.GAME_SUMMARIES[gid].participants["FRANCE"].display_name == "Napoleon"
        finally:
            store.GAME_SUMMARIES.pop(gid, None)
            store.PROFILE_NAMES.pop(other_id, None)

    asyncio.run(_run())
