"""The Supabase client's column handling: history in its own column, lobby reads that skip game states."""

import asyncio
import os
from unittest.mock import AsyncMock, patch

import httpx
import pytest
from domain.game_rules import GameRules, PressRule
from domain.game_state import GameParticipant, MultiplayerGameSummary
from scenarios.presets import build_scenario
from storage.supabase import (
    LOBBY_COLUMNS,
    SupabaseUnavailable,
    build_summary_from_row,
    load_all_summaries_from_db,
    load_game_from_db,
    save_game_to_db,
)


def test_save_without_history_leaves_the_column_out_of_the_write():
    async def run_test():
        game = build_scenario("standard_1901", "ENGLAND", "no_history")
        mock_client = AsyncMock(spec=httpx.AsyncClient)
        mock_client.post.return_value = httpx.Response(status_code=201, json=[])
        env = {"SUPABASE_URL": "https://proj.supabase.co", "SUPABASE_KEY": "test_key"}
        with patch.dict(os.environ, env):
            await save_game_to_db("no_history", game, client=mock_client)
            without = mock_client.post.call_args.kwargs["json"]
            await save_game_to_db(
                "no_history", game, history=[game], current_phase_index=3, client=mock_client
            )
            with_phase_idx = mock_client.post.call_args.kwargs["json"]

        # Normalized saves never inline history or summary blobs; phases save via storage.phases.
        assert "history" not in without
        assert "summary" not in without
        assert "history" not in without["game_state"]
        assert "current_phase_index" not in without
        assert "history" not in with_phase_idx
        assert with_phase_idx["current_phase_index"] == 3

    asyncio.run(run_test())


def test_lobby_read_does_not_download_game_states():
    async def run_test():
        mock_client = AsyncMock(spec=httpx.AsyncClient)
        mock_client.get.return_value = httpx.Response(status_code=200, json=[])
        env = {"SUPABASE_URL": "https://proj.supabase.co", "SUPABASE_KEY": "test_key"}
        with patch.dict(os.environ, env):
            await load_all_summaries_from_db(client=mock_client)

        url = mock_client.get.call_args.args[0]
        assert f"select={LOBBY_COLUMNS}" in url
        assert "board_preview" not in LOBBY_COLUMNS.split(",")
        assert "lobby_hidden=eq.false" in url
        assert "*" not in url

    asyncio.run(run_test())


def test_lobby_row_decodes_normalized_participants_and_preview():
    row = {
        "room_code": "lobby_row",
        "name": "Seats",
        "game_type": "PUBLIC",
        "status": "active",
        "has_passcode": False,
        "board_preview": {"ownership": {"PAR": "FRANCE"}, "units": []},
        "game_participants": [
            {
                "power": "FRANCE",
                "user_id": None,
                "guest_id": "host",
                "guest_display_name": "Host",
                "joined_at": "2026-11-05T00:00:00Z",
                "surrendered": False,
                "is_finalized": True,
            }
        ],
    }

    loaded = build_summary_from_row(row)
    assert loaded is not None
    assert list(loaded.participants) == ["FRANCE"]
    assert loaded.finalized_powers == ["FRANCE"]
    assert loaded.board is not None and loaded.board.ownership["PAR"] == "FRANCE"


def test_load_keeps_normalized_phase_history_lazy():
    async def run_test():
        game = build_scenario("standard_1901", "FRANCE", "history_rows")
        snapshot = game.model_dump(mode="json")
        env = {"SUPABASE_URL": "https://proj.supabase.co", "SUPABASE_KEY": "test_key"}
        row = {
            "room_code": "history_rows",
            "name": "x",
            "game_type": "PUBLIC",
            "status": "active",
            "current_phase_index": 12,
            "game_participants": [],
            "game_state": snapshot,
        }
        mock_client = AsyncMock(spec=httpx.AsyncClient)
        mock_client.get.return_value = httpx.Response(status_code=200, json=[row])
        with patch.dict(os.environ, env):
            loaded = await load_game_from_db("history_rows", client=mock_client)

        assert loaded is not None
        assert loaded.phase_count == 12
        assert loaded.history is None

    asyncio.run(run_test())


