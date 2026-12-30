"""Press between three players: who can read a message, who can send as whom, and whether an
anonymous author stays hidden. Carol (England) is the outsider trying to read France and
Germany's private press."""

import pytest
from api.press import RATE_LIMIT_MESSAGES, _recent_posts
from storage.store import GAME_PRESS, GAMES
from tests.integration.security.helpers import (
    ALICE_ID,
    BOB_ID,
    alice_headers,
    auth_headers,
    bob_headers,
    client,
    make_jwt,
)
from tests.ws_testing import receive_json

pytestmark = pytest.mark.usefixtures("forget_games_made_by_test")

CAROL_ID = "00000000-0000-0000-0000-0000000ca401"
MALLORY_ID = "00000000-0000-0000-0000-00000000dead"


def carol_headers() -> dict:
    return auth_headers(CAROL_ID, "carol@test.com")


def mallory_headers() -> dict:
    return auth_headers(MALLORY_ID, "mallory@test.com")


@pytest.fixture(autouse=True)
def no_rate_limit_carryover():
    _recent_posts.clear()


def three_player_match() -> str:
    """A match where Alice hosts as France, Bob is Germany and Carol is England."""
    gid = client.post(
        "/api/games",
        json={
            "name": "Press",
            "creator_power": "FRANCE",
            "user_id": ALICE_ID,
            "email": "alice@test.com",
        },
        headers=alice_headers(),
    ).json()["game_id"]
    for power, user_id, email, headers in (
        ("GERMANY", BOB_ID, "bob@test.com", bob_headers()),
        ("ENGLAND", CAROL_ID, "carol@test.com", carol_headers()),
    ):
        joined = client.post(
            f"/api/games/{gid}/join",
            json={"power": power, "user_id": user_id, "email": email},
            headers=headers,
        )
        assert joined.status_code == 200, joined.text
    from storage.press import clear_press_tracking

    clear_press_tracking(gid)
    return gid


@pytest.fixture
def match() -> str:
    """Alice hosts as France, Bob is Germany and Carol is England."""
    return three_player_match()


def send(gid, headers, power, body="hello", recipients=(), anonymous=False):
    return client.post(
        f"/api/press?game_id={gid}",
        json={
            "power": power,
            "body": body,
            "recipients": list(recipients),
            "anonymous": anonymous,
        },
        headers=headers,
    )


def feed(gid, headers, power, after=0):
    res = client.get(f"/api/press?game_id={gid}&power={power}&after={after}", headers=headers)
    assert res.status_code == 200, res.text
    return res.json()


def bodies(gid, headers, power):
    return [m["body"] for m in feed(gid, headers, power)["messages"]]


def test_public_press_reaches_every_seated_player(match):
    sent = send(match, alice_headers(), "FRANCE", "Peace in our time")
    assert sent.status_code == 200, sent.text
    assert sent.json()["sender"] == "FRANCE"
    for headers, power in ((bob_headers(), "GERMANY"), (carol_headers(), "ENGLAND")):
        assert bodies(match, headers, power) == ["Peace in our time"]


def test_a_private_message_is_not_served_to_a_third_player(match):
    assert send(match, alice_headers(), "FRANCE", "Split Belgium?", ["GERMANY"]).status_code == 200
    assert bodies(match, bob_headers(), "GERMANY") == ["Split Belgium?"]
    assert bodies(match, carol_headers(), "ENGLAND") == []
    assert "Split Belgium?" not in str(feed(match, carol_headers(), "ENGLAND"))


def test_naming_another_power_does_not_open_its_press(match):
    send(match, alice_headers(), "FRANCE", "Split Belgium?", ["GERMANY"])
    res = client.get(f"/api/press?game_id={match}&power=GERMANY", headers=carol_headers())
    assert res.status_code == 403


