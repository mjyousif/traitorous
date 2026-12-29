"""Adversarial WebSocket tests for revocation on private matches and refresh throttling (#856)."""

import pytest
from fastapi.testclient import TestClient
from main import app
from security.auth import DELETED_ACCOUNT_IDS
from starlette.websockets import WebSocketDisconnect
from storage.store import GAME_SUMMARIES, GAMES
from tests.integration.security.helpers import (
    ALICE_ID,
    BOB_ID,
    alice_headers,
    auth_headers,
    bob_headers,
    make_jwt,
)
from tests.ws_testing import receive_json

CAROL_ID = "00000000-0000-0000-0000-000000000003"
PASSCODE = "Secret1901"

pytestmark = pytest.mark.usefixtures("forget_games_made_by_test")
client = TestClient(app)


def _carol_headers():
    return auth_headers(CAROL_ID, "carol@test.com")


def _create_private_match(*, start: bool = True, name: str = "Private Match") -> str:
    res = client.post(
        "/api/games",
        json={
            "name": name,
            "creator_power": "GERMANY",
            "user_id": ALICE_ID,
            "is_private": True,
            "passcode": PASSCODE,
        },
        headers=alice_headers(),
    )
    assert res.status_code == 200, res.text
    gid = res.json()["game_id"]

    join_bob = client.post(
        f"/api/games/{gid}/join",
        json={"power": "FRANCE", "user_id": BOB_ID, "passcode": PASSCODE},
        headers=bob_headers(),
    )
    assert join_bob.status_code == 200, join_bob.text

    if start:
        assert GAME_SUMMARIES[gid].status == "active"
    return gid


def _assert_closed_forbidden(ws, max_reads: int = 5) -> None:
    """Assert that `ws` closes with code 4403 before delivering any unauthorized update."""
    for _ in range(max_reads):
        with pytest.raises(WebSocketDisconnect) as exc_info:
            receive_json(ws, timeout=2.0)
        assert exc_info.value.code == 4403
        return


def test_kicked_player_ws_closed_with_4403_on_private_match():
    gid = _create_private_match(name="Kick Private WS")
    bob_token = make_jwt(BOB_ID, "bob@test.com")

    with client.websocket_connect(f"/ws/games/{gid}?handshake=1&power=FRANCE") as ws_bob:
        ws_bob.send_json({"type": "auth", "token": bob_token})
        init_msg = receive_json(ws_bob)
        assert init_msg["type"] == "game_update"

        kick_res = client.post(
            f"/api/games/{gid}/kick",
            json={"power": "FRANCE", "user_id": ALICE_ID},
            headers=alice_headers(),
        )
        assert kick_res.status_code == 200, kick_res.text

        _assert_closed_forbidden(ws_bob)


def test_kicked_player_in_private_waiting_room_ws_closed_with_4403():
    res = client.post(
        "/api/games",
        json={
            "name": "Private Waiting Kick",
            "creator_power": "GERMANY",
            "user_id": ALICE_ID,
            "is_private": True,
            "passcode": PASSCODE,
            "rules": {"start_unlock": "full"},
        },
        headers=alice_headers(),
    )
    assert res.status_code == 200, res.text
    gid = res.json()["game_id"]

    join_bob = client.post(
        f"/api/games/{gid}/join",
        json={"power": "FRANCE", "user_id": BOB_ID, "passcode": PASSCODE},
        headers=bob_headers(),
    )
    assert join_bob.status_code == 200, join_bob.text

    bob_token = make_jwt(BOB_ID, "bob@test.com")
    with client.websocket_connect(f"/ws/games/{gid}?handshake=1&power=FRANCE") as ws_bob:
        ws_bob.send_json({"type": "auth", "token": bob_token})
        init_msg = receive_json(ws_bob)
        assert init_msg["type"] == "game_update"

        kick_res = client.post(
            f"/api/games/{gid}/kick",
            json={"power": "FRANCE", "user_id": ALICE_ID},
            headers=alice_headers(),
        )
        assert kick_res.status_code == 200, kick_res.text

        _assert_closed_forbidden(ws_bob)


def test_banned_player_ws_closed_with_4403_on_private_match():
    gid = _create_private_match(name="Ban Private WS")
    bob_token = make_jwt(BOB_ID, "bob@test.com")

    with client.websocket_connect(f"/ws/games/{gid}?handshake=1&power=FRANCE") as ws_bob:
        ws_bob.send_json({"type": "auth", "token": bob_token})
        init_msg = receive_json(ws_bob)
        assert init_msg["type"] == "game_update"

        ban_res = client.post(
            f"/api/games/{gid}/ban",
            json={"power": "FRANCE", "user_id": ALICE_ID},
            headers=alice_headers(),
        )
        assert ban_res.status_code == 200, ban_res.text

        _assert_closed_forbidden(ws_bob)