def test_lobby_raises_unavailable_if_supabase_rejects_projection():
    async def run_test():
        mock_client = AsyncMock(spec=httpx.AsyncClient)
        mock_client.get.return_value = httpx.Response(
            status_code=400, json={"message": "failed to parse select"}
        )
        env = {"SUPABASE_URL": "https://proj.supabase.co", "SUPABASE_KEY": "test_key"}
        with patch.dict(os.environ, env), pytest.raises(SupabaseUnavailable):
            await load_all_summaries_from_db(client=mock_client)

        assert mock_client.get.call_count == 1

    asyncio.run(run_test())


def test_lobby_outage_is_not_retried_as_a_refused_query():
    async def run_test():
        mock_client = AsyncMock(spec=httpx.AsyncClient)
        mock_client.get.return_value = httpx.Response(status_code=503, text="down")
        env = {"SUPABASE_URL": "https://proj.supabase.co", "SUPABASE_KEY": "test_key"}
        with patch.dict(os.environ, env):
            with pytest.raises(SupabaseUnavailable):
                await load_all_summaries_from_db(client=mock_client)

        assert mock_client.get.call_count == 1

    asyncio.run(run_test())


def test_save_game_to_db_strips_creator_email_uuid_names_and_admin_log_emails():
    from domain.game_state import AdminActionLogEntry
    from storage.supabase import GAME_DB_IDS, save_game_to_db
    from storage.supabase_codec import serialize_participant_for_rpc

    uid = "11111111-1111-1111-1111-111111111111"
    db_uuid = "cccccccc-cccc-cccc-cccc-cccccccccccc"
    GAME_DB_IDS.pop("save_strip", None)

    state = build_scenario("standard_1901", "FRANCE", "save_strip")
    state.admin_log = [
        AdminActionLogEntry(
            id="log1",
            timestamp="2026-11-05T00:00:00Z",
            actor_id=uid,
            actor="secret@example.com",
            season="Spring",
            year=1901,
            phase="Movement",
            summary_lines=["[ADMIN OVERRIDE] Edit"],
            acknowledged_by=[uid, "secret@example.com", "FRANCE"],
        )
    ]
    france_part = GameParticipant(
        user_id=uid,
        display_name="Freetvs",
        power="FRANCE",
        joined_at="2026-11-05T00:00:00Z",
    )
    guest_part = GameParticipant(
        user_id="guest_1234",
        display_name="Envoy Guest",
        power="ENGLAND",
        joined_at="2026-11-05T00:00:00Z",
    )
    summary = MultiplayerGameSummary(
        game_id="save_strip",
        name="Strip Test",
        status="waiting",
        created_by="secret@example.com",
        creator_id=uid,
        created_at="2026-11-05T00:00:00Z",
        participants={"FRANCE": france_part},
    )

    async def run_test():
        mock_client = AsyncMock(spec=httpx.AsyncClient)
        mock_client.post.side_effect = [
            httpx.Response(status_code=201, json=[{"id": db_uuid}]),
            httpx.Response(status_code=200, json=[]),
        ]
        env = {"SUPABASE_URL": "https://proj.supabase.co", "SUPABASE_KEY": "test_key"}
        with patch.dict(os.environ, env):
            try:
                await save_game_to_db(
                    "save_strip", state, summary, history=[state], client=mock_client
                )
            finally:
                GAME_DB_IDS.pop("save_strip", None)

        payload = mock_client.post.call_args_list[0].kwargs["json"]
        assert "created_by" not in payload
        assert "summary" not in payload
        assert payload["host_user_id"] == uid
        assert payload["creator_guest_id"] is None
        log_entry = payload["game_state"]["admin_log"][0]
        assert "actor" not in log_entry
        assert log_entry["actor_id"] == uid
        assert log_entry["acknowledged_by"] == [uid, "FRANCE"]

        rpc_seat = mock_client.post.call_args_list[1].kwargs["json"]["p_seats"][0]
        assert rpc_seat["user_id"] == uid
        assert rpc_seat["guest_display_name"] is None
        guest_seat = serialize_participant_for_rpc(guest_part, is_finalized=False)
        assert guest_seat["guest_id"] == "guest_1234"
        assert guest_seat["guest_display_name"] == "Envoy Guest"

    asyncio.run(run_test())