def test_a_spectator_reads_only_the_public_box_and_sends_nothing(match):
    send(match, alice_headers(), "FRANCE", "Split Belgium?", ["GERMANY"])
    send(match, alice_headers(), "FRANCE", "Public word")
    send(match, bob_headers(), "GERMANY", "Who said that?", anonymous=True)
    send(match, bob_headers(), "GERMANY", "Only us", ["FRANCE", "ENGLAND"], anonymous=True)
    for headers in (mallory_headers(), {}):
        res = client.get(f"/api/press?game_id={match}", headers=headers)
        assert res.status_code == 200, res.text
        payload = res.json()
        assert payload["power"] is None
        assert [(m["seq"], m["body"], m["sender"]) for m in payload["messages"]] == [
            (1, "Public word", "FRANCE"),
            (2, "Who said that?", None),
        ]
        assert "Split Belgium?" not in str(payload) and "Only us" not in str(payload)
        assert "GERMANY" not in str(payload["messages"])
        # Naming a seat the spectator does not hold opens nothing.
        assert (
            client.get(f"/api/press?game_id={match}&power=FRANCE", headers=headers).status_code
            == 403
        )
        expected_send = 403 if headers else 401
        assert send(match, headers, "FRANCE", "I am France").status_code == expected_send


def test_a_player_cannot_send_as_another_power(match):
    assert send(match, carol_headers(), "FRANCE", "England is lying").status_code == 403
    assert bodies(match, bob_headers(), "GERMANY") == []


def test_an_anonymous_author_is_hidden_from_other_players_and_the_host(match):
    sent = send(
        match,
        bob_headers(),
        "GERMANY",
        "Someone will stab France",
        ["FRANCE", "ENGLAND"],
        anonymous=True,
    )
    assert sent.status_code == 200
    assert sent.json()["sender"] == "GERMANY"
    for headers, power in ((alice_headers(), "FRANCE"), (carol_headers(), "ENGLAND")):
        payload = feed(match, headers, power)
        (seen,) = payload["messages"]
        assert seen["anonymous"] is True
        assert seen["sender"] is None
        # Germany is named only as one member of the whole thread, like France and England.
        assert seen["recipients"] == ["ENGLAND", "FRANCE", "GERMANY"]
        assert "GERMANY" not in str({k: v for k, v in seen.items() if k != "recipients"})
    (own,) = feed(match, bob_headers(), "GERMANY")["messages"]
    assert own["sender"] == "GERMANY"


def test_an_anonymous_thread_message_names_the_whole_thread_not_its_author(match):
    # Germany writes anonymously in the England-France-Germany thread. The real recipients
    # (England, France) would name Germany as the one left out, so readers get the whole thread.
    sent = send(
        match, bob_headers(), "GERMANY", "Watch the Channel", ["FRANCE", "ENGLAND"], anonymous=True
    )
    assert sent.status_code == 200
    assert sent.json()["recipients"] == ["ENGLAND", "FRANCE"]
    for headers, power in ((alice_headers(), "FRANCE"), (carol_headers(), "ENGLAND")):
        (seen,) = feed(match, headers, power)["messages"]
        assert seen["sender"] is None
        assert seen["recipients"] == ["ENGLAND", "FRANCE", "GERMANY"]
    (own,) = feed(match, bob_headers(), "GERMANY")["messages"]
    assert own["recipients"] == ["ENGLAND", "FRANCE"]
    # Someone without a seat reads only the public box, so not this thread.
    watched = client.get(f"/api/press?game_id={match}", headers=mallory_headers())
    assert watched.status_code == 200
    assert watched.json()["messages"] == []


def test_a_one_to_one_anonymous_message_hides_its_author_and_reaches_only_the_recipient(match):
    res = send(match, bob_headers(), "GERMANY", "Watch the Channel", ["FRANCE"], anonymous=True)
    assert res.status_code == 200, res.text
    assert res.json()["sender"] == "GERMANY"

    (seen,) = feed(match, alice_headers(), "FRANCE")["messages"]
    assert seen["anonymous"] is True
    assert seen["sender"] is None
    assert seen["recipients"] == ["FRANCE"]
    assert "GERMANY" not in str(seen)

    (own,) = feed(match, bob_headers(), "GERMANY")["messages"]
    assert own["sender"] == "GERMANY"
    assert own["recipients"] == ["FRANCE"]

    assert bodies(match, carol_headers(), "ENGLAND") == []


