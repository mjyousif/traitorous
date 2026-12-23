"""Normalized press persistence: reading threads/messages, incremental saves, and cap."""

import asyncio
import os
from unittest.mock import AsyncMock, patch

import httpx
import pytest
from domain.board import PowerId
from domain.press import PressMessage
from storage import press as press_storage
from storage.press import (
    add_press,
    clear_press_tracking,
    load_press_from_db,
    next_press_seq,
    save_press_to_db,
    thread_identity,
)
from storage.store import GAME_PRESS
from storage.supabase import GAME_DB_IDS, SupabaseUnavailable

ENV = {"SUPABASE_URL": "https://proj.supabase.co", "SUPABASE_KEY": "test_key"}
DB_UUID = "dddddddd-dddd-dddd-dddd-dddddddddddd"


def message(
    seq: int,
    *,
    sender: PowerId = "FRANCE",
    recipients: list[PowerId] | None = None,
    anonymous: bool = False,
) -> PressMessage:
    return PressMessage(
        id=f"m{seq}",
        seq=seq,
        sender=sender,
        recipients=recipients or [],
        anonymous=anonymous,
        body=f"message {seq}",
        sent_at="2026-11-13T00:00:00+00:00",
        season="Spring",
        year=1901,
        phase="Movement",
    )


def _db_row(msg: PressMessage) -> dict:
    t_type = "public" if not msg.recipients else ("direct" if len(msg.recipients) == 1 else "group")
    members = (
        [] if t_type == "public" else [{"power": p} for p in sorted({msg.sender, *msg.recipients})]
    )
    return {
        "id": f"00000000-0000-0000-0000-00000000000{msg.seq}",
        "seq": msg.seq,
        "sender_power": msg.sender,
        "is_anonymous": msg.anonymous,
        "year": msg.year,
        "season": msg.season,
        "phase": msg.phase,
        "body": msg.body,
        "sent_at": msg.sent_at,
        "meta": {},
        "press_threads": {"thread_type": t_type, "press_thread_members": members},
    }


def client_answering(method: str, *responses: httpx.Response) -> AsyncMock:
    client = AsyncMock(spec=httpx.AsyncClient)
    if len(responses) == 1:
        getattr(client, method).return_value = responses[0]
    else:
        getattr(client, method).side_effect = list(responses)
    return client


def run(coro):
    with patch.dict(os.environ, ENV):
        return asyncio.run(coro)


def test_load_reads_normalized_press_and_skips_broken_messages():
    GAME_DB_IDS["room_1"] = DB_UUID
    clear_press_tracking("room_1")
    GAME_DB_IDS["room_1"] = DB_UUID
    try:
        rows = [
            _db_row(message(1)),
            _db_row(message(2, recipients=["ENGLAND"], anonymous=True)),
            {"body": "no sender"},
        ]
        client = client_answering("get", httpx.Response(200, json=rows))
        loaded = run(load_press_from_db("room_1", client=client))
        assert [m.seq for m in loaded] == [1, 2]
        assert loaded[1].recipients == ["ENGLAND"]
        assert loaded[1].anonymous is True
        url = client.get.call_args.args[0]
        assert "/rest/v1/press_messages" in url
        assert f"game_id=eq.{DB_UUID}" in url
        assert "press_threads(thread_type,press_thread_members(power))" in url
    finally:
        GAME_DB_IDS.pop("room_1", None)
        clear_press_tracking("room_1")


def test_load_answers_empty_for_missing_game_or_no_messages():
    GAME_DB_IDS.pop("x", None)
    clear_press_tracking("x")
    try:
        missing_game = client_answering("get", httpx.Response(200, json=[]))
        assert run(load_press_from_db("x", client=missing_game)) == []

        GAME_DB_IDS["x"] = DB_UUID
        empty_msgs = client_answering("get", httpx.Response(200, json=[]))
        assert run(load_press_from_db("x", client=empty_msgs)) == []
    finally:
        GAME_DB_IDS.pop("x", None)
        clear_press_tracking("x")