def test_serialize_state_for_db_strips_raw_uuid_actor_and_turn_history_emails():
    from domain.game_state import AdminActionLogEntry
    from storage.supabase_codec import _serialize_state_for_db

    uid = "11111111-1111-1111-1111-111111111111"
    state = build_scenario("standard_1901", "FRANCE", "state_scrub")
    state.admin_log = [
        AdminActionLogEntry(
            id="log_uuid_actor",
            timestamp="2026-11-05T00:00:00Z",
            actor_id=None,
            actor=uid,
            season="Spring",
            year=1901,
            phase="Movement",
            summary_lines=["[ADMIN OVERRIDE] Edit"],
            acknowledged_by=["FRANCE"],
        )
    ]
    state.turn_history = [
        "FRANCE (alice.secret@example.com) has formally surrendered! Sovereign forces have entered Civil Disorder.",
        "Spring 1901 Movement resolved.",
    ]

    serialized = _serialize_state_for_db(state)
    assert "actor" not in serialized["admin_log"][0]
    assert serialized["turn_history"] == [
        "FRANCE (Envoy) has formally surrendered! Sovereign forces have entered Civil Disorder.",
        "Spring 1901 Movement resolved.",
    ]


def test_load_profile_name_from_db_ignores_emails_and_validates_uuid():
    from storage.supabase import load_profile_name_from_db

    uid = "11111111-1111-1111-1111-111111111111"

    async def run_test():
        env = {"SUPABASE_URL": "https://proj.supabase.co", "SUPABASE_KEY": "test_key"}
        mock_client = AsyncMock(spec=httpx.AsyncClient)
        mock_client.get.side_effect = [
            httpx.Response(status_code=200, json=[{"display_name": "Talleyrand"}]),
            httpx.Response(status_code=200, json=[{"display_name": "leak@example.com"}]),
        ]
        with patch.dict(os.environ, env):
            assert await load_profile_name_from_db("not-a-uuid", client=mock_client) is None
            assert await load_profile_name_from_db(uid, client=mock_client) == "Talleyrand"
            assert await load_profile_name_from_db(uid, client=mock_client) is None

    asyncio.run(run_test())


def test_build_summary_from_row_resolves_creator_id_from_host_or_guest():
    uid = "11111111-1111-1111-1111-111111111111"
    loaded = build_summary_from_row(
        {
            "room_code": "backfill",
            "name": "Backfill",
            "game_type": "PUBLIC",
            "status": "waiting",
            "host_user_id": uid,
            "game_participants": [],
        }
    )
    assert loaded is not None
    assert loaded.creator_id == uid
    assert loaded.created_by == ""

    guest_loaded = build_summary_from_row(
        {
            "room_code": "guest_draft",
            "name": "Guest Draft",
            "game_type": "DRAFT",
            "status": "active",
            "creator_guest_id": "guest_99",
            "game_participants": [],
        }
    )
    assert guest_loaded is not None
    assert guest_loaded.creator_id == "guest_99"
    assert guest_loaded.is_sandbox is True and guest_loaded.is_draft is True


def _unreadable_normalized_row(room_code="secret_room"):
    """A normalized row whose game_participants cannot be validated."""
    return {
        "room_code": room_code,
        "name": "Private",
        "game_type": "PRIVATE",
        "status": "active",
        "has_passcode": True,
        "game_participants": [{"power": "bad power!", "user_id": "alice"}],
    }


def test_unreadable_stored_summary_is_withheld_not_replaced_by_a_public_one():
    assert build_summary_from_row(_unreadable_normalized_row()) is None
    assert build_summary_from_row({"room_code": "missing_type", "name": "Legacy"}) is None


def test_unreadable_stored_summary_is_logged_as_a_warning(caplog):
    with caplog.at_level("WARNING", logger="diplomacy.database"):
        build_summary_from_row(_unreadable_normalized_row())

    assert any("secret_room" in r.message and r.levelname == "WARNING" for r in caplog.records)