def test_the_socket_delivers_press_only_to_players_who_may_read_it(match):
    def connect(user_id, email, power):
        ws = client.websocket_connect(f"/ws/games/{match}?handshake=1&power={power}")
        socket = ws.__enter__()
        socket.send_json({"type": "auth", "token": make_jwt(user_id, email)})
        assert receive_json(socket)["type"] == "game_update"
        return ws, socket

    bob_ctx, bob = connect(BOB_ID, "bob@test.com", "GERMANY")
    carol_ctx, carol = connect(CAROL_ID, "carol@test.com", "ENGLAND")
    spectator_ctx = client.websocket_connect(f"/ws/games/{match}")
    spectator = spectator_ctx.__enter__()
    assert receive_json(spectator)["type"] == "game_update"
    try:
        send(match, alice_headers(), "FRANCE", "For Germany only", ["GERMANY"])
        send(match, alice_headers(), "FRANCE", "For everyone", anonymous=True)

        private = receive_json(bob)
        assert private["type"] == "press"
        assert private["power"] == "GERMANY"
        assert private["messages"][0]["body"] == "For Germany only"
        assert private["messages"][0]["sender"] == "FRANCE"

        # The first press Carol is sent is the public one: the private one never came.
        first = receive_json(carol)
        assert first["type"] == "press"
        assert [m["body"] for m in first["messages"]] == ["For everyone"]
        # It was posted anonymously, so no socket is told who wrote it.
        assert first["messages"][0]["sender"] is None
        assert "FRANCE" not in str(first["messages"])
        # Each socket is sent the reader's own number, so Carol's shows no gap either.
        assert first["messages"][0]["seq"] == 1
        public = receive_json(bob)["messages"][0]
        assert (public["seq"], public["sender"]) == (2, None)

        # A socket without a seat is sent the public message alone, numbered among public
        # messages, with its anonymous author hidden.
        watched = receive_json(spectator)
        assert watched["type"] == "press"
        assert watched["power"] is None
        assert [(m["seq"], m["body"], m["sender"]) for m in watched["messages"]] == [
            (1, "For everyone", None)
        ]
        spectator.send_json({"type": "ping"})
        assert receive_json(spectator)["type"] == "pong"
    finally:
        for ctx in (bob_ctx, carol_ctx, spectator_ctx):
            ctx.__exit__(None, None, None)


def test_game_over_keeps_private_press_secret_and_anonymous_hidden(match):
    send(match, alice_headers(), "FRANCE", "Split Belgium?", ["GERMANY"])
    send(match, bob_headers(), "GERMANY", "Trust nobody", anonymous=True)
    GAMES[match].winner = "FRANCE"

    payload = feed(match, carol_headers(), "ENGLAND")
    assert "revealed" not in payload
    assert [(m["body"], m["sender"]) for m in payload["messages"]] == [
        ("Trust nobody", None),
    ]
    # Private and anonymous press remain open after game over.
    assert send(match, carol_headers(), "ENGLAND", "psst", ["FRANCE"]).status_code == 200
    assert (
        send(
            match, carol_headers(), "ENGLAND", "psst", ["FRANCE", "GERMANY"], anonymous=True
        ).status_code
        == 200
    )
    assert send(match, carol_headers(), "ENGLAND", "psst", anonymous=True).status_code == 200
    assert send(match, carol_headers(), "ENGLAND", "Good game").status_code == 200


def test_after_returns_only_newer_messages(match):
    first = send(match, alice_headers(), "FRANCE", "one").json()
    send(match, alice_headers(), "FRANCE", "two")
    newer = feed(match, bob_headers(), "GERMANY", after=first["seq"])["messages"]
    assert [m["body"] for m in newer] == ["two"]


def test_messages_are_stamped_with_the_turn_they_were_sent_in(match):
    sent = send(match, alice_headers(), "FRANCE", "Opening").json()
    game = GAMES[match]
    assert (sent["season"], sent["year"], sent["phase"]) == (game.season, game.year, game.phase)


def test_message_rules(match):
    assert send(match, alice_headers(), "FRANCE", "   ").status_code == 422
    assert send(match, alice_headers(), "FRANCE", "x" * 1001).status_code == 422
    assert send(match, alice_headers(), "FRANCE", "to me", ["FRANCE"]).status_code == 422
    assert send(match, alice_headers(), "FRANCE", "hi", ["ATLANTIS"]).status_code == 422
    # The sender is dropped from a group, and recipients are stored once each, in order.
    group = send(
        match, alice_headers(), "FRANCE", "hi", ["GERMANY", "FRANCE", "ENGLAND", "GERMANY"]
    )
    assert group.json()["recipients"] == ["ENGLAND", "GERMANY"]


