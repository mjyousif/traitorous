"""Tests for non-chat lifecycle, moderation, clock, and admin events in the public press feed."""

from domain.press import PressEventKind, PressMessage
from security.press import feed_for, spectator_feed, view_of
from storage.press import _message_from_db_row, add_press, clear_press_tracking, next_press_seq
from storage.store import GAME_SUMMARIES, GAMES
from tests.integration.api.helpers import _auth_headers, client


def _create_match(host_id: str = "host_user", press_rule: str = "full") -> str:
    res = client.post(
        "/api/games",
        json={
            "name": "Event Test Match",
            "creator_id": host_id,
            "created_by": "Host",
            "rules": {"press": press_rule},
        },
        headers=_auth_headers(host_id, f"{host_id}@test.com"),
    )
    assert res.status_code == 200, res.text
    gid = res.json()["game_id"]
    GAME_SUMMARIES[gid].status = "pregame"
    return gid


def _join(game_id: str, power: str, user_id: str, name: str) -> None:
    res = client.post(
        f"/api/games/{game_id}/join",
        json={"power": power, "user_id": user_id, "display_name": name},
        headers=_auth_headers(user_id, f"{user_id}@test.com"),
    )
    assert res.status_code == 200, res.text


def test_seatless_event_message_roundtrips_through_db_row():
    msg = PressMessage(
        id="00000000-0000-0000-0000-000000000123",
        seq=7,
        numbers={"FRANCE": 1, "GERMANY": 1},
        public_number=1,
        sender=None,
        anonymous=False,
        recipients=[],
        body="Adjusted game clock to Spring 1901 Movement Phase.",
        sent_at="2026-12-28T17:00:00+00:00",
        season="Spring",
        year=1901,
        phase="Movement",
        event_kind=PressEventKind.ADMIN_ACTION,
        event_data={"action": "set_turn"},
    )
    view = view_of(msg, "FRANCE")
    assert view.sender is None
    assert view.event_kind == PressEventKind.ADMIN_ACTION
    assert view.event_data == {"action": "set_turn"}

    spec_views = spectator_feed([msg])
    assert len(spec_views) == 1
    assert spec_views[0].sender is None
    assert spec_views[0].event_kind == PressEventKind.ADMIN_ACTION

    loaded = _message_from_db_row(
        {
            "id": msg.id,
            "seq": msg.seq,
            "sender_power": None,
            "is_anonymous": False,
            "year": msg.year,
            "season": msg.season,
            "phase": msg.phase,
            "body": msg.body,
            "sent_at": msg.sent_at,
            "meta": {
                "numbers": msg.numbers,
                "public_number": msg.public_number,
                "event_kind": "admin_action",
                "event_data": {"action": "set_turn"},
            },
            "press_threads": {"thread_type": "public", "press_thread_members": []},
        }
    )
    assert loaded.sender is None
    assert loaded.event_kind == PressEventKind.ADMIN_ACTION
    assert loaded.event_data == {"action": "set_turn"}


def test_join_start_surrender_and_admin_events_in_press_feed():
    gid = _create_match(host_id="host_evt", press_rule="none")
    try:
        _join(gid, "FRANCE", "host_evt", "Host")
        _join(gid, "GERMANY", "player_ger", "PlayerG")

        # Waiting-room chat message should be cleared on Start in a no-press match,
        # while seat_joined system events survive.
        chat_res = client.post(
            "/api/press",
            params={"game_id": gid},
            json={"power": "FRANCE", "body": "Hello waiting room!"},
            headers=_auth_headers("host_evt", "host_evt@test.com"),
        )
        assert chat_res.status_code == 200, chat_res.text

        # Start match (press rule is 'none' — waiting room chat clears, events stay)
        start_res = client.post(
            f"/api/games/{gid}/start",
            json={"user_id": "host_evt"},
            headers=_auth_headers("host_evt", "host_evt@test.com"),
        )
        assert start_res.status_code == 200, start_res.text

        # Surrender Germany
        surrender_res = client.post(
            f"/api/games/{gid}/surrender",
            json={"power": "GERMANY", "user_id": "player_ger"},
            headers=_auth_headers("player_ger", "player_ger@test.com"),
        )
        assert surrender_res.status_code == 200, surrender_res.text

        # Host set-turn admin action
        admin_res = client.post(
            "/api/admin/set-turn",
            params={"game_id": gid},
            json={"season": "Fall", "year": 1901, "phase": "Movement"},
            headers=_auth_headers("host_evt", "host_evt@test.com"),
        )
        assert admin_res.status_code == 200, admin_res.text

        feed_res = client.get(
            "/api/press",
            params={"game_id": gid},
            headers=_auth_headers("host_evt", "host_evt@test.com"),
        )
        assert feed_res.status_code == 200, feed_res.text
        messages = feed_res.json()["messages"]
        assert all(m["body"] != "Hello waiting room!" for m in messages)
        kinds = [m["event_kind"] for m in messages if m.get("event_kind")]
        assert "seat_joined" in kinds
        assert "match_started" in kinds
        assert "player_surrendered" in kinds
        assert "admin_action" in kinds
        assert [m["seq"] for m in messages] == list(range(1, len(messages) + 1))
    finally:
        clear_press_tracking(gid)
        GAMES.pop(gid, None)
        GAME_SUMMARIES.pop(gid, None)


