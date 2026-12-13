"""Tests for lobby TTL caching, deferred board previews, lobby_hidden filtering, and batched profile lookups."""

import asyncio
import os
from unittest.mock import AsyncMock, patch

import httpx
import jwt
import pytest
from api import games as games_api
from domain.game_state import GameParticipant, MultiplayerGameSummary
from fastapi.testclient import TestClient
from main import app
from scenarios.presets import build_scenario
from storage.profiles import (
    PROFILE_FETCHED_AT,
    PROFILE_NAMES,
    PROFILE_TTL_SECONDS,
    ensure_profiles_loaded,
)
from storage.store import GAME_SUMMARIES, UNSAVED_GAMES, evict_game
from storage.supabase import (
    load_board_previews_from_db,
    load_profile_names_by_ids_from_db,
    save_game_to_db,
)
from storage.supabase_codec import is_lobby_hidden
from tests.conftest import TEST_JWT_SECRET
from tests.integration.storage.helpers import _create_game

client = TestClient(app)

pytestmark = pytest.mark.usefixtures("forget_games_made_by_test")


def _auth_headers(user_id: str) -> dict[str, str]:
    token = jwt.encode(
        {"sub": user_id, "aud": "authenticated", "role": "authenticated"},
        TEST_JWT_SECRET,
        algorithm="HS256",
    )
    return {"Authorization": f"Bearer {token}"}


def test_warm_lobby_browse_skips_supabase_until_ttl_expires(supabase):
    game_id = _create_game()
    calls = 0
    real_load_all = supabase.load_all

    async def counted_load_all(client=None):
        nonlocal calls
        calls += 1
        return await real_load_all(client=client)

    with patch("storage.supabase.load_all_summaries_from_db", side_effect=counted_load_all):
        res1 = client.get("/api/games/browse")
        assert res1.status_code == 200
        assert calls == 1
        assert any(g["game_id"] == game_id for g in res1.json()["games"])

        # Subsequent warm reads within the TTL window do not query Supabase.
        res2 = client.get("/api/games/browse")
        res3 = client.get("/api/games")
        assert res2.status_code == 200
        assert res3.status_code == 200
        assert calls == 1

        # Once the TTL expires, the next request refreshes from Supabase.
        games_api._LOBBY_REFRESHED_AT -= games_api._LOBBY_TTL_SECONDS + 1.0
        res4 = client.get("/api/games/browse")
        assert res4.status_code == 200
        assert calls == 2


def test_game_deleted_in_supabase_disappears_after_one_ttl_and_unsaved_survives(supabase):
    deleted_id = _create_game()
    unsaved_id = _create_game()
    UNSAVED_GAMES.add(unsaved_id)
    try:
        assert client.get("/api/games/browse").status_code == 200
        del supabase.rows[deleted_id]
        del supabase.rows[unsaved_id]

        # Within TTL: still served from memory.
        ids_warm = {g["game_id"] for g in client.get("/api/games/browse").json()["games"]}
        assert deleted_id in ids_warm
        assert unsaved_id in ids_warm

        # After one TTL: deleted row is evicted, unsaved game is never evicted.
        games_api._LOBBY_REFRESHED_AT -= games_api._LOBBY_TTL_SECONDS + 1.0
        listed = client.get("/api/games").json()
        browse_ids = {g["game_id"] for g in client.get("/api/games/browse").json()["games"]}
        listed_ids = {g["game_id"] for g in listed}
        assert deleted_id not in listed_ids
        assert deleted_id not in browse_ids
        assert deleted_id not in GAME_SUMMARIES
        assert unsaved_id in listed_ids
        assert unsaved_id in GAME_SUMMARIES
    finally:
        UNSAVED_GAMES.discard(unsaved_id)