def test_an_anonymous_public_post_reaches_everyone_unsigned(match):
    res = send(match, bob_headers(), "GERMANY", "Who said this?", anonymous=True)
    assert res.status_code == 200, res.text
    assert res.json()["sender"] == "GERMANY"
    for headers, power in ((alice_headers(), "FRANCE"), (carol_headers(), "ENGLAND")):
        (seen,) = feed(match, headers, power)["messages"]
        assert (seen["body"], seen["sender"], seen["recipients"]) == ("Who said this?", None, [])


def test_a_message_to_an_empty_seat_is_refused(match):
    # Nobody has claimed Italy, so nobody would read it, and whoever claims it later must not
    # inherit it.
    res = send(match, alice_headers(), "FRANCE", "Lepanto?", ["ITALY"])
    assert res.status_code == 422
    assert "ITALY" in res.json()["detail"]
    group = send(match, alice_headers(), "FRANCE", "Lepanto?", ["GERMANY", "ITALY"])
    assert group.status_code == 422
    assert GAME_PRESS.get(match, []) == []


def test_numbers_leave_no_gap_for_private_press_between_others(match):
    send(match, alice_headers(), "FRANCE", "Public one")
    send(match, alice_headers(), "FRANCE", "Split Belgium?", ["GERMANY"])
    send(match, bob_headers(), "GERMANY", "Agreed", ["FRANCE"])
    send(match, bob_headers(), "GERMANY", "Psst", ["FRANCE"])
    last = send(match, carol_headers(), "ENGLAND", "Public two").json()

    carol = feed(match, carol_headers(), "ENGLAND")["messages"]
    assert [m["seq"] for m in carol] == [1, 2]
    assert last["seq"] == 2
    alice = feed(match, alice_headers(), "FRANCE")["messages"]
    assert [m["seq"] for m in alice] == [1, 2, 3, 4, 5]
    # Paging uses the reader's own numbers.
    assert [m["body"] for m in feed(match, carol_headers(), "ENGLAND", after=1)["messages"]] == [
        "Public two"
    ]


def test_a_surrendered_power_can_no_longer_send(match):
    surrendered = client.post(
        f"/api/games/{match}/surrender",
        json={"power": "ENGLAND", "user_id": CAROL_ID, "leave_seat": False},
        headers=carol_headers(),
    )
    assert surrendered.status_code == 200, surrendered.text
    assert send(match, carol_headers(), "ENGLAND", "Still here").status_code == 403


def test_a_flood_of_messages_is_slowed_down(match):
    for i in range(RATE_LIMIT_MESSAGES):
        assert send(match, alice_headers(), "FRANCE", f"spam {i}").status_code == 200
    assert send(match, alice_headers(), "FRANCE", "one too many").status_code == 429
    assert len(GAME_PRESS[match]) == RATE_LIMIT_MESSAGES
    # Another seat is not held back by France's flood.
    assert send(match, bob_headers(), "GERMANY", "calm").status_code == 200


def test_sandboxes_have_no_press(match):
    solo = client.post("/api/games/solo-sandbox").json()
    solo_id = solo.get("game_id") or solo["state"]["game_id"]
    assert client.get(f"/api/press?game_id={solo_id}&power=FRANCE").status_code == 409

    entered = client.post(
        f"/api/sandbox/enter?game_id={match}", json={"power": "FRANCE"}, headers=alice_headers()
    )
    assert entered.status_code == 200, entered.text
    sandbox_id = entered.json()["game_id"]
    assert sandbox_id.startswith("sbx_")
    res = client.get(f"/api/press?game_id={sandbox_id}&power=FRANCE", headers=alice_headers())
    assert res.status_code == 404


def test_a_spectator_never_reads_private_press_even_after_the_game(match):
    send(match, alice_headers(), "FRANCE", "Split Belgium?", ["GERMANY"])
    send(match, bob_headers(), "GERMANY", "Trust nobody", anonymous=True)
    GAMES[match].winner = "FRANCE"

    payload = client.get(f"/api/press?game_id={match}").json()
    assert "revealed" not in payload
    # Even after the game is over, private press stays hidden and anonymous public authors stay hidden.
    assert [(m["seq"], m["body"], m["sender"]) for m in payload["messages"]] == [
        (1, "Trust nobody", None)
    ]


def test_a_spectator_feed_counts_on_with_after(match):
    send(match, alice_headers(), "FRANCE", "one")
    send(match, alice_headers(), "FRANCE", "secret", ["GERMANY"])
    send(match, alice_headers(), "FRANCE", "two")
    res = client.get(f"/api/press?game_id={match}&after=1").json()
    assert [(m["seq"], m["body"]) for m in res["messages"]] == [(2, "two")]


