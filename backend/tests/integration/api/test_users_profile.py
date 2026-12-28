"""Integration tests for `/api/users/{username|me}/{profile,games,stats}`."""

import asyncio
import time
from unittest.mock import AsyncMock

import pytest
from domain.game_state import GameParticipant, MultiplayerGameSummary
from fastapi.testclient import TestClient
from main import app
from scenarios.dev_campaigns import (
    build_one_turn_from_win_history,
    build_one_turn_from_win_scenario,
)
from storage.completed_stats import COMPLETED_STATS_CACHE
from storage.phases import replace_all_phases
from storage.profiles import PROFILE_META, PROFILE_NAMES
from storage.store import GAME_SUMMARIES, GAMES
from storage.supabase_codec import LoadedGame

from .helpers import _auth_headers

client = TestClient(app)


@pytest.fixture
def clean_profile_state():
    prev_games = dict(GAMES)
    prev_summaries = dict(GAME_SUMMARIES)
    prev_names = dict(PROFILE_NAMES)
    prev_meta = dict(PROFILE_META)
    prev_cache = dict(COMPLETED_STATS_CACHE)
    yield
    GAMES.clear()
    GAMES.update(prev_games)
    GAME_SUMMARIES.clear()
    GAME_SUMMARIES.update(prev_summaries)
    PROFILE_NAMES.clear()
    PROFILE_NAMES.update(prev_names)
    PROFILE_META.clear()
    PROFILE_META.update(prev_meta)
    COMPLETED_STATS_CACHE.clear()
    COMPLETED_STATS_CACHE.update(prev_cache)


def test_me_profile_requires_auth_and_works_with_zero_games(clean_profile_state):
    assert client.get("/api/users/me/profile").status_code == 401
    assert client.get("/api/users/me/games").status_code == 401
    assert client.get("/api/users/me/stats").status_code == 401

    uid = "00000000-0000-0000-0000-00000000a601"
    PROFILE_NAMES[uid] = "Bismarck"
    headers = _auth_headers(uid, "bismarck@example.test")

    prof_res = client.get("/api/users/me/profile", headers=headers)
    assert prof_res.status_code == 200
    prof = prof_res.json()
    assert prof["is_self"] is True
    assert prof["display_name"] == "Bismarck"
    assert set(prof.keys()) == {"username", "display_name", "avatar_url", "joined_at", "is_self"}

    games_res = client.get("/api/users/me/games", headers=headers)
    assert games_res.status_code == 200
    games = games_res.json()
    assert games["shared_games"] == []
    assert games["historical_games"]["total"] == 0

    stats_res = client.get("/api/users/me/stats", headers=headers)
    assert stats_res.status_code == 200
    assert stats_res.json()["games_played"] == 0