def test_loading_a_game_with_an_unreadable_summary_is_unavailable_not_public():
    async def run_test():
        game = build_scenario("standard_1901", "FRANCE", "secret_room")
        row = {**_unreadable_normalized_row(), "game_state": game.model_dump(mode="json")}
        mock_client = AsyncMock(spec=httpx.AsyncClient)
        mock_client.get.return_value = httpx.Response(status_code=200, json=[row])
        env = {"SUPABASE_URL": "https://proj.supabase.co", "SUPABASE_KEY": "test_key"}
        with patch.dict(os.environ, env), pytest.raises(SupabaseUnavailable):
            await load_game_from_db("secret_room", client=mock_client)

    asyncio.run(run_test())


def test_lobby_read_marks_an_unreadable_summary_as_withheld():
    async def run_test():
        rows = [
            _unreadable_normalized_row(),
            {
                "room_code": "fine",
                "name": "Fine",
                "game_type": "PUBLIC",
                "status": "waiting",
                "game_participants": [],
            },
        ]
        mock_client = AsyncMock(spec=httpx.AsyncClient)
        mock_client.get.return_value = httpx.Response(status_code=200, json=rows)
        env = {"SUPABASE_URL": "https://proj.supabase.co", "SUPABASE_KEY": "test_key"}
        with patch.dict(os.environ, env):
            summaries = await load_all_summaries_from_db(client=mock_client)

        assert summaries["secret_room"] is None
        assert summaries["fine"] is not None

    asyncio.run(run_test())


def _lobby_row(**extra) -> dict:
    return {
        "room_code": "rules_row",
        "name": "Rules",
        "game_type": "PUBLIC",
        "status": "waiting",
        "has_passcode": False,
        "game_participants": [],
        **extra,
    }


def test_save_writes_the_rules_column():
    async def run_test():
        game = build_scenario("standard_1901", "ENGLAND", "rules_save")
        game.rules = GameRules(press=PressRule.NONE)
        mock_client = AsyncMock(spec=httpx.AsyncClient)
        mock_client.post.return_value = httpx.Response(status_code=201, json=[])
        env = {"SUPABASE_URL": "https://proj.supabase.co", "SUPABASE_KEY": "test_key"}
        with patch.dict(os.environ, env):
            await save_game_to_db("rules_save", game, client=mock_client)
        payload = mock_client.post.call_args.kwargs["json"]

        rules = {
            "press": "none",
            "start_unlock": "two_players",
            "inactive_powers": [],
            "assignment": "choose",
            "starting_forces": "standard",
            "end_year": None,
        }
        assert payload["rules"] == rules
        assert payload["game_state"]["rules"] == rules

    asyncio.run(run_test())


def test_lobby_reads_the_rules_column():
    assert "rules" in LOBBY_COLUMNS.split(",")
    loaded = build_summary_from_row(_lobby_row(rules={"press": "public"}))
    assert loaded is not None
    assert loaded.rules == GameRules(press=PressRule.PUBLIC)


@pytest.mark.parametrize("stored", [{}, None])
def test_a_row_without_rules_is_a_classic_game(stored):
    row = _lobby_row(rules=stored) if stored is not None else _lobby_row()
    loaded = build_summary_from_row(row)
    assert loaded is not None
    assert loaded.rules == GameRules()


def test_a_lobby_board_leaves_absent_countries_home_land_neutral():
    """The stored preview's home-land fallback skips the countries a match leaves out (#750)."""
    row = _lobby_row(
        rules={"inactive_powers": ["RUSSIA"]},
        board_preview={"ownership": {"PAR": "FRANCE", "LVN": "GERMANY"}, "units": []},
    )
    loaded = build_summary_from_row(row)
    assert loaded is not None and loaded.board is not None
    shown = loaded.board.ownership
    assert "RUSSIA" not in shown.values()
    assert shown["LVN"] == "GERMANY"
    assert shown["BUR"] == "FRANCE"


def test_a_row_with_unreadable_rules_is_withheld():
    """Like any unreadable summary: never shown as a game with other rules than it has."""
    assert build_summary_from_row(_lobby_row(rules={"press": "whispers"})) is None