def test_a_private_match_needs_its_passcode_for_spectator_press():
    from tests.integration.security.helpers import secret_plan_match

    gid = secret_plan_match(private=True)
    assert send(gid, alice_headers(), "FRANCE", "Hello all").status_code == 200
    assert client.get(f"/api/press?game_id={gid}").status_code == 403
    assert (
        client.get(f"/api/press?game_id={gid}", headers={"X-Passcode": "wrong"}).status_code == 403
    )
    res = client.get(f"/api/press?game_id={gid}", headers={"X-Passcode": "Secret1901"})
    assert res.status_code == 200
    assert [m["body"] for m in res.json()["messages"] if not m.get("event_kind")] == ["Hello all"]
    # A seated player needs no passcode.
    assert [
        m["body"]
        for m in feed(gid, bob_headers(), "GERMANY")["messages"]
        if not m.get("event_kind")
    ][0] == "Hello all"


def test_read_cursors_are_isolated_per_seat_and_validated(match):
    send(match, alice_headers(), "FRANCE", "Public one")
    send(match, bob_headers(), "GERMANY", "Secret to France", ["FRANCE"])
    send(match, bob_headers(), "GERMANY", "Secret to England", ["ENGLAND"])

    # Carol cannot mark France's press read, nor can a spectator.
    assert (
        client.post(
            f"/api/press/read?game_id={match}",
            json={"power": "FRANCE", "channel": "public", "seq": 1},
            headers=carol_headers(),
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/press/read?game_id={match}",
            json={"power": "FRANCE", "channel": "public", "seq": 1},
            headers=mallory_headers(),
        ).status_code
        == 403
    )

    # Foreign thread / malformed channel is rejected; seq is clamped & monotonic.
    assert (
        client.post(
            f"/api/press/read?game_id={match}",
            json={"power": "FRANCE", "channel": "ENGLAND+GERMANY", "seq": 1},
            headers=alice_headers(),
        ).status_code
        == 422
    )
    assert (
        client.post(
            f"/api/press/read?game_id={match}",
            json={"power": "FRANCE", "channel": "bogus", "seq": 1},
            headers=alice_headers(),
        ).status_code
        == 422
    )

    # Alice has 2 readable messages (seq 1 public, seq 2 private). Posting seq=999 clamps to 2.
    res = client.post(
        f"/api/press/read?game_id={match}",
        json={"power": "FRANCE", "channel": "GERMANY+FRANCE", "seq": 999},
        headers=alice_headers(),
    )
    assert res.status_code == 200, res.text
    assert res.json() == {"power": "FRANCE", "last_read": {"FRANCE+GERMANY": 2}}

    # Monotonic: posting a lower seq never moves the cursor backwards.
    res_lower = client.post(
        f"/api/press/read?game_id={match}",
        json={"power": "FRANCE", "channel": "FRANCE+GERMANY", "seq": 1},
        headers=alice_headers(),
    )
    assert res_lower.status_code == 200
    assert res_lower.json()["last_read"] == {"FRANCE+GERMANY": 2}

    # Bob's and Carol's feeds never show France's read cursors; spectator gets {}.
    assert feed(match, bob_headers(), "GERMANY")["last_read"] == {}
    assert feed(match, carol_headers(), "ENGLAND")["last_read"] == {}
    assert client.get(f"/api/press?game_id={match}").json()["last_read"] == {}


