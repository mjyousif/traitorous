"""Integration tests for `/api/users/{username}/profile` and `/api/users/me/profile`."""

import pytest
from domain.board import Power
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
    state = build_one_turn_from_win_scenario(Power.FRANCE, gid)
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
                power=Power.FRANCE,
                joined_at="2026-11-01T00:00:00Z",
            ),
            "ITALY": GameParticipant(
                user_id=bob_id,
                display_name="Metternich",
                power=Power.ITALY,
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
