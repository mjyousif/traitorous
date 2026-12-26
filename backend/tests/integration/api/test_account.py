"""Tests for account profile management (`PATCH /api/account/profile`) and profile hydration."""

import asyncio
from unittest.mock import AsyncMock

import pytest
from domain.game_state import GameParticipant, MultiplayerGameSummary
from main import app
from starlette.testclient import TestClient
from storage.profiles import PROFILE_META
from storage.store import GAME_SUMMARIES, PROFILE_NAMES, hydrate_summary_profiles

from .helpers import _auth_headers

client = TestClient(app)


@pytest.fixture
def clean_profiles():
    before_profiles = dict(PROFILE_NAMES)
    before_meta = dict(PROFILE_META)
    before_games = dict(GAME_SUMMARIES)
    PROFILE_NAMES.clear()
    PROFILE_META.clear()
    GAME_SUMMARIES.clear()
    yield
    PROFILE_NAMES.clear()
    PROFILE_NAMES.update(before_profiles)
    PROFILE_META.clear()
    PROFILE_META.update(before_meta)
    GAME_SUMMARIES.clear()
    GAME_SUMMARIES.update(before_games)


def test_update_profile_requires_auth(clean_profiles):
    res = client.patch("/api/account/profile", json={"display_name": "Talleyrand"})
    assert res.status_code == 401


def test_update_profile_validates_length_and_rejects_at_sign(clean_profiles):
    headers = _auth_headers(user_id="user_a", email="a@test.com")
    res_short = client.patch("/api/account/profile", headers=headers, json={"display_name": " A "})
    assert res_short.status_code == 422

    res_long = client.patch(
        "/api/account/profile", headers=headers, json={"display_name": "X" * 25}
    )
    assert res_long.status_code == 422

    res_email = client.patch(
        "/api/account/profile", headers=headers, json={"display_name": "alice@test.com"}
    )
    assert res_email.status_code == 422