def test_read_cursor_socket_pushes_only_to_same_seat(match):
    def connect(user_id, email, power):
        ws = client.websocket_connect(f"/ws/games/{match}?handshake=1&power={power}")
        socket = ws.__enter__()
        socket.send_json({"type": "auth", "token": make_jwt(user_id, email)})
        assert receive_json(socket)["type"] == "game_update"
        return ws, socket

    alice_desktop_ctx, alice_desktop = connect(ALICE_ID, "alice@test.com", "FRANCE")
    alice_mobile_ctx, alice_mobile = connect(ALICE_ID, "alice@test.com", "FRANCE")
    bob_ctx, bob = connect(BOB_ID, "bob@test.com", "GERMANY")
    carol_ctx, carol = connect(CAROL_ID, "carol@test.com", "ENGLAND")
    spec_ctx = client.websocket_connect(f"/ws/games/{match}")
    spec = spec_ctx.__enter__()
    assert receive_json(spec)["type"] == "game_update"

    try:
        send(match, bob_headers(), "GERMANY", "Hello France", ["FRANCE"])
        assert receive_json(alice_desktop)["type"] == "press"
        assert receive_json(alice_mobile)["type"] == "press"
        assert receive_json(bob)["type"] == "press"

        # Alice marks the private thread read -> both of Alice's sockets receive press_read;
        # Bob, Carol, and the spectator receive nothing before pong.
        res = client.post(
            f"/api/press/read?game_id={match}",
            json={"power": "FRANCE", "channel": "FRANCE+GERMANY", "seq": 1},
            headers=alice_headers(),
        )
        assert res.status_code == 200

        for sock in (alice_desktop, alice_mobile):
            msg = receive_json(sock)
            assert msg == {
                "type": "press_read",
                "game_id": match,
                "power": "FRANCE",
                "last_read": {"FRANCE+GERMANY": 1},
            }

        for sock in (bob, carol, spec):
            sock.send_json({"type": "ping"})
            assert receive_json(sock)["type"] == "pong"
    finally:
        for ctx in (alice_desktop_ctx, alice_mobile_ctx, bob_ctx, carol_ctx, spec_ctx):
            ctx.__exit__(None, None, None)


def test_surrendered_player_loses_press_read_mark_and_sandboxes_refuse(match):
    send(match, alice_headers(), "FRANCE", "Public note")
    surrendered = client.post(
        f"/api/games/{match}/surrender",
        json={"power": "ENGLAND", "user_id": CAROL_ID},
        headers=carol_headers(),
    )
    assert surrendered.status_code == 200
    res = client.post(
        f"/api/press/read?game_id={match}",
        json={"power": "ENGLAND", "channel": "public", "seq": 1},
        headers=carol_headers(),
    )
    assert res.status_code == 403

    solo = client.post("/api/games/solo-sandbox").json()
    solo_id = solo.get("game_id") or solo["state"]["game_id"]
    assert (
        client.post(
            f"/api/press/read?game_id={solo_id}",
            json={"power": "FRANCE", "channel": "public", "seq": 1},
        ).status_code
        == 409
    )

    entered = client.post(
        f"/api/sandbox/enter?game_id={match}", json={"power": "FRANCE"}, headers=alice_headers()
    )
    assert entered.status_code == 200
    sbx_id = entered.json()["game_id"]
    assert (
        client.post(
            f"/api/press/read?game_id={sbx_id}",
            json={"power": "FRANCE", "channel": "public", "seq": 1},
            headers=alice_headers(),
        ).status_code
        == 404
    )


def test_surrendered_player_cannot_reenter_and_sees_only_public_press(match):
    send(match, alice_headers(), "FRANCE", "France public note")
    send(match, bob_headers(), "GERMANY", "Germany private note", ["FRANCE"])
    surrendered = client.post(
        f"/api/games/{match}/surrender",
        json={"power": "FRANCE", "user_id": ALICE_ID},
        headers=alice_headers(),
    )
    assert surrendered.status_code == 200
    # Alice cannot rejoin France or any other seat.
    assert (
        client.post(
            f"/api/games/{match}/join",
            json={"power": "FRANCE", "user_id": ALICE_ID, "email": "alice@test.com"},
            headers=alice_headers(),
        ).status_code
        == 403
    )
    # Mallory can take the freed France seat.
    assert (
        client.post(
            f"/api/games/{match}/join",
            json={"power": "FRANCE", "user_id": MALLORY_ID, "email": "mallory@test.com"},
            headers=mallory_headers(),
        ).status_code
        == 200
    )
    # Alice as spectator sees only public press, never France's private thread.
    spec_feed = client.get(f"/api/press?game_id={match}", headers=alice_headers()).json()
    assert [m["body"] for m in spec_feed["messages"] if not m.get("event_kind")] == [
        "France public note"
    ]