def test_waiting_room_events_hidden_from_spectators():
    gid = _create_match(host_id="host_wr", press_rule="full")
    try:
        _join(gid, "FRANCE", "host_wr", "Host")
        # Spectator gets 403 before Start
        spec_res = client.get(
            "/api/press",
            params={"game_id": gid},
            headers=_auth_headers("spectator_wr", "spec@test.com"),
        )
        assert spec_res.status_code == 403
        # Add an explicit event and verify seated feed sees it
        game = GAMES[gid]
        msg = PressMessage(
            id="00000000-0000-0000-0000-000000000456",
            seq=next_press_seq(gid),
            sender="GERMANY",
            recipients=[],
            body="",
            sent_at="2026-12-28T17:00:00+00:00",
            season=game.season,
            year=game.year,
            phase=game.phase,
            event_kind=PressEventKind.SEAT_JOINED,
            event_data={"power": "GERMANY"},
            waiting_room=True,
        )
        add_press(gid, msg, all_powers=("FRANCE", "GERMANY"))
        fr_views = feed_for([msg], "FRANCE")
        assert len(fr_views) == 1
        assert fr_views[0].event_kind == PressEventKind.SEAT_JOINED
    finally:
        clear_press_tracking(gid)
        GAMES.pop(gid, None)
        GAME_SUMMARIES.pop(gid, None)


def test_decline_suggested_orders_secrecy_and_self_guard():
    gid = _create_match(host_id="host_decl", press_rule="full")
    try:
        _join(gid, "FRANCE", "host_decl", "Host")
        _join(gid, "GERMANY", "ger_decl", "GermanPlayer")
        _join(gid, "ENGLAND", "eng_decl", "EnglishPlayer")
        start_res = client.post(
            f"/api/games/{gid}/start",
            json={"user_id": "host_decl"},
            headers=_auth_headers("host_decl", "host_decl@test.com"),
        )
        assert start_res.status_code == 200, start_res.text

        # France sends suggested orders privately to Germany
        sug_res = client.post(
            "/api/press",
            params={"game_id": gid},
            json={
                "power": "FRANCE",
                "recipients": ["GERMANY"],
                "body": "",
                "orders": [
                    {
                        "unit_id": "GER_A_MUN",
                        "power": "GERMANY",
                        "unit_type": "A",
                        "origin": "MUN",
                        "order_type": "MOVE",
                        "target": "BUR",
                    }
                ],
            },
            headers=_auth_headers("host_decl", "host_decl@test.com"),
        )
        assert sug_res.status_code == 200, sug_res.text
        msg_id = sug_res.json()["id"]

        # Sender cannot decline their own suggestion
        self_decl = client.post(
            f"/api/press/{msg_id}/decline",
            params={"game_id": gid, "power": "FRANCE"},
            headers=_auth_headers("host_decl", "host_decl@test.com"),
        )
        assert self_decl.status_code == 422

        # Outside rival (England) cannot read or decline the private suggestion
        rival_decl = client.post(
            f"/api/press/{msg_id}/decline",
            params={"game_id": gid, "power": "ENGLAND"},
            headers=_auth_headers("eng_decl", "eng_decl@test.com"),
        )
        assert rival_decl.status_code == 404

        # Recipient (Germany) declines -> card added to the same thread
        decl_res = client.post(
            f"/api/press/{msg_id}/decline",
            params={"game_id": gid, "power": "GERMANY"},
            headers=_auth_headers("ger_decl", "ger_decl@test.com"),
        )
        assert decl_res.status_code == 200, decl_res.text
        decl_json = decl_res.json()
        assert decl_json["suggestion_action"] == "decline"
        assert decl_json["reply_to_id"] == msg_id
        assert decl_json["sender"] == "GERMANY"
        assert decl_json["recipients"] == ["FRANCE"]

        # England still never sees the suggestion or its decline
        eng_feed = client.get(
            "/api/press",
            params={"game_id": gid},
            headers=_auth_headers("eng_decl", "eng_decl@test.com"),
        )
        assert eng_feed.status_code == 200
        assert all(m["id"] not in {msg_id, decl_json["id"]} for m in eng_feed.json()["messages"])
    finally:
        clear_press_tracking(gid)
        GAMES.pop(gid, None)
        GAME_SUMMARIES.pop(gid, None)


