"""Supabase calls behind account deletion (#591) and the deleted-account seat in the codec."""

import asyncio
import os
from unittest.mock import AsyncMock, patch
from urllib.parse import unquote

import httpx
import pytest
from domain.game_state import GameParticipant
from domain.ids import DELETED_ACCOUNT_ID, DELETED_ACCOUNT_NAME
from storage.supabase import (
    DisplayNameTaken,
    SupabaseRateLimited,
    SupabaseUnavailable,
    build_summary_from_row,
    delete_auth_user,
    forget_account_in_db,
    load_account_game_ids,
    send_magic_link_for_identifier,
    send_password_reset_for_identifier,
    serialize_participant_for_rpc,
    sign_in_with_identifier,
    upsert_profile_display_name,
)

UID = "11111111-1111-1111-1111-111111111111"
ENV = {"SUPABASE_URL": "https://proj.supabase.co", "SUPABASE_KEY": "service_key"}


def test_account_games_read_seats_and_hosted_games():
    async def run():
        mock = AsyncMock(spec=httpx.AsyncClient)
        mock.get.side_effect = [
            httpx.Response(200, json=[{"multiplayer_games": {"room_code": "mp_a"}}]),
            httpx.Response(200, json=[{"room_code": "mp_b"}, {"room_code": "mp_a"}]),
        ]
        with patch.dict(os.environ, ENV):
            assert await load_account_game_ids(UID, client=mock) == {"mp_a", "mp_b"}
        urls = [call.args[0] for call in mock.get.call_args_list]
        assert f"user_id=eq.{UID}" in urls[0] and "left_at=is.null" in urls[0]
        assert f"host_user_id=eq.{UID}" in urls[1]

    asyncio.run(run())


@pytest.mark.parametrize(
    "response",
    [httpx.Response(503, text="down"), httpx.Response(200, json={"message": "?"})],
)
def test_a_failed_account_games_read_is_never_empty(response):
    async def run():
        mock = AsyncMock(spec=httpx.AsyncClient)
        mock.get.return_value = response
        with patch.dict(os.environ, ENV), pytest.raises(SupabaseUnavailable):
            await load_account_game_ids(UID, client=mock)

        unreachable = AsyncMock(spec=httpx.AsyncClient)
        unreachable.get.side_effect = httpx.ConnectError("no route")
        with patch.dict(os.environ, ENV), pytest.raises(SupabaseUnavailable):
            await load_account_game_ids(UID, client=unreachable)

    asyncio.run(run())


def test_auth_user_is_deleted_with_the_service_role():
    async def run():
        mock = AsyncMock(spec=httpx.AsyncClient)
        mock.delete.return_value = httpx.Response(200)
        with patch.dict(os.environ, ENV):
            assert await delete_auth_user(UID, client=mock) is True
        call = mock.delete.call_args
        assert call.args[0] == f"https://proj.supabase.co/auth/v1/admin/users/{UID}"
        assert call.kwargs["headers"]["Authorization"] == "Bearer service_key"

        mock.delete.return_value = httpx.Response(404)
        with patch.dict(os.environ, ENV):
            assert await delete_auth_user(UID, client=mock) is True
        mock.delete.return_value = httpx.Response(500, text="boom")
        with patch.dict(os.environ, ENV):
            assert await delete_auth_user(UID, client=mock) is False

    asyncio.run(run())


def test_forget_account_calls_the_rpc():
    async def run():
        mock = AsyncMock(spec=httpx.AsyncClient)
        mock.post.return_value = httpx.Response(204)
        with patch.dict(os.environ, ENV):
            assert await forget_account_in_db(UID, client=mock) is True
        call = mock.post.call_args
        assert call.args[0].endswith("/rest/v1/rpc/forget_account")
        assert call.kwargs["json"] == {"p_user_id": UID}

    asyncio.run(run())