def test_user_profile_aggregates_real_completed_campaign_stats(clean_profile_state):
    alice_id = "00000000-0000-0000-0000-00000000a602"
    bob_id = "00000000-0000-0000-0000-00000000b603"
    PROFILE_NAMES[alice_id] = "Napoleon"
    PROFILE_NAMES[bob_id] = "Metternich"
    alice_h = _auth_headers(alice_id, "napoleon@example.test")
    bob_h = _auth_headers(bob_id, "metternich@example.test")

    gid = "mp_win_campaign"
    state = build_one_turn_from_win_scenario("FRANCE", gid)
    GAMES[gid] = state
    replace_all_phases(gid, build_one_turn_from_win_history(gid))
    GAME_SUMMARIES[gid] = MultiplayerGameSummary(
        game_id=gid,
        name="Continental Finale",
        status="active",
        season=state.season,
        year=state.year,
        phase=state.phase,
        creator_id=alice_id,
        created_at="2026-11-01T00:00:00Z",
        participants={
            "FRANCE": GameParticipant(
                user_id=alice_id,
                display_name="Napoleon",
                power="FRANCE",
                joined_at="2026-11-01T00:00:00Z",
            ),
            "ITALY": GameParticipant(
                user_id=bob_id,
                display_name="Metternich",
                power="ITALY",
                joined_at="2026-11-01T00:00:00Z",
            ),
        },
    )

    # Resolve the winning move (TYS -> NAP gives France 18 SCs).
    adj = client.post(f"/api/adjudicate?game_id={gid}", headers=alice_h)
    assert adj.status_code == 200
    assert adj.json()["winner"] == "FRANCE"

    # Also seed an active shared lobby game between Napoleon & Metternich.
    shared_gid = client.post(
        "/api/games",
        headers=alice_h,
        json={"name": "Next Congress", "creator_power": "AUSTRIA"},
    ).json()["game_id"]
    assert (
        client.post(
            f"/api/games/{shared_gid}/join",
            headers=bob_h,
            json={"power": "RUSSIA"},
        ).status_code
        == 200
    )

    # Bob views Napoleon's public profile across the 3 endpoints.
    pub_prof = client.get("/api/users/Napoleon/profile", headers=bob_h)
    assert pub_prof.status_code == 200
    assert pub_prof.json()["is_self"] is False
    assert pub_prof.json()["display_name"] == "Napoleon"

    pub_stats = client.get("/api/users/Napoleon/stats", headers=bob_h)
    assert pub_stats.status_code == 200
    stats = pub_stats.json()
    assert stats["games_played"] == 1
    assert stats["solos"] == 1
    assert stats["win_rate"] == 100.0
    assert stats["survival_rate"] == 100.0
    assert stats["favorite_nation"] == "FRANCE"
    assert stats["units_created"] > 0

    pub_games = client.get("/api/users/Napoleon/games", headers=bob_h)
    assert pub_games.status_code == 200
    games = pub_games.json()
    assert len(games["shared_games"]) == 2
    assert games["shared_games"][0]["game_id"] == shared_gid
    assert games["shared_games"][1]["game_id"] == gid
    assert games["shared_games"][1]["outcome"] == "Solo"

    assert games["historical_games"]["total"] == 1
    hist_item = games["historical_games"]["items"][0]
    assert hist_item["game_id"] == gid
    assert hist_item["power"] == "FRANCE"
    assert hist_item["final_sc_count"] == 18
    assert hist_item["result"] == "Solo"

    # Napoleon views his own profile via /users/Napoleon/*: is_self=True & shared_games=[].
    self_prof = client.get("/api/users/Napoleon/profile", headers=alice_h)
    assert self_prof.status_code == 200
    assert self_prof.json()["is_self"] is True
    self_games = client.get("/api/users/Napoleon/games", headers=alice_h)
    assert self_games.status_code == 200
    assert self_games.json()["shared_games"] == []

    # Unknown user returns 404 on all 3 endpoints.
    assert client.get("/api/users/NoSuchEnvoy/profile").status_code == 404
    assert client.get("/api/users/NoSuchEnvoy/games").status_code == 404
    assert client.get("/api/users/NoSuchEnvoy/stats").status_code == 404


def test_profile_and_games_endpoints_avoid_heavy_game_loads(clean_profile_state, monkeypatch):
    from api import users as users_api
    from storage import supabase

    uid = "00000000-0000-0000-0000-00000000a688"
    headers = _auth_headers(uid, "richelieu@example.test")
    PROFILE_NAMES[uid] = "Richelieu"
    PROFILE_META[uid] = {"avatar_url": "/portraits/foch.jpg", "created_at": "2026-10-01T00:00:00Z"}

    summary = MultiplayerGameSummary(
        game_id="batch_summary_1",
        name="Thirty Years",
        status="completed",
        winner="FRANCE",
        season="Fall",
        year=1905,
        phase="Movement",
        creator_id=uid,
        created_at="2026-10-02T00:00:00Z",
        participants={
            "FRANCE": GameParticipant(
                user_id=uid,
                display_name="Richelieu",
                power="FRANCE",
                joined_at="2026-10-02T00:00:00Z",
            ),
        },
    )

    lobby_spy = AsyncMock()
    game_ids_spy = AsyncMock(return_value=["batch_summary_1"])
    batch_summaries_spy = AsyncMock(return_value={"batch_summary_1": summary})
    power_lines_spy = AsyncMock(return_value={})
    stats_spy = AsyncMock(return_value=None)

    monkeypatch.setattr(supabase, "is_persistence_enabled", lambda: True)
    monkeypatch.setattr(users_api, "refresh_lobby_summaries", lobby_spy)
    monkeypatch.setattr(users_api, "load_user_game_ids_from_db", game_ids_spy)
    monkeypatch.setattr(users_api, "load_summaries_by_room_codes_from_db", batch_summaries_spy)
    monkeypatch.setattr(users_api, "stored_power_lines", power_lines_spy)
    monkeypatch.setattr(users_api, "get_completed_game_stats", stats_spy)

    # /profile touches zero game/stats functions.
    prof = client.get("/api/users/me/profile", headers=headers)
    assert prof.status_code == 200
    assert prof.json()["avatar_url"] == "/portraits/foch.jpg"
    lobby_spy.assert_not_called()
    game_ids_spy.assert_not_called()
    batch_summaries_spy.assert_not_called()
    power_lines_spy.assert_not_called()
    stats_spy.assert_not_called()

    # /games uses batch summary lookup and never triggers get_completed_game_stats.
    games = client.get("/api/users/me/games", headers=headers)
    assert games.status_code == 200
    assert games.json()["historical_games"]["total"] == 1
    assert games.json()["historical_games"]["items"][0]["game_id"] == "batch_summary_1"
    batch_summaries_spy.assert_awaited_once_with(["batch_summary_1"])
    stats_spy.assert_not_called()