def test_a_waiting_room_saves_its_status_and_game_bans():
    async def run_test():
        game = build_scenario("standard_1901", "ENGLAND", "pregame_save")
        summary = MultiplayerGameSummary(
            game_id="pregame_save",
            name="Waiting",
            status="pregame",
            created_at="2026-12-07T00:00:00Z",
        )
        mock_client = AsyncMock(spec=httpx.AsyncClient)
        mock_client.post.return_value = httpx.Response(status_code=201, json=[])
        env = {"SUPABASE_URL": "https://proj.supabase.co", "SUPABASE_KEY": "test_key"}
        with patch.dict(os.environ, env):
            await save_game_to_db(
                "pregame_save", game, summary=summary, client=mock_client, sync_participants=False
            )
        payload = mock_client.post.call_args.kwargs["json"]

        assert payload["status"] == "pregame"
        assert "lobby_removals" not in payload

    asyncio.run(run_test())


def test_the_lobby_reads_a_waiting_room_and_game_bans_back():
    assert "game_bans(" in LOBBY_COLUMNS
    loaded = build_summary_from_row(
        _lobby_row(
            status="pregame",
            game_bans=[
                {
                    "user_id": "00000000-0000-0000-0000-0000000ca201",
                    "reason": "host_ban",
                    "banned_by": "00000000-0000-0000-0000-0000000a11ce",
                    "banned_at": "2026-12-17T00:00:00+00:00",
                    "lifted_at": None,
                }
            ],
        )
    )
    assert loaded is not None
    assert loaded.status == "pregame"
    assert len(loaded.bans) == 1
    assert loaded.bans[0].user_id == "00000000-0000-0000-0000-0000000ca201"
    assert loaded.bans[0].reason == "host_ban"


def test_a_row_from_before_game_bans_has_no_bans():
    loaded = build_summary_from_row(_lobby_row())
    assert loaded is not None
    assert loaded.bans == []


def test_lobby_reads_and_saves_required_powers():
    assert "required_powers" in LOBBY_COLUMNS.split(",")
    loaded = build_summary_from_row(_lobby_row(status="active", required_powers=["GERMANY"]))
    assert loaded is not None
    assert loaded.required_powers == ["GERMANY"]

    empty = build_summary_from_row(_lobby_row(status="active", required_powers=[]))
    assert empty is not None
    assert empty.required_powers == []

    async def run_test():
        game = build_scenario("standard_1901", "ENGLAND", "req_save")
        summary = MultiplayerGameSummary(
            game_id="req_save",
            name="Required",
            status="active",
            created_at="2026-12-15T00:00:00Z",
            required_powers=["ENGLAND", "FRANCE"],
        )
        mock_client = AsyncMock(spec=httpx.AsyncClient)
        mock_client.post.return_value = httpx.Response(status_code=201, json=[])
        env = {"SUPABASE_URL": "https://proj.supabase.co", "SUPABASE_KEY": "test_key"}
        with patch.dict(os.environ, env):
            await save_game_to_db(
                "req_save", game, summary=summary, client=mock_client, sync_participants=False
            )
        payload = mock_client.post.call_args.kwargs["json"]
        assert payload["required_powers"] == ["ENGLAND", "FRANCE"]

    asyncio.run(run_test())


def test_legacy_row_without_required_powers_falls_back_sensibly():
    parts = [
        {
            "power": "FRANCE",
            "user_id": None,
            "guest_id": "host",
            "joined_at": "2026-11-05T00:00:00Z",
            "surrendered": False,
        },
        {
            "power": "GERMANY",
            "user_id": None,
            "guest_id": "bob",
            "joined_at": "2026-11-05T00:00:00Z",
            "surrendered": True,
        },
    ]
    active = build_summary_from_row(_lobby_row(status="active", game_participants=parts))
    assert active is not None
    assert active.required_powers == ["FRANCE"]

    for status_name in ("pregame", "completed"):
        inactive = build_summary_from_row(_lobby_row(status=status_name, game_participants=parts))
        assert inactive is not None
        assert inactive.required_powers == []