def test_deleted_account_seat_round_trips_with_no_ids():
    seat = GameParticipant(
        user_id=DELETED_ACCOUNT_ID,
        display_name=DELETED_ACCOUNT_NAME,
        power="FRANCE",
        joined_at="2026-01-01T00:00:00Z",
    )
    payload = serialize_participant_for_rpc(seat, is_finalized=False)
    assert payload["user_id"] is None
    assert payload["guest_id"] is None
    assert payload["guest_display_name"] is None

    summary = build_summary_from_row(
        {
            "room_code": "mp_done",
            "game_type": "PUBLIC",
            "status": "completed",
            "game_participants": [
                {"power": "FRANCE", "user_id": None, "guest_id": None, "left_at": None},
                {"power": "ENGLAND", "user_id": None, "guest_id": "guest_7", "left_at": None},
            ],
        }
    )
    assert summary is not None
    assert summary.participants["FRANCE"].user_id == DELETED_ACCOUNT_ID
    assert summary.participants["FRANCE"].display_name == DELETED_ACCOUNT_NAME
    assert summary.participants["ENGLAND"].user_id == "guest_7"


def test_send_magic_link_for_identifier_resolves_username_server_side():
    async def run():
        mock = AsyncMock(spec=httpx.AsyncClient)
        mock.get.side_effect = [
            httpx.Response(200, json=[{"id": UID, "display_name": "Metternich"}]),
            httpx.Response(200, json={"id": UID, "email": "m@example.com"}),
        ]
        mock.post.return_value = httpx.Response(200, json={})
        with patch.dict(os.environ, ENV):
            await send_magic_link_for_identifier("Metternich", "http://localhost:5173", client=mock)
        assert mock.post.call_args.kwargs["json"] == {
            "email": "m@example.com",
            "create_user": False,
        }

    asyncio.run(run())


@pytest.mark.parametrize(
    "send", [send_magic_link_for_identifier, send_password_reset_for_identifier]
)
def test_an_auth_email_cooldown_is_rate_limited_not_unavailable(send):
    """Supabase answers 429 when the same address asks again within its cooldown (~60 s)."""

    async def run():
        mock = AsyncMock(spec=httpx.AsyncClient)
        mock.post.return_value = httpx.Response(
            429, json={"error_code": "over_email_send_rate_limit"}
        )
        with patch.dict(os.environ, ENV), pytest.raises(SupabaseRateLimited):
            await send("m@example.com", client=mock)

    asyncio.run(run())


def test_sign_in_with_identifier_resolves_username_server_side():
    async def run():
        mock = AsyncMock(spec=httpx.AsyncClient)
        mock.get.side_effect = [
            httpx.Response(200, json=[{"id": UID, "display_name": "Metternich"}]),
            httpx.Response(200, json={"id": UID, "email": "m@example.com"}),
        ]
        mock.post.return_value = httpx.Response(
            200, json={"access_token": "tok_a", "refresh_token": "tok_r"}
        )
        with patch.dict(os.environ, ENV):
            tokens = await sign_in_with_identifier("Metternich", "secret123", client=mock)
        assert tokens == ("tok_a", "tok_r")
        assert mock.post.call_args.kwargs["json"] == {
            "email": "m@example.com",
            "password": "secret123",
        }

    asyncio.run(run())