def test_me_stats_loads_missing_ledgers_concurrently(clean_profile_state, monkeypatch):
    uid = "00000000-0000-0000-0000-00000000a699"
    headers = _auth_headers(uid, "talleyrand@example.test")

    game_ids = [f"concurrent_game_{i}" for i in range(5)]
    summaries_by_id: dict[str, MultiplayerGameSummary] = {}
    loaded_by_id: dict[str, LoadedGame] = {}
    for i, gid in enumerate(game_ids):
        state = build_one_turn_from_win_scenario("FRANCE", gid)
        state.winner = "FRANCE"
        history = build_one_turn_from_win_history(gid)
        summary = MultiplayerGameSummary(
            game_id=gid,
            name=f"Campaign {i}",
            status="completed",
            winner="FRANCE",
            season=state.season,
            year=state.year,
            phase=state.phase,
            creator_id=uid,
            created_at=f"2026-11-0{i + 1}T00:00:00Z",
            participants={
                "FRANCE": GameParticipant(
                    user_id=uid,
                    display_name="Talleyrand",
                    power="FRANCE",
                    joined_at=f"2026-11-0{i + 1}T00:00:00Z",
                ),
            },
        )
        summaries_by_id[gid] = summary
        loaded_by_id[gid] = LoadedGame(
            state=state,
            summary=summary,
            history=history,
            passcode=None,
            phase_count=len(history),
        )

    from api import users as users_api
    from storage import completed_stats, store, supabase

    real_get_stats = users_api.get_completed_game_stats
    delay = 0.08
    in_flight_stats = 0
    max_concurrent_stats = 0

    async def fake_ensure_profile_meta_loaded(user_id: str | None) -> None:
        await asyncio.sleep(delay)
        if user_id:
            PROFILE_NAMES[user_id] = "Talleyrand"
            PROFILE_META[user_id] = {"avatar_url": None, "created_at": "2026-11-01T00:00:00Z"}

    async def fake_refresh_lobby_summaries() -> None:
        await asyncio.sleep(delay)

    async def fake_load_user_game_ids(user_id: str) -> list[str]:
        await asyncio.sleep(delay)
        return list(game_ids)

    async def fake_load_summaries_batch(codes: list[str]) -> dict[str, MultiplayerGameSummary]:
        await asyncio.sleep(delay)
        return {gid: summaries_by_id[gid] for gid in codes if gid in summaries_by_id}

    async def fake_stored_power_lines(game_ids_arg: list[str]) -> dict:
        return {}

    async def fake_load_saved_game(game_id: str) -> LoadedGame | None:
        return loaded_by_id.get(game_id)

    async def fake_get_completed_game_stats(game_id: str, summary: MultiplayerGameSummary):
        nonlocal in_flight_stats, max_concurrent_stats
        in_flight_stats += 1
        max_concurrent_stats = max(max_concurrent_stats, in_flight_stats)
        try:
            await asyncio.sleep(delay)
            return await real_get_stats(game_id, summary)
        finally:
            in_flight_stats -= 1

    monkeypatch.setattr(supabase, "is_persistence_enabled", lambda: True)
    monkeypatch.setattr(users_api, "ensure_profile_meta_loaded", fake_ensure_profile_meta_loaded)
    monkeypatch.setattr(users_api, "refresh_lobby_summaries", fake_refresh_lobby_summaries)
    monkeypatch.setattr(users_api, "load_user_game_ids_from_db", fake_load_user_game_ids)
    monkeypatch.setattr(
        users_api, "load_summaries_by_room_codes_from_db", fake_load_summaries_batch
    )
    monkeypatch.setattr(users_api, "stored_power_lines", fake_stored_power_lines)
    monkeypatch.setattr(store, "load_saved_game", fake_load_saved_game)
    monkeypatch.setattr(completed_stats, "resolve_game", store.resolve_game)
    monkeypatch.setattr(users_api, "get_completed_game_stats", fake_get_completed_game_stats)

    t0 = time.perf_counter()
    res = client.get("/api/users/me/stats", headers=headers)
    elapsed = time.perf_counter() - t0

    assert res.status_code == 200
    stats = res.json()
    assert stats["games_played"] == 5
    assert stats["solos"] == 5
    assert max_concurrent_stats == 5
    # Concurrent stages: (profile_meta || lobby || game_ids) -> batch_summaries -> 5x concurrent stats.
    assert elapsed < 1.0, f"Expected concurrent execution (<1.0s), took {elapsed:.3f}s"


