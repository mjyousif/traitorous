"""Games whose custom map has been deleted: they must not affect any other game."""

import asyncio

import pytest
from engine.topology.registry import clear_topology_cache, find_topology
from fastapi.testclient import TestClient
from main import app
from storage.store import GAME_SUMMARIES, GAMES, cache_loaded_game, evict_game
from storage.supabase import LoadedGame
from tests.integration.api.test_studio_maps import (
    _sample_studio_bundle,
    enable_map_studio_flag,  # noqa: F401
    isolated_map_store,  # noqa: F401
)
from tests.integration.security.helpers import alice_headers
from ws.connection_manager import build_lobby_update_payload

client = TestClient(app)
pytestmark = pytest.mark.usefixtures("isolated_map_store", "forget_games_made_by_test")
MAP_ID = "studio_deleted"


@pytest.fixture
def draft() -> str:
    """Alice's playtest draft on a map she has since deleted."""
    made = client.post(
        "/api/studio/maps", json=_sample_studio_bundle(MAP_ID), headers=alice_headers()
    )
    assert made.status_code == 201
    playtest = client.post(f"/api/studio/maps/{MAP_ID}/playtest", headers=alice_headers())
    assert playtest.status_code == 200
    assert client.delete(f"/api/studio/maps/{MAP_ID}", headers=alice_headers()).status_code == 200
    return playtest.json()["state"]["game_id"]


def test_the_lobby_lists_still_load(draft):
    for path in ("/api/games", "/api/games/browse"):
        assert client.get(path).status_code == 200
    assert client.get("/api/games/mine", headers=alice_headers()).status_code == 200
    assert build_lobby_update_payload()["type"] == "lobby_update"


def test_opening_the_game_is_a_404_and_a_new_sandbox_starts_fresh(draft):
    opened = client.get("/api/game", params={"game_id": draft}, headers=alice_headers())
    assert opened.status_code == 404

    for params in ({}, {"resume_game_id": draft}):
        fresh = client.post("/api/games/solo-sandbox", params=params, headers=alice_headers())
        assert fresh.status_code == 200
        assert fresh.json()["state"]["game_id"] != draft


def test_a_saved_sandbox_stays_listed_and_can_be_deleted(draft):
    GAME_SUMMARIES[draft].is_draft = False

    mine = client.get("/api/games/mine", headers=alice_headers()).json()
    assert draft in {g["game_id"] for g in mine}
    assert client.delete(f"/api/games/{draft}", headers=alice_headers()).status_code == 200
    assert draft not in GAMES


def test_a_public_match_without_its_map_is_left_out_of_the_lobby_and_search(draft):
    summary = GAME_SUMMARIES[draft]
    summary.is_sandbox = summary.is_draft = False
    summary.name = "Lost Peloponnese"

    listed = client.get("/api/games")
    assert listed.status_code == 200
    assert draft not in {g["game_id"] for g in listed.json()}
    assert client.get("/api/games/browse").status_code == 200
    found = client.get("/api/search", params={"q": "Lost Peloponnese"}, headers=alice_headers())
    assert found.status_code == 200
    assert found.json()["games"] == []


def test_a_stored_game_without_its_map_still_loads_so_it_can_be_removed(draft):
    state, summary = GAMES[draft], GAME_SUMMARIES[draft]
    evict_game(draft)
    clear_topology_cache()

    async def load():
        return cache_loaded_game(
            draft,
            LoadedGame(state=state, summary=summary, history=[], passcode=None, phase_count=0),
        )

    assert asyncio.run(load()).unit_options == {}


def test_a_map_made_again_under_the_same_id_is_found_at_once(draft):
    assert find_topology(MAP_ID) is None
    made = client.post(
        "/api/studio/maps", json=_sample_studio_bundle(MAP_ID), headers=alice_headers()
    )
    assert made.status_code == 201
    assert find_topology(MAP_ID) is not None
