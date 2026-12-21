"""Unit tests verifying profile and search queries raise `SupabaseUnavailable` on errors."""

import asyncio
import os
from unittest.mock import AsyncMock, patch

import httpx
import pytest
from storage.supabase_http import SupabaseUnavailable
from storage.supabase_profiles import (
    load_profile_by_display_name_from_db,
    load_profile_name_from_db,
    load_profile_row_from_db,
    search_profiles_in_db,
)
from storage.supabase_search import (
    load_summaries_by_room_codes_from_db,
    load_user_game_ids_from_db,
    search_games_in_db,
)

ENV = {"SUPABASE_URL": "https://proj.supabase.co", "SUPABASE_KEY": "test_key"}
UID = "11111111-1111-1111-1111-111111111111"


@pytest.mark.parametrize(
    "error_kind",
    ["http_503", "connect_error", "invalid_shape"],
)
def test_supabase_profiles_queries_raise_on_error(error_kind: str):
    async def run():
        mock_client = AsyncMock(spec=httpx.AsyncClient)
        if error_kind == "http_503":
            mock_client.get.return_value = httpx.Response(status_code=503, text="upstream down")
        elif error_kind == "connect_error":
            mock_client.get.side_effect = httpx.ConnectError("connection refused")
        else:
            mock_client.get.return_value = httpx.Response(status_code=200, json={"bad": "shape"})

        with patch.dict(os.environ, ENV):
            with pytest.raises(SupabaseUnavailable):
                await load_profile_name_from_db(UID, client=mock_client)
            with pytest.raises(SupabaseUnavailable):
                await load_profile_row_from_db(UID, client=mock_client)
            with pytest.raises(SupabaseUnavailable):
                await search_profiles_in_db("Talleyrand", client=mock_client)
            with pytest.raises(SupabaseUnavailable):
                await load_profile_by_display_name_from_db("Talleyrand", client=mock_client)

    asyncio.run(run())


@pytest.mark.parametrize(
    "error_kind",
    ["http_503", "connect_error", "invalid_shape"],
)
def test_supabase_search_queries_raise_on_error(error_kind: str):
    async def run():
        mock_client = AsyncMock(spec=httpx.AsyncClient)
        if error_kind == "http_503":
            mock_client.get.return_value = httpx.Response(status_code=503, text="upstream down")
        elif error_kind == "connect_error":
            mock_client.get.side_effect = httpx.ConnectError("connection refused")
        else:
            mock_client.get.return_value = httpx.Response(status_code=200, json={"bad": "shape"})

        with patch.dict(os.environ, ENV):
            with pytest.raises(SupabaseUnavailable):
                await search_games_in_db("Europe", client=mock_client)
            with pytest.raises(SupabaseUnavailable):
                await load_user_game_ids_from_db(UID, client=mock_client)
            with pytest.raises(SupabaseUnavailable):
                await load_summaries_by_room_codes_from_db(["room_1"], client=mock_client)

    asyncio.run(run())