def test_decline_anonymous_suggested_orders_rejected():
    gid = _create_match(host_id="host_anon_decl", press_rule="full")
    try:
        _join(gid, "FRANCE", "host_anon_decl", "Host")
        _join(gid, "GERMANY", "ger_anon_decl", "GermanPlayer")
        start_res = client.post(
            f"/api/games/{gid}/start",
            json={"user_id": "host_anon_decl"},
            headers=_auth_headers("host_anon_decl", "host_anon_decl@test.com"),
        )
        assert start_res.status_code == 200, start_res.text

        # Anonymous 1-to-1 backchannel suggestion (must not be declinable or leak sender)
        dm_res = client.post(
            "/api/press",
            params={"game_id": gid},
            json={
                "power": "FRANCE",
                "recipients": ["GERMANY"],
                "anonymous": True,
                "body": "",
                "orders": [
                    {
                        "unit_id": "GER_A_MUN",
                        "power": "GERMANY",
                        "unit_type": "A",
                        "origin": "MUN",
                        "order_type": "MOVE",
                        "target": "BUR",
                    }
                ],
            },
            headers=_auth_headers("host_anon_decl", "host_anon_decl@test.com"),
        )
        assert dm_res.status_code == 200, dm_res.text
        dm_id = dm_res.json()["id"]

        dm_decl = client.post(
            f"/api/press/{dm_id}/decline",
            params={"game_id": gid, "power": "GERMANY"},
            headers=_auth_headers("ger_anon_decl", "ger_anon_decl@test.com"),
        )
        assert dm_decl.status_code == 422
        assert "FRANCE" not in dm_decl.text

        # Anonymous public suggestion (also must not be declinable)
        pub_res = client.post(
            "/api/press",
            params={"game_id": gid},
            json={
                "power": "FRANCE",
                "recipients": [],
                "anonymous": True,
                "body": "",
                "orders": [
                    {
                        "unit_id": "GER_A_MUN",
                        "power": "GERMANY",
                        "unit_type": "A",
                        "origin": "MUN",
                        "order_type": "MOVE",
                        "target": "BUR",
                    }
                ],
            },
            headers=_auth_headers("host_anon_decl", "host_anon_decl@test.com"),
        )
        assert pub_res.status_code == 200, pub_res.text
        pub_id = pub_res.json()["id"]

        pub_decl = client.post(
            f"/api/press/{pub_id}/decline",
            params={"game_id": gid, "power": "GERMANY"},
            headers=_auth_headers("ger_anon_decl", "ger_anon_decl@test.com"),
        )
        assert pub_decl.status_code == 422

        # No decline card was recorded in Germany's feed
        ger_feed = client.get(
            "/api/press",
            params={"game_id": gid},
            headers=_auth_headers("ger_anon_decl", "ger_anon_decl@test.com"),
        )
        assert ger_feed.status_code == 200
        assert all(m.get("suggestion_action") != "decline" for m in ger_feed.json()["messages"])
    finally:
        clear_press_tracking(gid)
        GAMES.pop(gid, None)
        GAME_SUMMARIES.pop(gid, None)