def test_banned_passcode_spectator_ws_closed_with_4403():
    gid = _create_private_match(name="Ban Spectator Private WS")
    carol_token = make_jwt(CAROL_ID, "carol@test.com")

    with client.websocket_connect(f"/ws/games/{gid}?handshake=1") as ws_carol:
        ws_carol.send_json({"type": "auth", "token": carol_token, "passcode": PASSCODE})
        init_msg = receive_json(ws_carol)
        assert init_msg["type"] == "game_update"

        ban_res = client.post(
            f"/api/games/{gid}/ban",
            json={"target_user_id": CAROL_ID, "user_id": ALICE_ID},
            headers=alice_headers(),
        )
        assert ban_res.status_code == 200, ban_res.text

        _assert_closed_forbidden(ws_carol)


def test_banned_player_cannot_open_private_ws_even_with_passcode():
    gid = _create_private_match(name="Ban Reconnect Private WS")
    ban_res = client.post(
        f"/api/games/{gid}/ban",
        json={"power": "FRANCE", "user_id": ALICE_ID},
        headers=alice_headers(),
    )
    assert ban_res.status_code == 200, ban_res.text

    bob_token = make_jwt(BOB_ID, "bob@test.com")
    with client.websocket_connect(f"/ws/games/{gid}?handshake=1") as ws_bob:
        ws_bob.send_json({"type": "auth", "token": bob_token, "passcode": PASSCODE})
        _assert_closed_forbidden(ws_bob)


def test_deleted_account_ws_closed_with_4403_on_refresh_and_broadcast():
    gid = _create_private_match(name="Delete Private WS")
    bob_token = make_jwt(BOB_ID, "bob@test.com")

    try:
        with client.websocket_connect(f"/ws/games/{gid}?handshake=1&power=FRANCE") as ws_bob:
            ws_bob.send_json({"type": "auth", "token": bob_token})
            init_msg = receive_json(ws_bob)
            assert init_msg["type"] == "game_update"

            # Simulate account deletion adding Bob to DELETED_ACCOUNT_IDS.
            DELETED_ACCOUNT_IDS.add(BOB_ID)

            # Even without waiting for a broadcast, refresh must close the socket with 4403.
            ws_bob.send_json({"type": "refresh"})
            _assert_closed_forbidden(ws_bob)

        with client.websocket_connect(f"/ws/games/{gid}?handshake=1&power=FRANCE") as ws_bob2:
            # Connecting while deleted fails passcode check or is rejected on broadcast/refresh.
            # Clear briefly to open as Bob, then mark deleted and trigger a broadcast.
            DELETED_ACCOUNT_IDS.discard(BOB_ID)
            ws_bob2.send_json({"type": "auth", "token": bob_token})
            init_msg2 = receive_json(ws_bob2)
            assert init_msg2["type"] == "game_update"

            DELETED_ACCOUNT_IDS.add(BOB_ID)
            press_res = client.post(
                f"/api/press?game_id={gid}",
                json={"power": "GERMANY", "recipients": [], "body": "Public news"},
                headers=alice_headers(),
            )
            assert press_res.status_code == 200, press_res.text
            _assert_closed_forbidden(ws_bob2)
    finally:
        DELETED_ACCOUNT_IDS.discard(BOB_ID)


def test_valid_passcode_spectator_keeps_ws_when_other_player_is_kicked():
    gid = _create_private_match(name="Spectator Survives Kick")

    with (
        client.websocket_connect(f"/ws/games/{gid}?handshake=1") as ws_spec,
        client.websocket_connect(f"/ws/games/{gid}?handshake=1&power=FRANCE") as ws_bob,
    ):
        ws_spec.send_json({"type": "auth", "passcode": PASSCODE})
        assert receive_json(ws_spec)["type"] == "game_update"

        ws_bob.send_json({"type": "auth", "token": make_jwt(BOB_ID, "bob@test.com")})
        assert receive_json(ws_bob)["type"] == "game_update"

        kick_res = client.post(
            f"/api/games/{gid}/kick",
            json={"power": "FRANCE", "user_id": ALICE_ID},
            headers=alice_headers(),
        )
        assert kick_res.status_code == 200, kick_res.text

        _assert_closed_forbidden(ws_bob)
        spec_update = receive_json(ws_spec)
        assert spec_update["type"] == "game_update"
        assert "FRANCE" not in spec_update["summary"]["participants"]


def test_surrendered_player_keeps_ws_on_private_match():
    gid = _create_private_match(name="Surrender Keeps WS")
    bob_token = make_jwt(BOB_ID, "bob@test.com")

    with client.websocket_connect(f"/ws/games/{gid}?handshake=1&power=FRANCE") as ws_bob:
        ws_bob.send_json({"type": "auth", "token": bob_token})
        assert receive_json(ws_bob)["type"] == "game_update"

        surr_res = client.post(
            f"/api/games/{gid}/surrender",
            json={"power": "FRANCE", "user_id": BOB_ID},
            headers=bob_headers(),
        )
        assert surr_res.status_code == 200, surr_res.text

        update = receive_json(ws_bob)
        assert update["type"] == "game_update"
        assert "FRANCE" not in update["summary"]["participants"]