def test_a_failed_read_raises_rather_than_answering_empty():
    GAME_DB_IDS["x"] = DB_UUID
    try:
        with pytest.raises(SupabaseUnavailable):
            run(
                load_press_from_db(
                    "x", client=client_answering("get", httpx.Response(503, text="down"))
                )
            )
        unreachable = AsyncMock(spec=httpx.AsyncClient)
        unreachable.get.side_effect = httpx.ConnectError("no route")
        with pytest.raises(SupabaseUnavailable):
            run(load_press_from_db("x", client=unreachable))
    finally:
        GAME_DB_IDS.pop("x", None)


def test_save_incrementally_persists_threads_members_and_new_messages():
    GAME_DB_IDS["room_1"] = DB_UUID
    clear_press_tracking("room_1")
    try:
        m1 = message(1, recipients=["ENGLAND", "GERMANY"], anonymous=True)
        m2 = message(2, recipients=["ENGLAND", "GERMANY"])
        thread_uuid = "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee"
        client = client_answering(
            "post",
            httpx.Response(201, json=[{"id": thread_uuid, "thread_key": "ENGLAND_FRANCE_GERMANY"}]),
            httpx.Response(201),
            httpx.Response(201),
            httpx.Response(201),
        )
        assert run(save_press_to_db("room_1", [m1], client=client)) is True
        assert client.post.call_count == 3
        assert "/rest/v1/press_threads" in client.post.call_args_list[0].args[0]
        assert "/rest/v1/press_thread_members" in client.post.call_args_list[1].args[0]
        assert "/rest/v1/press_messages" in client.post.call_args_list[2].args[0]
        msg_row = client.post.call_args_list[2].kwargs["json"][0]
        assert msg_row["seq"] == 1
        assert msg_row["is_anonymous"] is True

        # Re-saving the same list is a no-op; appending m2 reuses the cached thread_id.
        assert run(save_press_to_db("room_1", [m1], client=client)) is True
        assert client.post.call_count == 3
        assert run(save_press_to_db("room_1", [m1, m2], client=client)) is True
        assert client.post.call_count == 4
        assert "/rest/v1/press_messages" in client.post.call_args_list[3].args[0]
        assert client.post.call_args_list[3].kwargs["json"][0]["seq"] == 2
    finally:
        GAME_DB_IDS.pop("room_1", None)
        clear_press_tracking("room_1")


def test_save_reports_failure_when_game_missing_or_supabase_refuses():
    GAME_DB_IDS.pop("room_1", None)
    clear_press_tracking("room_1")
    try:
        no_game = AsyncMock(spec=httpx.AsyncClient)
        no_game.get.return_value = httpx.Response(200, json=[])
        assert run(save_press_to_db("room_1", [message(1)], client=no_game)) is False

        GAME_DB_IDS["room_1"] = DB_UUID
        refused = client_answering("post", httpx.Response(500, text="boom"))
        assert run(save_press_to_db("room_1", [message(1)], client=refused)) is False
    finally:
        GAME_DB_IDS.pop("room_1", None)
        clear_press_tracking("room_1")


def test_the_oldest_messages_are_dropped_past_the_cap(monkeypatch):
    monkeypatch.setattr(press_storage, "MAX_PRESS_MESSAGES", 3)
    GAME_PRESS.pop("cap_test", None)
    try:
        for seq in range(1, 6):
            add_press("cap_test", message(seq))
        assert [m.seq for m in GAME_PRESS["cap_test"]] == [3, 4, 5]
        # Numbering never restarts, so a client's "after" keeps working.
        assert next_press_seq("cap_test") == 6
    finally:
        GAME_PRESS.pop("cap_test", None)


def test_a_waiting_room_message_keeps_its_marks_through_a_save_and_a_load():
    GAME_DB_IDS["room_1"] = DB_UUID
    clear_press_tracking("room_1")
    try:
        sent = message(1).model_copy(
            update={"waiting_room": True, "seat_since": "2026-12-07T10:00:00+00:00"}
        )
        client = client_answering(
            "post",
            httpx.Response(
                201, json=[{"id": "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee", "thread_key": "public"}]
            ),
            httpx.Response(201),
        )
        assert run(save_press_to_db("room_1", [sent], client=client)) is True
        meta = client.post.call_args_list[-1].kwargs["json"][0]["meta"]
        assert meta["waiting_room"] is True
        assert meta["seat_since"] == "2026-12-07T10:00:00+00:00"

        row = _db_row(sent) | {"meta": meta}
        loaded = run(
            load_press_from_db(
                "room_1", client=client_answering("get", httpx.Response(200, json=[row]))
            )
        )
        assert (loaded[0].waiting_room, loaded[0].seat_since) == (
            True,
            "2026-12-07T10:00:00+00:00",
        )
        # A message from the game itself carries neither mark.
        assert "waiting_room" not in _db_row(message(2))["meta"]
    finally:
        GAME_DB_IDS.pop("room_1", None)
        clear_press_tracking("room_1")