def test_decline_suggested_orders_enforces_send_guards_and_deduplicates():
    gid = _create_match(host_id="host_guard_decl", press_rule="full")
    try:
        _join(gid, "FRANCE", "host_guard_decl", "Host")
        _join(gid, "GERMANY", "ger_guard_decl", "GermanPlayer")
        start_res = client.post(
            f"/api/games/{gid}/start",
            json={"user_id": "host_guard_decl"},
            headers=_auth_headers("host_guard_decl", "host_guard_decl@test.com"),
        )
        assert start_res.status_code == 200, start_res.text

        # Send a signed private suggestion from France to Germany
        sug_res = client.post(
            "/api/press",
            params={"game_id": gid},
            json={
                "power": "FRANCE",
                "recipients": ["GERMANY"],
                "body": "",
                "orders": [
                    {
                        "unit_id": "GER_A_MUN",
                        "power": "GERMANY",
                        "unit_type": "A",
                        "origin": "MUN",
                        "order_type": "MOVE",
                        "target": "BUR",
                    }
                ],
            },
            headers=_auth_headers("host_guard_decl", "host_guard_decl@test.com"),
        )
        assert sug_res.status_code == 200, sug_res.text
        msg_id = sug_res.json()["id"]

        # Press rule set to "public" refuses declining a private thread
        GAMES[gid].rules.press = "public"
        pub_only = client.post(
            f"/api/press/{msg_id}/decline",
            params={"game_id": gid, "power": "GERMANY"},
            headers=_auth_headers("ger_guard_decl", "ger_guard_decl@test.com"),
        )
        assert pub_only.status_code == 403
        GAMES[gid].rules.press = "full"

        # Surrendered seat cannot decline
        GAMES[gid].surrendered_powers.append("GERMANY")
        surr_decl = client.post(
            f"/api/press/{msg_id}/decline",
            params={"game_id": gid, "power": "GERMANY"},
            headers=_auth_headers("ger_guard_decl", "ger_guard_decl@test.com"),
        )
        assert surr_decl.status_code == 403
        GAMES[gid].surrendered_powers.remove("GERMANY")

        # First decline succeeds; duplicate decline for same target and seat returns 409
        first = client.post(
            f"/api/press/{msg_id}/decline",
            params={"game_id": gid, "power": "GERMANY"},
            headers=_auth_headers("ger_guard_decl", "ger_guard_decl@test.com"),
        )
        assert first.status_code == 200, first.text

        dup = client.post(
            f"/api/press/{msg_id}/decline",
            params={"game_id": gid, "power": "GERMANY"},
            headers=_auth_headers("ger_guard_decl", "ger_guard_decl@test.com"),
        )
        assert dup.status_code == 409

        # Rate limiter is enforced on the decline endpoint
        from api import press as press_api

        orig_limiter = press_api._PRESS_RATE_LIMITER
        try:
            press_api._PRESS_RATE_LIMITER = type(orig_limiter)(limit=0, window=60.0)
            limited = client.post(
                f"/api/press/{msg_id}/decline",
                params={"game_id": gid, "power": "GERMANY"},
                headers=_auth_headers("ger_guard_decl", "ger_guard_decl@test.com"),
            )
            assert limited.status_code == 429
        finally:
            press_api._PRESS_RATE_LIMITER = orig_limiter
    finally:
        clear_press_tracking(gid)
        GAMES.pop(gid, None)
        GAME_SUMMARIES.pop(gid, None)


def test_ban_unban_and_force_adjudicate_events():
    gid = _create_match(host_id="host_mod", press_rule="full")
    try:
        _join(gid, "FRANCE", "host_mod", "Host")
        _join(gid, "GERMANY", "ger_mod", "BadActor")
        start_res = client.post(
            f"/api/games/{gid}/start",
            json={"user_id": "host_mod"},
            headers=_auth_headers("host_mod", "host_mod@test.com"),
        )
        assert start_res.status_code == 200, start_res.text

        ban_res = client.post(
            f"/api/games/{gid}/ban",
            json={"power": "GERMANY"},
            headers=_auth_headers("host_mod", "host_mod@test.com"),
        )
        assert ban_res.status_code == 200, ban_res.text

        unban_res = client.post(
            f"/api/games/{gid}/unban",
            json={"target_user_id": "ger_mod"},
            headers=_auth_headers("host_mod", "host_mod@test.com"),
        )
        assert unban_res.status_code == 200, unban_res.text

        adj_res = client.post(
            "/api/adjudicate",
            params={"game_id": gid},
            headers=_auth_headers("host_mod", "host_mod@test.com"),
        )
        assert adj_res.status_code == 200, adj_res.text

        feed_res = client.get(
            "/api/press",
            params={"game_id": gid},
            headers=_auth_headers("host_mod", "host_mod@test.com"),
        )
        assert feed_res.status_code == 200, feed_res.text
        events = [m for m in feed_res.json()["messages"] if m.get("event_kind")]
        kinds = [e["event_kind"] for e in events]
        assert "player_banned" in kinds
        assert "player_unbanned" in kinds
        assert "admin_action" in kinds

        unban_evt = next(e for e in events if e["event_kind"] == "player_unbanned")
        assert unban_evt["event_data"].get("username")
        assert "actor_id" not in unban_evt["event_data"]
        assert "guest_name" not in unban_evt["event_data"]
    finally:
        clear_press_tracking(gid)
        GAMES.pop(gid, None)
        GAME_SUMMARIES.pop(gid, None)