def test_replacement_inherits_private_press_unread_with_former_seat_since(match):
    alice_sent = send(match, alice_headers(), "FRANCE", "Old public")
    assert alice_sent.status_code == 200
    alice_joined_at = alice_sent.json()["seat_since"]
    assert alice_joined_at is not None

    assert send(match, alice_headers(), "FRANCE", "Old private", ["GERMANY"]).status_code == 200
    assert (
        send(
            match, alice_headers(), "FRANCE", "Old anonymous DM", ["GERMANY"], anonymous=True
        ).status_code
        == 200
    )
    assert send(match, bob_headers(), "GERMANY", "Reply to France", ["FRANCE"]).status_code == 200
    assert (
        client.post(
            f"/api/press/read?game_id={match}",
            json={"power": "FRANCE", "channel": "FRANCE+GERMANY", "seq": 4},
            headers=alice_headers(),
        ).status_code
        == 200
    )

    # Alice surrenders and leaves; Mallory claims France.
    assert (
        client.post(
            f"/api/games/{match}/surrender",
            json={"power": "FRANCE", "user_id": ALICE_ID, "leave": True},
            headers=alice_headers(),
        ).status_code
        == 200
    )
    joined = client.post(
        f"/api/games/{match}/join",
        json={"power": "FRANCE", "user_id": MALLORY_ID, "email": "mallory@test.com"},
        headers=mallory_headers(),
    )
    assert joined.status_code == 200, joined.text
    mallory_joined_at = joined.json()["summary"]["participants"]["FRANCE"]["joined_at"]
    assert mallory_joined_at != alice_joined_at

    # Replacement inherits all France threads (including anonymous sends) with reset read marks.
    mallory_feed = feed(match, mallory_headers(), "FRANCE")
    assert mallory_feed["last_read"] == {}
    mallory_chat = [m for m in mallory_feed["messages"] if not m.get("event_kind")]
    assert [m["seq"] for m in mallory_chat] == [1, 2, 3, 4]
    assert [m["body"] for m in mallory_chat] == [
        "Old public",
        "Old private",
        "Old anonymous DM",
        "Reply to France",
    ]
    assert mallory_chat[2]["sender"] == "FRANCE"
    assert mallory_chat[2]["anonymous"] is True
    for old_fr in mallory_chat[:3]:
        assert old_fr["seat_since"] == alice_joined_at
        assert old_fr["seat_since"] != mallory_joined_at

    # Bob still cannot see who wrote the anonymous DM, nor its seat_since; Carol & spectators read nothing private.
    bob_feed = feed(match, bob_headers(), "GERMANY")
    bob_anon = next(m for m in bob_feed["messages"] if m["body"] == "Old anonymous DM")
    assert bob_anon["sender"] is None
    assert bob_anon["seat_since"] is None
    assert [
        m["body"]
        for m in feed(match, carol_headers(), "ENGLAND")["messages"]
        if not m.get("event_kind")
    ] == ["Old public"]
    spec = client.get(f"/api/press?game_id={match}").json()
    assert [m["body"] for m in spec["messages"] if not m.get("event_kind")] == ["Old public"]

    # Replacement's own new messages carry the new joined_at.
    mallory_sent = send(match, mallory_headers(), "FRANCE", "New commander here", ["GERMANY"])
    assert mallory_sent.status_code == 200
    assert mallory_sent.json()["seat_since"] == mallory_joined_at


def test_plain_leave_and_takeover_behaves_identically(match):
    send(match, alice_headers(), "FRANCE", "Before plain leave", ["GERMANY"])
    assert (
        client.post(
            f"/api/press/read?game_id={match}",
            json={"power": "FRANCE", "channel": "FRANCE+GERMANY", "seq": 1},
            headers=alice_headers(),
        ).status_code
        == 200
    )
    left = client.post(
        f"/api/games/{match}/surrender",
        json={"power": "FRANCE", "user_id": ALICE_ID},
        headers=alice_headers(),
    )
    assert left.status_code == 200
    joined = client.post(
        f"/api/games/{match}/join",
        json={"power": "FRANCE", "user_id": MALLORY_ID, "email": "mallory@test.com"},
        headers=mallory_headers(),
    )
    assert joined.status_code == 200
    mallory_joined_at = joined.json()["summary"]["participants"]["FRANCE"]["joined_at"]
    mallory_feed = feed(match, mallory_headers(), "FRANCE")
    assert mallory_feed["last_read"] == {}
    mallory_chat = [m for m in mallory_feed["messages"] if not m.get("event_kind")]
    assert [m["body"] for m in mallory_chat] == ["Before plain leave"]
    assert mallory_chat[0]["seat_since"] != mallory_joined_at