def test_mine_hydrates_board_preview_on_demand_while_public_browse_strips_it(supabase):
    uid = "55555555-5555-5555-5555-555555555555"
    other_uid = "66666666-6666-6666-6666-666666666666"

    # Private match owned/seated by uid; public match owned by other_uid.
    mine_res = client.post(
        "/api/games",
        json={
            "name": "My Private Game",
            "creator_power": "FRANCE",
            "is_private": True,
            "passcode": "secret123",
        },
        headers=_auth_headers(uid),
    )
    assert mine_res.status_code == 200, mine_res.text
    mine_id = mine_res.json()["game_id"]

    other_res = client.post(
        "/api/games",
        json={"name": "Other Public Game", "creator_power": "ENGLAND", "is_private": False},
        headers=_auth_headers(other_uid),
    )
    assert other_res.status_code == 200, other_res.text
    other_id = other_res.json()["game_id"]

    # Simulate cold container where games are not in GAMES yet (only fetched via lobby sync).
    evict_game(mine_id)
    evict_game(other_id)
    games_api.reset_lobby_cache()

    preview_calls: list[list[str]] = []
    real_previews = supabase.load_board_previews

    async def spy_previews(room_codes, client=None):
        preview_calls.append(list(room_codes))
        return await real_previews(room_codes, client=client)

    with patch("storage.supabase.load_board_previews_from_db", side_effect=spy_previews):
        # Public browse / list never fetch board_preview and never expose private games.
        pub_list = client.get("/api/games").json()
        pub_ids = {g["game_id"] for g in pub_list}
        assert other_id in pub_ids
        assert mine_id not in pub_ids
        assert all(g.get("board") is None for g in pub_list)
        assert preview_calls == []

        browse_res = client.get("/api/games/browse").json()
        assert all(g["game_id"] != mine_id for g in browse_res["games"])
        assert preview_calls == []

        # /mine hydrates board_preview only for the caller's uncached game.
        mine_list = client.get("/api/games/mine", headers=_auth_headers(uid)).json()
        assert len(mine_list) == 1
        assert mine_list[0]["game_id"] == mine_id
        assert mine_list[0]["board"] is not None
        assert preview_calls == [[mine_id]]

        # Second /mine call and post-TTL lobby refresh reuse the cached board preview.
        mine_list_2 = client.get("/api/games/mine", headers=_auth_headers(uid)).json()
        assert mine_list_2[0]["board"] is not None
        assert len(preview_calls) == 1

        games_api._LOBBY_REFRESHED_AT -= games_api._LOBBY_TTL_SECONDS + 1.0
        mine_list_3 = client.get("/api/games/mine", headers=_auth_headers(uid)).json()
        assert mine_list_3[0]["board"] is not None
        assert len(preview_calls) == 1

    # Sanity: load_board_previews_from_db batches and filters invalid room codes.
    async def check_batching():
        mock_client = AsyncMock(spec=httpx.AsyncClient)
        mock_client.get.return_value = httpx.Response(
            status_code=200,
            json=[{"room_code": "mp_abc123", "board_preview": {"ownership": {}, "units": []}}],
        )
        with patch.dict(
            os.environ, {"SUPABASE_URL": "https://proj.supabase.co", "SUPABASE_KEY": "test_key"}
        ):
            out = await load_board_previews_from_db(
                ["mp_abc123", "mp_abc123", "bad room!"], client=mock_client
            )
        assert out == {"mp_abc123": {"ownership": {}, "units": []}}
        assert mock_client.get.call_count == 1
        url = mock_client.get.call_args.args[0]
        assert "room_code=in.(mp_abc123)" in url

    asyncio.run(check_batching())