def test_user_and_search_endpoints_return_503_on_supabase_unavailable(
    clean_profile_state, monkeypatch
):
    from api import search as search_api
    from api import users as users_api
    from storage import supabase
    from storage.supabase_http import SupabaseUnavailable

    uid = "00000000-0000-0000-0000-00000000a677"
    headers = _auth_headers(uid, "envoy@example.test")
    unavailable = AsyncMock(side_effect=SupabaseUnavailable("HTTP 503 upstream down"))

    monkeypatch.setattr(supabase, "is_persistence_enabled", lambda: True)
    monkeypatch.setattr(users_api, "refresh_lobby_summaries", AsyncMock())
    monkeypatch.setattr(users_api, "load_profile_by_display_name_from_db", unavailable)
    monkeypatch.setattr(users_api, "ensure_profile_meta_loaded", unavailable)
    monkeypatch.setattr(users_api, "load_user_game_ids_from_db", unavailable)
    monkeypatch.setattr(users_api, "load_summaries_by_room_codes_from_db", unavailable)
    monkeypatch.setattr(search_api, "search_games_in_db", unavailable)
    monkeypatch.setattr(search_api, "search_profiles_in_db", unavailable)

    # Profile lookup by username or UUID returns 503 instead of 404.
    assert client.get("/api/users/MissingDuringOutage/profile").status_code == 503
    assert client.get(f"/api/users/{uid}/profile").status_code == 503
    assert client.get("/api/users/me/profile", headers=headers).status_code == 503

    # /games and /stats return 503 instead of 200 with empty/zeroed stats.
    assert client.get("/api/users/me/games", headers=headers).status_code == 503
    assert client.get("/api/users/me/stats", headers=headers).status_code == 503

    # Cached user still returns 503 if loading their game IDs fails.
    PROFILE_NAMES[uid] = "CachedEnvoy"
    PROFILE_META[uid] = {"avatar_url": None, "created_at": "2026-10-01T00:00:00Z"}
    assert client.get("/api/users/CachedEnvoy/games").status_code == 503
    assert client.get("/api/users/CachedEnvoy/stats").status_code == 503

    # Global search returns 503 when DB search fails.
    assert client.get("/api/search?q=CachedEnvoy").status_code == 503


def test_username_profile_lookup_from_db_caches_row_and_returns_200(monkeypatch):
    """Cold-cache lookup by display name must cache the DB row without raising TypeError."""
    from unittest.mock import AsyncMock

    import api.users as users_api
    from storage import supabase
    from storage.profiles import PROFILE_FETCHED_AT, PROFILE_META, PROFILE_NAMES

    uid = "dddddddd-dddd-4ddd-8ddd-dddddddddddd"
    PROFILE_NAMES.pop(uid, None)
    PROFILE_META.pop(uid, None)
    PROFILE_FETCHED_AT.pop(uid, None)

    monkeypatch.setattr(supabase, "is_persistence_enabled", lambda: True)
    monkeypatch.setattr(users_api, "refresh_lobby_summaries", AsyncMock())
    monkeypatch.setattr(
        users_api,
        "load_profile_by_display_name_from_db",
        AsyncMock(
            return_value=[
                {
                    "id": uid,
                    "display_name": "Metternich",
                    "avatar_url": None,
                    "created_at": "2026-06-01T00:00:00Z",
                }
            ]
        ),
    )

    try:
        res = client.get("/api/users/Metternich/profile")
        assert res.status_code == 200
        body = res.json()
        assert body["display_name"] == "Metternich"
        assert PROFILE_NAMES[uid] == "Metternich"
        assert PROFILE_META[uid]["created_at"] == "2026-06-01T00:00:00Z"
    finally:
        PROFILE_NAMES.pop(uid, None)
        PROFILE_META.pop(uid, None)
        PROFILE_FETCHED_AT.pop(uid, None)