def test_deleting_press_clears_the_saved_tables_then_memory(monkeypatch):
    deletes = AsyncMock(return_value=True)
    monkeypatch.setattr(press_storage, "_is_saved_game", lambda _gid: True)
    monkeypatch.setattr(
        press_storage.supabase, "resolve_game_db_id", AsyncMock(return_value=DB_UUID)
    )
    monkeypatch.setattr(press_storage.supabase, "_execute_write_op", deletes)
    GAME_PRESS["room_1"] = [message(1)]
    try:
        assert run(press_storage.delete_press("room_1")) is True
        urls = [c.args[2] for c in deletes.call_args_list]
        assert [u.split("/rest/v1/")[1].split("?")[0] for u in urls] == [
            "press_messages",
            "press_threads",
            "press_read_cursors",
        ]
        assert all(f"game_id=eq.{DB_UUID}" in u for u in urls)
        assert "room_1" not in GAME_PRESS

        # A delete Supabase refuses leaves the messages, so the caller can refuse too.
        deletes.return_value = False
        GAME_PRESS["room_1"] = [message(1)]
        assert run(press_storage.delete_press("room_1")) is False
        assert [m.seq for m in GAME_PRESS["room_1"]] == [1]
    finally:
        clear_press_tracking("room_1")


def test_load_press_paginates_past_1000_row_cap_and_advances_seq():
    GAME_DB_IDS["room_1"] = DB_UUID
    clear_press_tracking("room_1")
    GAME_DB_IDS["room_1"] = DB_UUID
    try:
        total = 1005
        all_rows = [_db_row(message(seq)) for seq in range(1, total + 1)]
        called_urls: list[str] = []

        async def fake_get(url: str, **_kwargs):
            called_urls.append(url)
            if "offset=0" in url:
                return httpx.Response(200, json=all_rows[:1000])
            if "offset=1000" in url:
                return httpx.Response(200, json=all_rows[1000:])
            return httpx.Response(200, json=all_rows[:1000])

        client = AsyncMock(spec=httpx.AsyncClient)
        client.get.side_effect = fake_get

        loaded = run(load_press_from_db("room_1", client=client))
        assert len(loaded) == total
        assert loaded[0].seq == 1
        assert loaded[-1].seq == total
        assert press_storage._PERSISTED_PRESS_SEQ["room_1"] == total
        assert len(called_urls) == 2
        assert "order=seq.asc" in called_urls[0]
        assert "limit=1000" in called_urls[0]
        assert "offset=0" in called_urls[0]
        assert "offset=1000" in called_urls[1]

        # Saving after load only posts seq 1006, never colliding with 1001..1005.
        GAME_PRESS["room_1"] = loaded
        next_msg = message(press_storage.next_press_seq("room_1"))
        assert next_msg.seq == total + 1
        GAME_PRESS["room_1"].append(next_msg)
        post_client = client_answering(
            "post",
            httpx.Response(201, json=[{"id": "thread-1", "thread_key": "public"}]),
            httpx.Response(201),
        )
        assert run(save_press_to_db("room_1", GAME_PRESS["room_1"], client=post_client)) is True
        saved_rows = post_client.post.call_args_list[-1].kwargs["json"]
        assert [r["seq"] for r in saved_rows] == [total + 1]
    finally:
        GAME_DB_IDS.pop("room_1", None)
        clear_press_tracking("room_1")


def test_thread_key_separator_depends_on_the_power_ids():
    assert thread_identity("AA", ["BB_CC"])[0] == "AA|BB_CC"
    assert thread_identity("AA_BB", ["CC"])[0] == "AA_BB|CC"
    assert thread_identity("GERMANY", ["FRANCE"])[0] == "FRANCE_GERMANY"