def test_send_password_reset_for_identifier_resolves_username_and_hides_unknown():
    async def run():
        mock = AsyncMock(spec=httpx.AsyncClient)
        mock.get.side_effect = [
            httpx.Response(200, json=[{"id": UID, "display_name": "Metternich"}]),
            httpx.Response(200, json={"id": UID, "email": "m@example.com"}),
        ]
        mock.post.return_value = httpx.Response(200, json={})
        with patch.dict(os.environ, ENV):
            await send_password_reset_for_identifier(
                "Metternich", "http://localhost:5173", client=mock
            )
        assert mock.post.call_args.args[0].startswith("https://proj.supabase.co/auth/v1/recover")
        assert "redirect_to=http%3A%2F%2Flocalhost%3A5173" in mock.post.call_args.args[0]
        assert mock.post.call_args.kwargs["json"] == {"email": "m@example.com"}

        # Unknown username does not call /auth/v1/recover
        unknown_mock = AsyncMock(spec=httpx.AsyncClient)
        unknown_mock.get.return_value = httpx.Response(200, json=[])
        with patch.dict(os.environ, ENV):
            await send_password_reset_for_identifier(
                "Nobody", "http://localhost:5173", client=unknown_mock
            )
        assert unknown_mock.post.await_count == 0

        # Direct email skips profile lookup and posts directly
        direct_mock = AsyncMock(spec=httpx.AsyncClient)
        direct_mock.post.return_value = httpx.Response(200, json={})
        with patch.dict(os.environ, ENV):
            await send_password_reset_for_identifier("M@Example.com", client=direct_mock)
        assert direct_mock.get.await_count == 0
        assert direct_mock.post.call_args.kwargs["json"] == {"email": "m@example.com"}

        # Failed upstream raises SupabaseUnavailable
        err_mock = AsyncMock(spec=httpx.AsyncClient)
        err_mock.post.return_value = httpx.Response(503, text="down")
        with patch.dict(os.environ, ENV), pytest.raises(SupabaseUnavailable):
            await send_password_reset_for_identifier("m@example.com", client=err_mock)

    asyncio.run(run())


OTHER_UID = "22222222-2222-2222-2222-222222222222"


def _sign_in_by_name(username: str, rows: list[dict]) -> AsyncMock:
    """Sign in by `username` with `rows` as the profile lookup's answer; return the HTTP mock."""

    async def run():
        mock = AsyncMock(spec=httpx.AsyncClient)
        mock.get.side_effect = [
            httpx.Response(200, json=rows),
            httpx.Response(200, json={"id": UID, "email": "m@example.com"}),
        ]
        mock.post.return_value = httpx.Response(
            200, json={"access_token": "tok_a", "refresh_token": "tok_r"}
        )
        with patch.dict(os.environ, ENV):
            await sign_in_with_identifier(username, "secret123", client=mock)
        return mock

    return asyncio.run(run())


def test_a_name_held_by_two_accounts_resolves_to_neither():
    mock = _sign_in_by_name(
        "Metternich",
        [
            {"id": OTHER_UID, "display_name": "metternich"},
            {"id": UID, "display_name": "Metternich"},
        ],
    )
    assert mock.get.await_count == 1
    assert mock.post.await_count == 0


def test_the_placeholder_name_never_resolves_to_an_account():
    mock = _sign_in_by_name("envoy", [{"id": UID, "display_name": "Envoy"}])
    assert mock.post.await_count == 0


@pytest.mark.parametrize(
    ("username", "pattern"),
    [("a_b%c", r"ilike.a\_b\%c"), ("Star*Lord", "ilike.Star_Lord")],
)
def test_wildcards_in_a_username_match_only_themselves(username, pattern):
    mock = _sign_in_by_name(username, [{"id": UID, "display_name": username}])
    url = unquote(mock.get.call_args_list[0].args[0])
    assert f"display_name={pattern}&" in url
    assert mock.post.call_args.kwargs["json"]["email"] == "m@example.com"


@pytest.mark.parametrize(
    ("status", "code", "taken"), [(409, "23505", True), (409, "23503", False), (500, "", False)]
)
def test_saving_a_name_tells_taken_from_failed(status, code, taken):
    async def run():
        mock = AsyncMock(spec=httpx.AsyncClient)
        mock.post.return_value = httpx.Response(status, json={"code": code})
        with patch.dict(os.environ, ENV):
            if taken:
                with pytest.raises(DisplayNameTaken):
                    await upsert_profile_display_name(UID, "Metternich", client=mock)
            else:
                assert await upsert_profile_display_name(UID, "Metternich", client=mock) is False

    asyncio.run(run())