def test_update_profile_syncs_all_user_games_and_lobby(clean_profiles, monkeypatch):
    calls: list[tuple[str, str]] = []

    async def fake_upsert(user_id: str, display_name: str, client=None):
        calls.append((user_id, display_name))
        return True

    monkeypatch.setattr("storage.supabase.upsert_profile_display_name", fake_upsert)

    user_a = _auth_headers(user_id="user_a", email="a@test.com")
    user_b = _auth_headers(user_id="user_b", email="b@test.com")

    g1 = client.post(
        "/api/games",
        headers=user_a,
        json={"name": "Campaign One", "creator_power": "FRANCE", "display_name": "Envoy"},
    ).json()["game_id"]
    g2 = client.post(
        "/api/games",
        headers=user_b,
        json={"name": "Campaign Two", "creator_power": "GERMANY", "display_name": "Kaiser"},
    ).json()["game_id"]
    join_res = client.post(
        f"/api/games/{g2}/join",
        headers=user_a,
        json={"power": "ITALY", "display_name": "Envoy"},
    )
    assert join_res.status_code == 200

    res = client.patch(
        "/api/account/profile",
        headers=user_a,
        json={"display_name": "  Metternich  "},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["display_name"] == "Metternich"
    assert body["updated_games"] == 2
    assert PROFILE_NAMES["user_a"] == "Metternich"
    assert calls == [("user_a", "Metternich")]

    assert GAME_SUMMARIES[g1].participants["FRANCE"].display_name == "Metternich"
    assert GAME_SUMMARIES[g2].participants["ITALY"].display_name == "Metternich"
    assert GAME_SUMMARIES[g2].participants["GERMANY"].display_name == "Kaiser"

    browse = client.get("/api/games/browse").json()
    by_id = {row["game_id"]: row for row in browse["games"]}
    assert by_id[g1]["host_name"] == "Metternich"
    assert by_id[g2]["host_name"] == "Kaiser"


def test_hydrate_summary_profiles_resolves_registered_names(clean_profiles):
    PROFILE_NAMES["u1"] = "Cavour"
    summary = MultiplayerGameSummary(
        game_id="g_hydrate",
        name="Test",
        created_by="a@test.com",
        created_at="2026-01-01T00:00:00Z",
        participants={
            "ITALY": GameParticipant(
                user_id="u1",
                display_name="OldName",
                power="ITALY",
                joined_at="2026-01-01T00:00:00Z",
            ),
            "AUSTRIA": GameParticipant(
                user_id="guest_1",
                display_name="GuestPlayer",
                power="AUSTRIA",
                joined_at="2026-01-01T00:00:00Z",
            ),
        },
    )
    hydrate_summary_profiles(summary)
    assert summary.participants["ITALY"].display_name == "Cavour"
    assert summary.participants["AUSTRIA"].display_name == "GuestPlayer"


def test_normalized_participant_rpc_and_summary_strip_uuid_display_name(clean_profiles):
    from storage.supabase import build_summary_from_row, serialize_participant_for_rpc

    uid = "11111111-1111-1111-1111-111111111111"
    france_part = GameParticipant(
        user_id=uid,
        display_name="Talleyrand",
        power="FRANCE",
        joined_at="2026-01-01T00:00:00Z",
    )
    italy_part = GameParticipant(
        user_id="guest",
        display_name="GuestPlayer",
        power="ITALY",
        joined_at="2026-01-01T00:00:00Z",
    )

    france_seat = serialize_participant_for_rpc(france_part, is_finalized=False)
    italy_seat = serialize_participant_for_rpc(italy_part, is_finalized=False)
    assert france_seat["user_id"] == uid
    assert france_seat["guest_display_name"] is None
    assert italy_seat["guest_id"] == "guest"
    assert italy_seat["guest_display_name"] == "GuestPlayer"

    PROFILE_NAMES[uid] = "Talleyrand"
    reloaded = build_summary_from_row(
        {
            "room_code": "g_norm",
            "name": "Norm Test",
            "game_type": "PUBLIC",
            "status": "waiting",
            "host_user_id": uid,
            "game_participants": [france_seat, italy_seat],
        }
    )
    assert reloaded is not None
    hydrate_summary_profiles(reloaded)
    assert reloaded.participants["FRANCE"].display_name == "Talleyrand"
    assert reloaded.participants["ITALY"].display_name == "GuestPlayer"


def test_sync_lobby_with_db_uses_profile_ttl_cache():
    import asyncio
    from unittest.mock import AsyncMock, patch

    from api import games as games_api
    from storage.profiles import PROFILE_FETCHED_AT, PROFILE_TTL_SECONDS
    from storage.store import GAME_SUMMARIES

    uid = "33333333-3333-3333-3333-333333333333"
    summary = MultiplayerGameSummary(
        game_id="g_profile_ttl",
        name="Profile TTL",
        map_id="standard",
        status="waiting",
        season="Spring",
        year=1901,
        phase="Movement",
        created_by="",
        creator_id=uid,
        created_at="2026-11-05T00:00:00Z",
        participants={},
        finalized_powers=[],
    )
    load_summaries = AsyncMock(return_value={"g_profile_ttl": summary})
    load_profiles = AsyncMock(return_value={uid: "CachedEnvoy"})

    async def run_test():
        games_api.reset_lobby_cache()
        PROFILE_FETCHED_AT.pop(uid, None)
        PROFILE_NAMES.pop(uid, None)
        with (
            patch.object(games_api.supabase, "is_persistence_enabled", return_value=True),
            patch.object(games_api.supabase, "load_all_summaries_from_db", load_summaries),
            patch.object(games_api.supabase, "load_profile_names_by_ids_from_db", load_profiles),
        ):
            await games_api.sync_lobby_with_db(force=True)
            await games_api.sync_lobby_with_db(force=True)
            assert load_profiles.await_count == 1
            assert PROFILE_NAMES[uid] == "CachedEnvoy"

            PROFILE_FETCHED_AT[uid] -= PROFILE_TTL_SECONDS + 1.0
            await games_api.sync_lobby_with_db(force=True)
            assert load_profiles.await_count == 2

    try:
        asyncio.run(run_test())
    finally:
        GAME_SUMMARIES.pop("g_profile_ttl", None)
        PROFILE_NAMES.pop(uid, None)
        PROFILE_FETCHED_AT.pop(uid, None)
        games_api.reset_lobby_cache()


def test_update_account_profile_does_not_overwrite_summary_created_by(monkeypatch):
    from unittest.mock import AsyncMock

    from security.auth import AuthUser, get_current_user

    uid = "44444444-4444-4444-4444-444444444444"
    summary = MultiplayerGameSummary(
        game_id="g_keep_created_by",
        name="Keep Created By",
        created_by="",
        creator_id=uid,
        created_at="2026-01-01T00:00:00Z",
        participants={
            "FRANCE": GameParticipant(
                user_id=uid,
                display_name="OldName",
                power="FRANCE",
                joined_at="2026-01-01T00:00:00Z",
            )
        },
    )
    GAME_SUMMARIES["g_keep_created_by"] = summary

    monkeypatch.setattr("storage.supabase.upsert_profile_display_name", AsyncMock())
    monkeypatch.setattr("storage.supabase.save_game_to_db", AsyncMock())
    app.dependency_overrides[get_current_user] = lambda: AuthUser(
        user_id=uid, email="u@test.com", display_name="OldName"
    )
    try:
        client = TestClient(app)
        resp = client.patch("/api/account/profile", json={"display_name": "NewName"})
        assert resp.status_code == 200
        assert summary.created_by == ""
        assert summary.participants["FRANCE"].display_name == "NewName"
        assert PROFILE_NAMES[uid] == "NewName"
    finally:
        app.dependency_overrides.pop(get_current_user, None)
        GAME_SUMMARIES.pop("g_keep_created_by", None)
        PROFILE_NAMES.pop(uid, None)


def test_update_account_profile_skips_redundant_game_db_write_for_uuid(clean_profiles, monkeypatch):
    from unittest.mock import AsyncMock

    from scenarios.presets import build_scenario
    from security.auth import AuthUser, get_current_user
    from storage.store import GAMES

    uid = "55555555-5555-5555-5555-555555555555"
    gid = "g_uuid_no_rewrite"
    GAMES[gid] = build_scenario("standard_1901", "FRANCE", gid)
    GAME_SUMMARIES[gid] = MultiplayerGameSummary(
        game_id=gid,
        name="UUID Rename Test",
        created_by="",
        creator_id=uid,
        created_at="2026-01-01T00:00:00Z",
        participants={
            "FRANCE": GameParticipant(
                user_id=uid,
                display_name="OldName",
                power="FRANCE",
                joined_at="2026-01-01T00:00:00Z",
            )
        },
    )

    upsert_mock = AsyncMock(return_value=True)
    save_mock = AsyncMock(return_value=True)
    monkeypatch.setattr("storage.supabase.is_persistence_enabled", lambda: True)
    monkeypatch.setattr("storage.supabase.upsert_profile_display_name", upsert_mock)
    monkeypatch.setattr("storage.supabase.save_game_to_db", save_mock)
    app.dependency_overrides[get_current_user] = lambda: AuthUser(user_id=uid)
    try:
        resp = client.patch("/api/account/profile", json={"display_name": "Talleyrand"})
        assert resp.status_code == 200
        assert upsert_mock.await_count == 1
        assert save_mock.await_count == 0
        assert PROFILE_NAMES[uid] == "Talleyrand"
        assert GAME_SUMMARIES[gid].participants["FRANCE"].display_name == "Talleyrand"
    finally:
        app.dependency_overrides.pop(get_current_user, None)
        GAMES.pop(gid, None)
        GAME_SUMMARIES.pop(gid, None)


def test_account_full_name_requires_auth(clean_profiles):
    assert client.get("/api/account/name").status_code == 401
    assert client.put("/api/account/name", json={"full_name": "Klemens"}).status_code == 401


def test_account_full_name_save_get_clear_and_validate(clean_profiles, monkeypatch):
    from unittest.mock import AsyncMock

    from security.auth import AuthUser, get_current_user
    from storage.profiles import PROFILE_META

    uid = "66666666-6666-6666-6666-666666666666"
    save_mock = AsyncMock(return_value=True)
    monkeypatch.setattr("storage.supabase.is_persistence_enabled", lambda: True)
    monkeypatch.setattr("storage.supabase.update_profile_full_name", save_mock)
    app.dependency_overrides[get_current_user] = lambda: AuthUser(user_id=uid)
    try:
        too_long = client.put("/api/account/name", json={"full_name": "A" * 81})
        assert too_long.status_code == 422

        saved = client.put("/api/account/name", json={"full_name": "  Klemens   von Metternich  "})
        assert saved.status_code == 200
        assert saved.json() == {"status": "ok", "full_name": "Klemens von Metternich"}
        save_mock.assert_awaited_with(uid, "Klemens von Metternich")

        fetched = client.get("/api/account/name")
        assert fetched.status_code == 200
        assert fetched.json() == {"status": "ok", "full_name": "Klemens von Metternich"}

        cleared = client.put("/api/account/name", json={"full_name": "   "})
        assert cleared.status_code == 200
        assert cleared.json() == {"status": "ok", "full_name": None}
        save_mock.assert_awaited_with(uid, None)
    finally:
        app.dependency_overrides.pop(get_current_user, None)
        PROFILE_META.pop(uid, None)


def test_update_portrait_requires_auth(clean_profiles):
    res = client.put("/api/account/portrait", json={"portrait_id": "pershing"})
    assert res.status_code == 401


def test_update_portrait_rejects_path_tricks(clean_profiles):
    headers = _auth_headers(user_id="user_a", email="a@test.com")
    for bad in ("../x", "a/b", "UPPER", "", "a.jpg", "x" * 41):
        res = client.put("/api/account/portrait", headers=headers, json={"portrait_id": bad})
        assert res.status_code == 422, bad


def test_update_portrait_sets_and_clears(clean_profiles, monkeypatch):
    saved: list[tuple[str, str | None]] = []

    async def fake_update(user_id: str, avatar_url: str | None, client=None):
        saved.append((user_id, avatar_url))
        return True

    monkeypatch.setattr("storage.supabase.update_profile_avatar", fake_update)
    headers = _auth_headers(user_id="user_a", email="a@test.com")

    res = client.put("/api/account/portrait", headers=headers, json={"portrait_id": "pershing"})
    assert res.status_code == 200
    assert res.json()["avatar_url"] == "/portraits/pershing.jpg"
    assert PROFILE_META["user_a"]["avatar_url"] == "/portraits/pershing.jpg"

    res = client.put("/api/account/portrait", headers=headers, json={"portrait_id": None})
    assert res.json()["avatar_url"] is None
    assert saved == [("user_a", "/portraits/pershing.jpg"), ("user_a", None)]


def test_my_profile_returns_portrait_after_update(clean_profiles, monkeypatch):
    monkeypatch.setattr("storage.supabase.update_profile_avatar", AsyncMock(return_value=True))
    headers = _auth_headers(user_id="user_a", email="a@test.com")
    PROFILE_NAMES["user_a"] = "General Pershing"

    put_res = client.put("/api/account/portrait", headers=headers, json={"portrait_id": "pershing"})
    assert put_res.status_code == 200

    profile_res = client.get("/api/users/me/profile", headers=headers)
    assert profile_res.status_code == 200
    assert profile_res.json()["avatar_url"] == "/portraits/pershing.jpg"


def test_ensure_profile_meta_loaded_hydrates_avatar_from_db(clean_profiles, monkeypatch):
    from storage.profiles import ensure_profile_meta_loaded

    uid = "11111111-1111-4111-8111-111111111111"
    monkeypatch.setattr("storage.supabase.is_persistence_enabled", lambda: True)
    monkeypatch.setattr(
        "storage.supabase.load_profile_row_from_db",
        AsyncMock(
            return_value={
                "id": uid,
                "display_name": "Foch",
                "avatar_url": "/portraits/foch.jpg",
                "created_at": "2026-01-01T00:00:00Z",
            }
        ),
    )

    asyncio.run(ensure_profile_meta_loaded(uid))
    assert PROFILE_META[uid]["avatar_url"] == "/portraits/foch.jpg"
    assert PROFILE_META[uid]["created_at"] == "2026-01-01T00:00:00Z"
    assert PROFILE_NAMES[uid] == "Foch"


def test_update_profile_db_failure_returns_503_and_does_not_mutate_cache(
    clean_profiles, monkeypatch
):
    from scenarios.presets import build_scenario
    from security.auth import AuthUser, get_current_user
    from storage.profiles import PROFILE_FETCHED_AT
    from storage.store import GAMES

    uid = "66666666-6666-4666-8666-666666666666"
    gid = "g_profile_fail"
    PROFILE_NAMES[uid] = "OriginalName"
    PROFILE_FETCHED_AT.pop(uid, None)
    GAMES[gid] = build_scenario("standard_1901", "FRANCE", gid)
    GAME_SUMMARIES[gid] = MultiplayerGameSummary(
        game_id=gid,
        name="Profile Fail Test",
        created_by="",
        creator_id=uid,
        created_at="2026-01-01T00:00:00Z",
        participants={
            "FRANCE": GameParticipant(
                user_id=uid,
                display_name="OriginalName",
                power="FRANCE",
                joined_at="2026-01-01T00:00:00Z",
            )
        },
    )

    broadcast_game = AsyncMock()
    broadcast_lobby = AsyncMock()
    monkeypatch.setattr("storage.supabase.is_persistence_enabled", lambda: True)
    monkeypatch.setattr(
        "storage.supabase.upsert_profile_display_name", AsyncMock(return_value=False)
    )
    monkeypatch.setattr("api.account.broadcast_game_update", broadcast_game)
    monkeypatch.setattr("api.account.broadcast_lobby_update", broadcast_lobby)
    app.dependency_overrides[get_current_user] = lambda: AuthUser(user_id=uid)
    try:
        res = client.patch("/api/account/profile", json={"display_name": "UnsavedName"})
        assert res.status_code == 503
        assert PROFILE_NAMES[uid] == "OriginalName"
        assert uid not in PROFILE_FETCHED_AT
        assert GAME_SUMMARIES[gid].participants["FRANCE"].display_name == "OriginalName"
        assert broadcast_game.await_count == 0
        assert broadcast_lobby.await_count == 0
    finally:
        app.dependency_overrides.pop(get_current_user, None)
        GAMES.pop(gid, None)
        GAME_SUMMARIES.pop(gid, None)
        PROFILE_FETCHED_AT.pop(uid, None)


def test_taking_another_players_username_returns_409_and_keeps_the_old_name(
    clean_profiles, monkeypatch
):
    from storage.supabase import DisplayNameTaken

    PROFILE_NAMES["user_a"] = "OriginalName"
    monkeypatch.setattr(
        "storage.supabase.upsert_profile_display_name", AsyncMock(side_effect=DisplayNameTaken)
    )
    res = client.patch(
        "/api/account/profile",
        headers=_auth_headers(user_id="user_a", email="a@test.com"),
        json={"display_name": "Metternich"},
    )
    assert res.status_code == 409
    assert "already taken" in res.json()["detail"]
    assert PROFILE_NAMES["user_a"] == "OriginalName"


def test_the_stand_in_name_cannot_be_chosen(clean_profiles):
    PROFILE_NAMES["user_a"] = "OriginalName"
    res = client.patch(
        "/api/account/profile",
        headers=_auth_headers(user_id="user_a", email="a@test.com"),
        json={"display_name": " envoy "},
    )
    assert res.status_code == 409
    assert PROFILE_NAMES["user_a"] == "OriginalName"


def test_update_portrait_db_failure_returns_503_and_does_not_mutate_cache(
    clean_profiles, monkeypatch
):
    from security.auth import AuthUser, get_current_user

    uid = "77777777-7777-4777-8777-777777777777"
    PROFILE_META[uid] = {"avatar_url": "/portraits/foch.jpg", "created_at": "2026-01-01T00:00:00Z"}

    monkeypatch.setattr("storage.supabase.is_persistence_enabled", lambda: True)
    monkeypatch.setattr("storage.supabase.update_profile_avatar", AsyncMock(return_value=False))
    app.dependency_overrides[get_current_user] = lambda: AuthUser(user_id=uid)
    try:
        res = client.put("/api/account/portrait", json={"portrait_id": "pershing"})
        assert res.status_code == 503
        assert PROFILE_META[uid]["avatar_url"] == "/portraits/foch.jpg"
        assert PROFILE_META[uid]["created_at"] == "2026-01-01T00:00:00Z"
    finally:
        app.dependency_overrides.pop(get_current_user, None)


def test_portrait_update_before_profile_visit_still_loads_created_at(clean_profiles, monkeypatch):
    from security.auth import AuthUser, get_current_user

    uid = "88888888-8888-4888-8888-888888888888"
    load_row = AsyncMock(
        return_value={
            "id": uid,
            "display_name": "Pershing",
            "avatar_url": "/portraits/pershing.jpg",
            "created_at": "2025-11-11T11:00:00Z",
        }
    )
    monkeypatch.setattr("storage.supabase.is_persistence_enabled", lambda: True)
    monkeypatch.setattr("storage.supabase.update_profile_avatar", AsyncMock(return_value=True))
    monkeypatch.setattr("storage.supabase.load_profile_row_from_db", load_row)
    app.dependency_overrides[get_current_user] = lambda: AuthUser(user_id=uid)
    try:
        put_res = client.put("/api/account/portrait", json={"portrait_id": "pershing"})
        assert put_res.status_code == 200
        assert PROFILE_META[uid] == {"avatar_url": "/portraits/pershing.jpg"}

        profile_res = client.get("/api/users/me/profile")
        assert profile_res.status_code == 200
        body = profile_res.json()
        assert body["avatar_url"] == "/portraits/pershing.jpg"
        assert body["joined_at"] == "2025-11-11T11:00:00Z"
        assert load_row.await_count == 1
    finally:
        app.dependency_overrides.pop(get_current_user, None)


def test_ensure_profile_meta_loaded_refetches_when_created_at_missing(clean_profiles, monkeypatch):
    from storage.profiles import ensure_profile_meta_loaded

    uid = "99999999-9999-4999-8999-999999999999"
    PROFILE_META[uid] = {"avatar_url": "/portraits/pershing.jpg"}
    load_row = AsyncMock(
        return_value={
            "id": uid,
            "display_name": "Joffre",
            "avatar_url": "/portraits/pershing.jpg",
            "created_at": "2025-05-01T00:00:00Z",
        }
    )
    monkeypatch.setattr("storage.supabase.is_persistence_enabled", lambda: True)
    monkeypatch.setattr("storage.supabase.load_profile_row_from_db", load_row)

    asyncio.run(ensure_profile_meta_loaded(uid))
    assert load_row.await_count == 1
    assert PROFILE_META[uid]["created_at"] == "2025-05-01T00:00:00Z"
    assert PROFILE_META[uid]["avatar_url"] == "/portraits/pershing.jpg"
    assert PROFILE_NAMES[uid] == "Joffre"

    # Once created_at is present, subsequent calls short-circuit.
    asyncio.run(ensure_profile_meta_loaded(uid))
    assert load_row.await_count == 1


def test_send_account_magic_link_returns_generic_sent_and_rate_limits(monkeypatch):
    from security.auth_rate_limit import MAX_AUTH_ATTEMPTS, reset_auth_rate_limits

    reset_auth_rate_limits()
    monkeypatch.setattr("storage.supabase.send_magic_link_for_identifier", AsyncMock())
    for _ in range(MAX_AUTH_ATTEMPTS):
        res = client.post(
            "/api/account/magic-link",
            json={"identifier": "Metternich", "redirect_to": "http://localhost:5173"},
        )
        assert res.status_code == 200
        assert res.json() == {"sent": True}

    blocked = client.post(
        "/api/account/magic-link",
        json={"identifier": "Metternich"},
    )
    assert blocked.status_code == 429
    reset_auth_rate_limits()


@pytest.mark.parametrize(
    ("path", "sender"),
    [
        ("/api/account/magic-link", "send_magic_link_for_identifier"),
        ("/api/account/password-reset", "send_password_reset_for_identifier"),
    ],
)
def test_an_auth_email_cooldown_says_wait_instead_of_unavailable(monkeypatch, path, sender):
    from security.auth_rate_limit import reset_auth_rate_limits
    from storage.supabase_http import SupabaseRateLimited

    reset_auth_rate_limits()
    monkeypatch.setattr(
        f"storage.supabase.{sender}", AsyncMock(side_effect=SupabaseRateLimited("HTTP 429"))
    )
    res = client.post(path, json={"identifier": "m@example.com"})
    assert res.status_code == 429
    detail = res.json()["detail"]
    assert "unavailable" not in detail.lower()
    assert "wait a minute" in detail
    reset_auth_rate_limits()


def test_login_with_identifier_returns_tokens_and_rate_limits(monkeypatch):
    from security.auth_rate_limit import MAX_AUTH_ATTEMPTS, reset_auth_rate_limits

    reset_auth_rate_limits()
    monkeypatch.setattr(
        "storage.supabase.sign_in_with_identifier",
        AsyncMock(return_value=("access_1", "refresh_1")),
    )
    ok = client.post(
        "/api/account/login",
        json={"identifier": "Metternich", "password": "secret123"},
    )
    assert ok.status_code == 200
    assert ok.json() == {"access_token": "access_1", "refresh_token": "refresh_1"}

    monkeypatch.setattr("storage.supabase.sign_in_with_identifier", AsyncMock(return_value=None))
    for _ in range(MAX_AUTH_ATTEMPTS):
        bad = client.post(
            "/api/account/login",
            json={"identifier": "Metternich", "password": "wrong"},
        )
        assert bad.status_code == 401
        assert bad.json()["detail"] == "Invalid credentials."

    blocked = client.post(
        "/api/account/login",
        json={"identifier": "Metternich", "password": "wrong"},
    )
    assert blocked.status_code == 429
    reset_auth_rate_limits()


def test_send_account_password_reset_returns_generic_sent_and_rate_limits(monkeypatch):
    from security.auth_rate_limit import MAX_AUTH_ATTEMPTS, reset_auth_rate_limits
    from storage.supabase_http import SupabaseUnavailable

    reset_auth_rate_limits()
    bad_req = client.post("/api/account/password-reset", json={"identifier": " @ "})
    assert bad_req.status_code == 422

    monkeypatch.setattr(
        "storage.supabase.send_password_reset_for_identifier",
        AsyncMock(side_effect=SupabaseUnavailable("down")),
    )
    down = client.post("/api/account/password-reset", json={"identifier": "Metternich"})
    assert down.status_code == 503

    reset_auth_rate_limits()
    monkeypatch.setattr("storage.supabase.send_password_reset_for_identifier", AsyncMock())
    for identifier in ("Metternich", "unknown_user@example.com"):
        res = client.post(
            "/api/account/password-reset",
            json={"identifier": identifier, "redirect_to": "http://localhost:5173"},
        )
        assert res.status_code == 200
        assert res.json() == {"sent": True}

    for _ in range(MAX_AUTH_ATTEMPTS - 2):
        res = client.post("/api/account/password-reset", json={"identifier": "Metternich"})
        assert res.status_code == 200

    blocked = client.post("/api/account/password-reset", json={"identifier": "Metternich"})
    assert blocked.status_code == 429
    reset_auth_rate_limits()


def test_login_valid_signin_does_not_reset_other_accounts_or_ip_cap(monkeypatch):
    from security.auth_rate_limit import (
        MAX_AUTH_ATTEMPTS,
        MAX_LOGIN_IP_FAILURES,
        reset_auth_rate_limits,
    )

    reset_auth_rate_limits()

    async def fake_sign_in(identifier: str, password: str):
        if identifier == "attacker@example.com" and password == "goodpass":
            return ("acc_ok", "ref_ok")
        return None

    monkeypatch.setattr("storage.supabase.sign_in_with_identifier", fake_sign_in)

    # 9 failures on victim + 1 valid login on attacker must NOT reset victim's pair count.
    for _ in range(MAX_AUTH_ATTEMPTS - 1):
        res = client.post(
            "/api/account/login",
            json={"identifier": "victim@example.com", "password": "wrong"},
        )
        assert res.status_code == 401
    ok = client.post(
        "/api/account/login",
        json={"identifier": "attacker@example.com", "password": "goodpass"},
    )
    assert ok.status_code == 200
    tenth = client.post(
        "/api/account/login",
        json={"identifier": "victim@example.com", "password": "wrong"},
    )
    assert tenth.status_code == 401
    blocked = client.post(
        "/api/account/login",
        json={"identifier": "victim@example.com", "password": "wrong"},
    )
    assert blocked.status_code == 429

    # Valid login clears only that (IP, attacker) pair; failures across accounts still hit IP cap.
    reset_auth_rate_limits()
    for i in range(MAX_LOGIN_IP_FAILURES):
        res = client.post(
            "/api/account/login",
            json={"identifier": f"user_{i}@example.com", "password": "wrong"},
        )
        assert res.status_code == 401
        if i == 5:
            ok_mid = client.post(
                "/api/account/login",
                json={"identifier": "attacker@example.com", "password": "goodpass"},
            )
            assert ok_mid.status_code == 200
    capped = client.post(
        "/api/account/login",
        json={"identifier": "attacker@example.com", "password": "goodpass"},
    )
    assert capped.status_code == 429
    reset_auth_rate_limits()


@pytest.mark.parametrize(
    ("path", "sender"),
    [
        ("/api/account/magic-link", "send_magic_link_for_identifier"),
        ("/api/account/password-reset", "send_password_reset_for_identifier"),
    ],
)
def test_auth_email_endpoints_validate_redirect_to_origin(monkeypatch, path, sender):
    from security.auth_rate_limit import reset_auth_rate_limits
    from security.redirect import sanitize_redirect_to

    reset_auth_rate_limits()
    mock_send = AsyncMock()
    monkeypatch.setattr(f"storage.supabase.{sender}", mock_send)

    # Hosted mode allows FRONTEND_ORIGIN (comma-separated) and rejects others.
    monkeypatch.setenv("ENVIRONMENT", "production")
    monkeypatch.delenv("PUBLIC_APP_URL", raising=False)
    monkeypatch.setenv("FRONTEND_ORIGIN", "https://traitoro.us, https://www.traitoro.us")
    assert client.post(path, json={"identifier": "m@example.com"}).status_code == 200
    assert mock_send.await_args.args == ("m@example.com", None)

    for allowed_url in ("https://traitoro.us/reset", "https://www.traitoro.us"):
        assert (
            client.post(
                path,
                json={"identifier": "m@example.com", "redirect_to": allowed_url},
            ).status_code
            == 200
        )
        assert mock_send.await_args.args == ("m@example.com", allowed_url)

    for bad_url in (
        "https://evil.example/phish",
        "https://traitoro.us.evil.example/",
        "https://traitoro.us@evil.example/",
        "http://localhost:5173",
        "javascript:alert(1)",
        "https://traitoro.us:99999/",
    ):
        res = client.post(path, json={"identifier": "m@example.com", "redirect_to": bad_url})
        assert res.status_code == 400, f"expected 400 for {bad_url}, got {res.status_code}"
        assert sanitize_redirect_to(bad_url) is None

    # Documented single-container Cloud Run deploy with PUBLIC_APP_URL set allows the configured
    # origin and its HTTPS www/apex sibling, while rejecting arbitrary Host headers and subdomains.
    reset_auth_rate_limits()
    monkeypatch.delenv("FRONTEND_ORIGIN", raising=False)
    monkeypatch.setenv("PUBLIC_APP_URL", "https://traitoro.us")
    assert (
        client.post(
            path,
            json={"identifier": "m@example.com", "redirect_to": "https://traitoro.us"},
        ).status_code
        == 200
    )
    assert (
        client.post(
            path,
            headers={"Host": "www.traitoro.us"},
            json={"identifier": "m@example.com", "redirect_to": "https://www.traitoro.us"},
        ).status_code
        == 200
    )
    # Spoofed Host headers, other subdomains, cross-origin, and plain http downgrade are rejected.
    assert (
        client.post(
            path,
            headers={"Host": "spoofed.example"},
            json={"identifier": "m@example.com", "redirect_to": "https://spoofed.example"},
        ).status_code
        == 400
    )
    assert (
        client.post(
            path,
            json={"identifier": "m@example.com", "redirect_to": "https://other.traitoro.us"},
        ).status_code
        == 400
    )
    assert (
        client.post(
            path,
            headers={"Host": "www.traitoro.us"},
            json={"identifier": "m@example.com", "redirect_to": "https://evil.example"},
        ).status_code
        == 400
    )
    assert (
        client.post(
            path,
            headers={"Host": "www.traitoro.us"},
            json={"identifier": "m@example.com", "redirect_to": "http://www.traitoro.us"},
        ).status_code
        == 400
    )

    # Hosted with both FRONTEND_ORIGIN and PUBLIC_APP_URL unset rejects mismatched origins.
    monkeypatch.delenv("PUBLIC_APP_URL", raising=False)
    assert (
        client.post(
            path,
            json={"identifier": "m@example.com", "redirect_to": "https://traitoro.us"},
        ).status_code
        == 400
    )
    # Matching single-container Host still succeeds when neither env var is set.
    assert (
        client.post(
            path,
            headers={"Host": "traitoro.us"},
            json={"identifier": "m@example.com", "redirect_to": "https://traitoro.us"},
        ).status_code
        == 200
    )

    # Unset ENVIRONMENT also fails closed and must not allow local dev origins.
    monkeypatch.delenv("ENVIRONMENT", raising=False)
    assert (
        client.post(
            path,
            json={"identifier": "m@example.com", "redirect_to": "http://localhost:5173"},
        ).status_code
        == 400
    )

    # Local dev allows localhost loopback ports (e.g. Vite fallback port 5174).
    monkeypatch.setenv("ENVIRONMENT", "development")
    assert (
        client.post(
            path,
            json={"identifier": "m@example.com", "redirect_to": "http://localhost:5174/"},
        ).status_code
        == 200
    )
    reset_auth_rate_limits()


def test_login_concurrent_valid_signin_does_not_pop_rival_failure():
    """Interleaved concurrent valid logins must release only their own IP entry, never a failure."""
    import asyncio

    from security.auth_rate_limit import LOGIN_IP_LIMITER, reset_auth_rate_limits

    reset_auth_rate_limits()
    ip = "203.0.113.42"
    good_tok = LOGIN_IP_LIMITER.record(ip)
    fail_tok_1 = LOGIN_IP_LIMITER.record(ip)
    fail_tok_2 = LOGIN_IP_LIMITER.record(ip)
    assert good_tok != fail_tok_1 != fail_tok_2

    # Valid login finishes after two concurrent failures were recorded.
    LOGIN_IP_LIMITER.release(ip, good_tok)
    remaining = [tok for _, tok in LOGIN_IP_LIMITER._attempts[ip]]
    assert remaining == [fail_tok_1, fail_tok_2]

    # Also verify through the async login endpoint with interleaved awaits.
    reset_auth_rate_limits()
    started_good = asyncio.Event()
    proceed_good = asyncio.Event()

    async def run():
        from api.account import login_with_identifier
        from domain.requests import LoginRequest
        from fastapi import HTTPException
        from starlette.requests import Request
        from storage import supabase

        orig_sign_in = supabase.sign_in_with_identifier

        async def fake_sign_in(identifier: str, password: str):
            if identifier == "attacker@example.com" and password == "goodpass":
                started_good.set()
                await proceed_good.wait()
                return ("acc_ok", "ref_ok")
            return None

        supabase.sign_in_with_identifier = fake_sign_in
        try:
            scope = {
                "type": "http",
                "method": "POST",
                "path": "/api/account/login",
                "headers": [],
                "client": (ip, 12345),
            }
            req = Request(scope)
            good_task = asyncio.create_task(
                login_with_identifier(
                    LoginRequest(identifier="attacker@example.com", password="goodpass"), req
                )
            )
            await started_good.wait()
            with pytest.raises(HTTPException) as exc:
                await login_with_identifier(
                    LoginRequest(identifier="victim@example.com", password="wrong"), req
                )
            assert exc.value.status_code == 401
            proceed_good.set()
            res = await good_task
            assert res.access_token == "acc_ok"
            # Exactly one failure (the victim's) must remain in LOGIN_IP_LIMITER.
            assert len(LOGIN_IP_LIMITER._attempts.get(ip, ())) == 1
        finally:
            supabase.sign_in_with_identifier = orig_sign_in
            reset_auth_rate_limits()

    asyncio.run(run())