def test_game_ws_refresh_is_throttled(monkeypatch, sandbox_id):
    import api.websocket as ws_api

    clock = {"now": 100.0}
    monkeypatch.setattr(ws_api.time, "monotonic", lambda: clock["now"])

    calls = 0
    orig_build = ws_api.build_game_update_payload

    def counting_build(*args, **kwargs):
        nonlocal calls
        calls += 1
        return orig_build(*args, **kwargs)

    monkeypatch.setattr(ws_api, "build_game_update_payload", counting_build)

    with client.websocket_connect(f"/ws/games/{sandbox_id}") as ws:
        assert receive_json(ws)["type"] == "game_update"
        assert calls == 1

        # First refresh is allowed immediately.
        ws.send_json({"type": "refresh"})
        assert receive_json(ws)["type"] == "game_update"
        assert calls == 2

        # Spamming refresh within the cooldown must not rebuild the payload.
        for _ in range(5):
            ws.send_json({"type": "refresh"})
        # Follow with ping to flush the receive loop and prove nothing was sent ahead of pong.
        ws.send_json({"type": "ping"})
        msg = receive_json(ws)
        assert msg["type"] == "pong"
        assert calls == 2

        # After cooldown elapses, refresh works again.
        clock["now"] += ws_api.REFRESH_COOLDOWN_SECONDS + 0.1
        ws.send_json({"type": "refresh"})
        assert receive_json(ws)["type"] == "game_update"
        assert calls == 3

    assert sandbox_id in GAMES


def test_lobby_ws_refresh_is_throttled(monkeypatch):
    import api.websocket as ws_api

    clock = {"now": 200.0}
    monkeypatch.setattr(ws_api.time, "monotonic", lambda: clock["now"])

    calls = 0
    orig_build = ws_api.build_lobby_update_payload

    def counting_build(*args, **kwargs):
        nonlocal calls
        calls += 1
        return orig_build(*args, **kwargs)

    monkeypatch.setattr(ws_api, "build_lobby_update_payload", counting_build)

    with client.websocket_connect("/ws/lobby") as ws:
        assert receive_json(ws)["type"] == "lobby_update"
        assert calls == 1

        ws.send_json({"type": "refresh"})
        assert receive_json(ws)["type"] == "lobby_update"
        assert calls == 2

        for _ in range(5):
            ws.send_json({"type": "refresh"})
        ws.send_json({"type": "ping"})
        msg = receive_json(ws)
        assert msg["type"] == "pong"
        assert calls == 2

        clock["now"] += ws_api.REFRESH_COOLDOWN_SECONDS + 0.1
        ws.send_json({"type": "refresh"})
        assert receive_json(ws)["type"] == "lobby_update"
        assert calls == 3


def test_ws_fails_closed_when_game_lacks_summary():
    gid = _create_private_match(name="Missing Summary WS")
    del GAME_SUMMARIES[gid]
    alice_token = make_jwt(ALICE_ID, "alice@test.com")
    with client.websocket_connect(f"/ws/games/{gid}?handshake=1&power=GERMANY") as ws:
        ws.send_json({"type": "auth", "token": alice_token})
        _assert_closed_forbidden(ws)


def test_private_sandbox_ws_revoked_when_seat_lost():
    gid = _create_private_match(name="Private Sandbox WS Revoke")
    enter = client.post(
        f"/api/sandbox/enter?game_id={gid}",
        json={"power": "FRANCE"},
        headers=bob_headers(),
    )
    assert enter.status_code == 200, enter.text
    sbx_id = enter.json()["game_id"]
    bob_token = make_jwt(BOB_ID, "bob@test.com")

    with client.websocket_connect(f"/ws/games/{sbx_id}?handshake=1&power=FRANCE") as ws_sbx:
        ws_sbx.send_json({"type": "auth", "token": bob_token})
        assert receive_json(ws_sbx)["type"] == "game_update"

        # Removing Bob's seat invalidates private sandbox socket access on refresh.
        GAME_SUMMARIES[gid].participants.pop("FRANCE", None)
        ws_sbx.send_json({"type": "refresh"})
        _assert_closed_forbidden(ws_sbx)


@pytest.mark.waiting_room
def test_deleting_lobby_closes_open_game_sockets():
    res = client.post(
        "/api/games",
        json={
            "name": "Deletable Lobby WS",
            "creator_power": "GERMANY",
            "user_id": ALICE_ID,
            "is_private": False,
        },
        headers=alice_headers(),
    )
    assert res.status_code == 200, res.text
    gid = res.json()["game_id"]
    alice_token = make_jwt(ALICE_ID, "alice@test.com")

    with client.websocket_connect(f"/ws/games/{gid}?handshake=1&power=GERMANY") as ws_alice:
        ws_alice.send_json({"type": "auth", "token": alice_token})
        assert receive_json(ws_alice)["type"] == "game_update"

        del_res = client.delete(f"/api/games/{gid}", headers=alice_headers())
        assert del_res.status_code == 200, del_res.text
        _assert_closed_forbidden(ws_alice)
