"""Integration tests for `/api/users/{username}/profile` and `/api/users/me/profile`."""

import asyncio
import time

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

    uid = "00000000-0000-0000-0000-00000000a601"
    PROFILE_NAMES[uid] = "Bismarck"
    headers = _auth_headers(uid, "bismarck@example.test")

    res = client.get("/api/users/me/profile", headers=headers)
    assert res.status_code == 200
    body = res.json()
    assert body["is_self"] is True
    assert body["display_name"] == "Bismarck"
    assert body["shared_games"] == []
    assert body["stats"]["games_played"] == 0
    assert body["historical_games"]["total"] == 0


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

    # Bob views Napoleon's public profile.
    pub_res = client.get("/api/users/Napoleon/profile", headers=bob_h)
    assert pub_res.status_code == 200
    pub = pub_res.json()
    assert pub["is_self"] is False
    assert pub["display_name"] == "Napoleon"
    assert pub["stats"]["games_played"] == 1
    assert pub["stats"]["solos"] == 1
    assert pub["stats"]["win_rate"] == 100.0
    assert pub["stats"]["survival_rate"] == 100.0
    assert pub["stats"]["favorite_nation"] == "FRANCE"
    assert pub["stats"]["units_created"] > 0

    assert len(pub["shared_games"]) == 2
    assert pub["shared_games"][0]["game_id"] == shared_gid
    assert pub["shared_games"][1]["game_id"] == gid
    assert pub["shared_games"][1]["outcome"] == "Solo"

    assert pub["historical_games"]["total"] == 1
    hist_item = pub["historical_games"]["items"][0]
    assert hist_item["game_id"] == gid
    assert hist_item["power"] == "FRANCE"
    assert hist_item["final_sc_count"] == 18
    assert hist_item["result"] == "Solo"

    # Napoleon views his own profile via /users/Napoleon/profile: is_self=True & shared_games=[].
    self_res = client.get("/api/users/Napoleon/profile", headers=alice_h)
    assert self_res.status_code == 200
    assert self_res.json()["is_self"] is True
    assert self_res.json()["shared_games"] == []

    # Unknown user returns 404.
    assert client.get("/api/users/NoSuchEnvoy/profile").status_code == 404


def test_me_profile_loads_games_and_stats_concurrently(clean_profile_state, monkeypatch):
    uid = "00000000-0000-0000-0000-00000000a699"
    headers = _auth_headers(uid, "talleyrand@example.test")

    game_ids = [f"concurrent_game_{i}" for i in range(5)]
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
        loaded_by_id[gid] = LoadedGame(
            state=state,
            summary=summary,
            history=history,
            passcode=None,
            phase_count=len(history),
        )

    from api import users as users_api
    from storage import supabase

    real_get_stats = users_api.get_completed_game_stats
    delay = 0.08
    in_flight_loads = 0
    max_concurrent_loads = 0
    in_flight_stats = 0
    max_concurrent_stats = 0

    async def fake_ensure_profile_loaded(user_id: str | None) -> None:
        await asyncio.sleep(delay)
        if user_id:
            PROFILE_NAMES[user_id] = "Talleyrand"

    async def fake_ensure_profile_meta_loaded(user_id: str | None) -> None:
        await asyncio.sleep(delay)
        if user_id:
            PROFILE_META[user_id] = {"avatar_url": None, "created_at": "2026-11-01T00:00:00Z"}

    async def fake_refresh_lobby_summaries() -> None:
        await asyncio.sleep(delay)

    async def fake_load_user_game_ids(user_id: str) -> list[str]:
        await asyncio.sleep(delay)
        return list(game_ids)

    async def fake_load_saved_game(game_id: str) -> LoadedGame | None:
        nonlocal in_flight_loads, max_concurrent_loads
        in_flight_loads += 1
        max_concurrent_loads = max(max_concurrent_loads, in_flight_loads)
        try:
            await asyncio.sleep(delay)
            return loaded_by_id.get(game_id)
        finally:
            in_flight_loads -= 1

    async def fake_stored_power_lines(game_ids_arg: list[str]) -> dict:
        return {}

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
    monkeypatch.setattr(users_api, "ensure_profile_loaded", fake_ensure_profile_loaded)
    monkeypatch.setattr(users_api, "ensure_profile_meta_loaded", fake_ensure_profile_meta_loaded)
    monkeypatch.setattr(users_api, "refresh_lobby_summaries", fake_refresh_lobby_summaries)
    monkeypatch.setattr(users_api, "load_user_game_ids_from_db", fake_load_user_game_ids)
    monkeypatch.setattr(users_api, "load_saved_game", fake_load_saved_game)
    monkeypatch.setattr(users_api, "stored_power_lines", fake_stored_power_lines)
    monkeypatch.setattr(users_api, "get_completed_game_stats", fake_get_completed_game_stats)

    t0 = time.perf_counter()
    res = client.get("/api/users/me/profile", headers=headers)
    elapsed = time.perf_counter() - t0

    assert res.status_code == 200
    body = res.json()
    assert body["display_name"] == "Talleyrand"
    assert body["stats"]["games_played"] == 5
    assert body["stats"]["solos"] == 5
    assert body["historical_games"]["total"] == 5

    # Sequential waterfall: 2 (profile/meta) + 2 (lobby/game_ids) + 5 (load_saved_game) + 5 (stats) = 14 * 0.08s = 1.12s+ I/O alone.
    # Concurrent stages: 4 stages * 0.08s = 0.32s I/O (+ ~0.3s CPU for 5 ledger computations).
    assert max_concurrent_loads == 5
    assert max_concurrent_stats == 5
    assert elapsed < 1.0, f"Expected concurrent execution (<1.0s), took {elapsed:.3f}s"
