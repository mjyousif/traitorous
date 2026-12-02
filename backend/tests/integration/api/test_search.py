"""Integration tests for `GET /api/search`."""

import pytest
from fastapi.testclient import TestClient
from main import app
from storage.profiles import PROFILE_META, PROFILE_NAMES
from storage.store import GAME_SUMMARIES, GAMES

from .helpers import _auth_headers

client = TestClient(app)


@pytest.fixture
def clean_search_state():
    prev_games = dict(GAMES)
    prev_summaries = dict(GAME_SUMMARIES)
    prev_names = dict(PROFILE_NAMES)
    prev_meta = dict(PROFILE_META)
    yield
    GAMES.clear()
    GAMES.update(prev_games)
    GAME_SUMMARIES.clear()
    GAME_SUMMARIES.update(prev_summaries)
    PROFILE_NAMES.clear()
    PROFILE_NAMES.update(prev_names)
    PROFILE_META.clear()
    PROFILE_META.update(prev_meta)


def test_search_scopes_prefix_ranking_and_shared_games(clean_search_state):
    alice_id = "00000000-0000-0000-0000-00000000a501"
    bob_id = "00000000-0000-0000-0000-00000000b502"
    alice_h = _auth_headers(alice_id, "alice@search.test")
    bob_h = _auth_headers(bob_id, "bob@search.test")
    PROFILE_NAMES[alice_id] = "Talleyrand"
    PROFILE_NAMES[bob_id] = "TalleyBot"

    g_sub = client.post(
        "/api/games",
        headers=alice_h,
        json={"name": "Congress of Vienna", "creator_power": "FRANCE"},
    ).json()["game_id"]
    g_pref = client.post(
        "/api/games",
        headers=alice_h,
        json={"name": "Vienna Summit", "creator_power": "FRANCE"},
    ).json()["game_id"]
    join_res = client.post(
        f"/api/games/{g_pref}/join",
        headers=bob_h,
        json={"power": "GERMANY"},
    )
    assert join_res.status_code == 200

    # Empty query returns empty buckets.
    empty = client.get("/api/search?q=   ")
    assert empty.status_code == 200
    assert empty.json() == {"query": "", "games": [], "users": [], "maps": []}

    # type=all returns prefix game first and annotates shared_games_count for Alice.
    res = client.get("/api/search?q=vienna&type=all&limit=5", headers=alice_h)
    assert res.status_code == 200
    body = res.json()
    assert [g["game_id"] for g in body["games"]] == [g_pref, g_sub]
    assert body["games"][0]["action"] == "open"
    assert body["games"][0]["player_count"] == 2
    assert body["maps"] == []

    # Scoped users search shows shared_games_count relative to Alice.
    users_res = client.get("/api/search?q=Talley&type=users&limit=5", headers=alice_h)
    assert users_res.status_code == 200
    u_hits = {u["display_name"]: u for u in users_res.json()["users"]}
    assert users_res.json()["games"] == []
    assert u_hits["TalleyBot"]["shared_games_count"] == 1
    assert u_hits["Talleyrand"]["is_self"] is True

    # Scoped games search leaves users empty.
    games_res = client.get("/api/search?q=Vienna&type=games&limit=1")
    assert games_res.status_code == 200
    assert len(games_res.json()["games"]) == 1
    assert games_res.json()["users"] == []

    # Scoped maps search leaves games/users empty and returns [] hook.
    maps_res = client.get("/api/search?q=Europe&type=maps")
    assert maps_res.status_code == 200
    assert maps_res.json() == {"query": "Europe", "games": [], "users": [], "maps": []}
