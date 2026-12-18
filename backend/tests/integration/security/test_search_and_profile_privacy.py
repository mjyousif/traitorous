"""Security & privacy tests for global search and user profiles."""

import pytest
from domain.game_state import GameParticipant, MultiplayerGameSummary
from fastapi.testclient import TestClient
from main import app
from scenarios.presets import build_scenario
from storage.completed_stats import COMPLETED_STATS_CACHE
from storage.phases import replace_all_phases
from storage.profiles import PROFILE_META, PROFILE_NAMES
from storage.store import GAME_SUMMARIES, GAMES

from .helpers import ALICE_ID, BOB_ID, alice_headers, auth_headers, bob_headers

client = TestClient(app)

CAROL_ID = "00000000-0000-0000-0000-00000ca20100"


def carol_headers() -> dict:
    return auth_headers(CAROL_ID, "carol.secret@example.com")


@pytest.fixture
def clean_privacy_state():
    prev_games = dict(GAMES)
    prev_summaries = dict(GAME_SUMMARIES)
    prev_names = dict(PROFILE_NAMES)
    prev_meta = dict(PROFILE_META)
    prev_cache = dict(COMPLETED_STATS_CACHE)
    GAMES.clear()
    GAME_SUMMARIES.clear()
    PROFILE_NAMES.clear()
    PROFILE_META.clear()
    COMPLETED_STATS_CACHE.clear()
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


def test_private_games_and_emails_never_leak_via_search_or_profiles(clean_privacy_state):
    PROFILE_NAMES[ALICE_ID] = "AliceEnvoy"
    PROFILE_NAMES[BOB_ID] = "BobEnvoy"
    PROFILE_NAMES[CAROL_ID] = "CarolEnvoy"

    # 1. Create a private game between Alice and Bob.
    priv_res = client.post(
        "/api/games",
        headers=alice_headers(),
        json={
            "name": "Clandestine Pact",
            "creator_power": "FRANCE",
            "is_private": True,
            "passcode": "TopSecret99",
        },
    )
    assert priv_res.status_code == 200
    priv_gid = priv_res.json()["game_id"]

    join_res = client.post(
        f"/api/games/{priv_gid}/join",
        headers=bob_headers(),
        json={"power": "GERMANY", "passcode": "TopSecret99"},
    )
    assert join_res.status_code == 200

    # Mark the private game completed.
    GAMES[priv_gid].winner = "FRANCE"
    GAME_SUMMARIES[priv_gid].status = "completed"
    GAME_SUMMARIES[priv_gid].winner = "FRANCE"
    GAME_SUMMARIES[priv_gid].completed_at = "2026-11-20T00:00:00Z"
    replace_all_phases(priv_gid, [build_scenario("standard_1901", "FRANCE", priv_gid)])

    # 2. Signed-out guest and Carol cannot find the private game by name or partial code.
    for hdrs in ({}, carol_headers()):
        res_name = client.get("/api/search?q=Clandestine", headers=hdrs)
        assert res_name.status_code == 200
        assert res_name.json()["games"] == []

        res_partial = client.get(f"/api/search?q={priv_gid[:-2]}", headers=hdrs)
        assert res_partial.status_code == 200
        assert res_partial.json()["games"] == []

    # Exact invite code reveals the match for joining/unlocking, without leaking passcode.
    code_res = client.get(f"/api/search?q={priv_gid}", headers=carol_headers())
    assert code_res.status_code == 200
    assert [g["game_id"] for g in code_res.json()["games"]] == [priv_gid]
    assert "TopSecret99" not in code_res.text

    # Participant Bob CAN find the private game by name.
    bob_search = client.get("/api/search?q=Clandestine", headers=bob_headers())
    assert bob_search.status_code == 200
    assert [g["game_id"] for g in bob_search.json()["games"]] == [priv_gid]

    # 3. Carol viewing Alice's profile does NOT see the private game in historical_games or shared_games.
    carol_prof = client.get("/api/users/AliceEnvoy/profile", headers=carol_headers())
    carol_stats = client.get("/api/users/AliceEnvoy/stats", headers=carol_headers())
    carol_games = client.get("/api/users/AliceEnvoy/games", headers=carol_headers())
    assert carol_prof.status_code == 200
    assert carol_stats.status_code == 200
    assert carol_games.status_code == 200
    assert carol_stats.json()["games_played"] == 1
    assert carol_games.json()["historical_games"]["total"] == 0
    assert carol_games.json()["shared_games"] == []

    # Signed-out caller also never sees the private game or emails.
    anon_games = client.get("/api/users/AliceEnvoy/games")
    assert anon_games.status_code == 200
    assert anon_games.json()["historical_games"]["total"] == 0
    assert anon_games.json()["shared_games"] == []

    # Bob (who participated in the private game) CAN see it in shared_games and historical_games.
    bob_games = client.get("/api/users/AliceEnvoy/games", headers=bob_headers())
    assert bob_games.status_code == 200
    assert bob_games.json()["historical_games"]["total"] == 1
    assert len(bob_games.json()["shared_games"]) == 1

    # No email or secret leaks anywhere.
    for text in (
        code_res.text,
        bob_search.text,
        carol_prof.text,
        carol_stats.text,
        carol_games.text,
        anon_games.text,
        bob_games.text,
    ):
        lowered = text.lower()
        assert "alice@test.com" not in lowered
        assert "bob@test.com" not in lowered
        assert "carol.secret" not in lowered
        assert "topsecret99" not in lowered


def test_saved_sandboxes_and_drafts_never_appear_in_search_or_profiles(clean_privacy_state):
    PROFILE_NAMES[ALICE_ID] = "AliceStudy"
    GAME_SUMMARIES["sbx_secret_study"] = MultiplayerGameSummary(
        game_id="sbx_secret_study",
        name="Secret Study Plan",
        status="completed",
        winner="FRANCE",
        creator_id=ALICE_ID,
        created_at="2026-11-01T00:00:00Z",
        is_sandbox=True,
        participants={
            "FRANCE": GameParticipant(
                user_id=ALICE_ID,
                display_name="AliceStudy",
                power="FRANCE",
                joined_at="2026-11-01T00:00:00Z",
            )
        },
    )

    assert client.get("/api/search?q=Secret Study", headers=carol_headers()).json()["games"] == []
    assert (
        client.get("/api/search?q=sbx_secret_study", headers=carol_headers()).json()["games"] == []
    )
    prof_stats = client.get("/api/users/AliceStudy/stats", headers=carol_headers()).json()
    prof_games = client.get("/api/users/AliceStudy/games", headers=carol_headers()).json()
    assert prof_stats["games_played"] == 0
    assert prof_games["historical_games"]["total"] == 0