def test_is_lobby_hidden_and_save_game_payload():
    uid1 = "11111111-1111-1111-1111-111111111111"
    uid2 = "22222222-2222-2222-2222-222222222222"

    def make_summary(*, status="completed", creator_id=uid1, parts=None):
        return MultiplayerGameSummary(
            game_id="mp_hidden1",
            name="Hidden Test",
            map_id="standard",
            status=status,
            season="Fall",
            year=1905,
            phase="Movement",
            created_by="",
            creator_id=creator_id,
            created_at="2026-11-05T00:00:00Z",
            participants=parts or {},
            finalized_powers=[],
        )

    hidden_p1 = GameParticipant(
        user_id=uid1,
        display_name="P1",
        power="FRANCE",
        joined_at="2026-11-05T00:00:00Z",
        hidden_at="2026-11-06T00:00:00Z",
    )
    visible_p2 = GameParticipant(
        user_id=uid2,
        display_name="P2",
        power="ENGLAND",
        joined_at="2026-11-05T00:00:00Z",
        hidden_at=None,
    )
    hidden_p2 = GameParticipant(
        user_id=uid2,
        display_name="P2",
        power="ENGLAND",
        joined_at="2026-11-05T00:00:00Z",
        hidden_at="2026-11-06T00:00:00Z",
    )

    assert is_lobby_hidden(None) is False
    assert is_lobby_hidden(make_summary(status="active", parts={"FRANCE": hidden_p1})) is False
    assert is_lobby_hidden(make_summary(status="completed", parts={})) is False
    assert (
        is_lobby_hidden(
            make_summary(status="completed", parts={"FRANCE": hidden_p1, "ENGLAND": visible_p2})
        )
        is False
    )
    # Unseated host keeps the game visible in their /mine list.
    assert (
        is_lobby_hidden(
            make_summary(status="completed", creator_id=uid1, parts={"ENGLAND": hidden_p2})
        )
        is False
    )
    # All participants hidden + host seated -> hidden.
    hidden_summary = make_summary(
        status="completed", creator_id=uid1, parts={"FRANCE": hidden_p1, "ENGLAND": hidden_p2}
    )
    assert is_lobby_hidden(hidden_summary) is True

    # save_game_to_db sends lobby_hidden=True in payload.
    async def check_save_payload():
        mock_client = AsyncMock(spec=httpx.AsyncClient)
        mock_client.post.return_value = httpx.Response(
            status_code=201, json=[{"id": "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"}]
        )
        state = build_scenario("standard_1901", "FRANCE", "mp_hidden1")
        with patch.dict(
            os.environ, {"SUPABASE_URL": "https://proj.supabase.co", "SUPABASE_KEY": "test_key"}
        ):
            ok = await save_game_to_db(
                "mp_hidden1",
                state,
                summary=hidden_summary,
                sync_participants=False,
                client=mock_client,
            )
        assert ok is True
        sent = mock_client.post.call_args.kwargs["json"]
        assert sent["lobby_hidden"] is True

    asyncio.run(check_save_payload())


def test_load_profile_names_by_ids_and_ttl_negative_caching():
    uid1 = "77777777-7777-7777-7777-777777777777"
    uid2 = "88888888-8888-8888-8888-888888888888"

    async def run_unit():
        env = {"SUPABASE_URL": "https://proj.supabase.co", "SUPABASE_KEY": "test_key"}

        # Filters invalid UUIDs and returns parsed names.
        ok_client = AsyncMock(spec=httpx.AsyncClient)
        ok_client.get.return_value = httpx.Response(
            status_code=200,
            json=[
                {"id": uid1, "display_name": "Metternich"},
                {"id": uid2, "display_name": "secret@example.com"},
            ],
        )
        with patch.dict(os.environ, env):
            res = await load_profile_names_by_ids_from_db(
                [uid1, uid2, "guest", uid1], client=ok_client
            )
        assert res == {uid1: "Metternich"}
        assert f"id=in.({uid1},{uid2})" in ok_client.get.call_args.args[0]

        # Error returns None so callers don't stamp TTL.
        err_client = AsyncMock(spec=httpx.AsyncClient)
        err_client.get.return_value = httpx.Response(status_code=503, text="down")
        with patch.dict(os.environ, env):
            assert await load_profile_names_by_ids_from_db([uid1], client=err_client) is None

        # ensure_profiles_loaded fetches missing once and negative-caches absent profiles until TTL.
        PROFILE_NAMES.pop(uid1, None)
        PROFILE_NAMES.pop(uid2, None)
        PROFILE_FETCHED_AT.pop(uid1, None)
        PROFILE_FETCHED_AT.pop(uid2, None)

        mock_batch = AsyncMock(return_value={uid1: "Metternich"})
        with (
            patch.dict(os.environ, env),
            patch("storage.supabase.load_profile_names_by_ids_from_db", mock_batch),
        ):
            await ensure_profiles_loaded([uid1, uid2])
            await ensure_profiles_loaded([uid1, uid2])
            assert mock_batch.await_count == 1
            assert PROFILE_NAMES[uid1] == "Metternich"
            assert uid2 not in PROFILE_NAMES
            assert uid2 in PROFILE_FETCHED_AT

            # Expire only uid2's TTL -> only uid2 is re-fetched.
            PROFILE_FETCHED_AT[uid2] -= PROFILE_TTL_SECONDS + 1.0
            await ensure_profiles_loaded([uid1, uid2])
            assert mock_batch.await_count == 2
            assert list(mock_batch.call_args.args[0]) == [uid2]

    try:
        asyncio.run(run_unit())
    finally:
        PROFILE_NAMES.pop(uid1, None)
        PROFILE_NAMES.pop(uid2, None)
        PROFILE_FETCHED_AT.pop(uid1, None)
        PROFILE_FETCHED_AT.pop(uid2, None)
