"""The game and lobby sockets: connecting, and the broadcasts that follow orders and turns."""

import pytest
from main import app
from starlette.testclient import TestClient
from tests.ws_testing import receive_json


def test_ws_game_connect_and_ping(sandbox_id):
    client = TestClient(app)
    with client.websocket_connect(f"/ws/games/{sandbox_id}") as ws:
        init_msg = receive_json(ws)
        assert init_msg["type"] == "game_update"
        assert init_msg["game_id"] == sandbox_id
        assert "state" in init_msg
        assert init_msg["state"]["season"] == "Spring"
        assert init_msg["state"]["year"] == 1901

        # Test ping/pong
        ws.send_json({"type": "ping"})
        pong_msg = receive_json(ws)
        assert pong_msg["type"] == "pong"

        # Test refresh
        ws.send_json({"type": "refresh"})
        refresh_msg = receive_json(ws)
        assert refresh_msg["type"] == "game_update"
        assert refresh_msg["game_id"] == sandbox_id


def test_ws_game_not_found_closes():
    client = TestClient(app)
    with pytest.raises(Exception):
        with client.websocket_connect("/ws/games/non_existent_game_xyz"):
            pass


def test_ws_live_order_sync_broadcast(sandbox_id):
    client = TestClient(app)

    with client.websocket_connect(f"/ws/games/{sandbox_id}") as ws1:
        _ = receive_json(ws1)  # Initial state

        with client.websocket_connect(f"/ws/games/{sandbox_id}") as ws2:
            _ = receive_json(ws2)  # Initial state

            # Submit an order via REST endpoint
            order_payload = {
                "order": {
                    "unit_id": "FRA_A_PAR",
                    "power": "FRANCE",
                    "unit_type": "A",
                    "origin": "PAR",
                    "order_type": "MOVE",
                    "target": "BUR",
                    "is_explicit": True,
                }
            }
            res = client.post(f"/api/order?game_id={sandbox_id}", json=order_payload)
            assert res.status_code == 200

            # Both websockets should receive the real-time update
            msg1 = receive_json(ws1)
            assert msg1["type"] == "game_update"
            assert msg1["state"]["orders"]["FRA_A_PAR"]["target"] == "BUR"

            msg2 = receive_json(ws2)
            assert msg2["type"] == "game_update"
            assert msg2["state"]["orders"]["FRA_A_PAR"]["target"] == "BUR"


def test_ws_finalize_and_adjudicate_broadcast(sandbox_id):
    client = TestClient(app)

    with client.websocket_connect(f"/ws/games/{sandbox_id}") as ws:
        _ = receive_json(ws)  # Initial state

        # Finalize France
        fin_res = client.post(
            f"/api/finalize?game_id={sandbox_id}", json={"power": "FRANCE", "force": True}
        )
        assert fin_res.status_code == 200

        fin_msg = receive_json(ws)
        assert fin_msg["type"] == "game_update"
        assert "FRANCE" in fin_msg["state"]["finalized_powers"]

        # Adjudicate turn
        adj_res = client.post(f"/api/adjudicate?game_id={sandbox_id}")
        assert adj_res.status_code == 200

        adj_msg = receive_json(ws)
        assert adj_msg["type"] == "game_update"
        assert adj_msg["state"]["season"] == "Fall"
        assert adj_msg["state"]["phase"] == "Movement"


def test_ws_lobby_live_sync():
    client = TestClient(app)

    with client.websocket_connect("/ws/lobby") as ws:
        init_lobby = receive_json(ws)
        assert init_lobby["type"] == "lobby_update"
        assert isinstance(init_lobby["games"], list)

        # Create a new game
        create_res = client.post(
            "/api/games",
            json={
                "name": "WebSocket Test Match",
                "creator_power": "AUSTRIA",
                "user_id": "ws_tester",
                "email": "tester@example.com",
            },
        )
        assert create_res.status_code == 200
        new_game = create_res.json()

        # Lobby websocket receives updated game list
        lobby_update = receive_json(ws)
        assert lobby_update["type"] == "lobby_update"
        game_ids = [g["game_id"] for g in lobby_update["games"]]
        assert new_game["game_id"] in game_ids


def test_ws_unfinalize_and_scenario_reset_broadcast(sandbox_id):
    client = TestClient(app)

    with client.websocket_connect(f"/ws/games/{sandbox_id}") as ws:
        _ = receive_json(ws)  # Initial state

        client.post(f"/api/finalize?game_id={sandbox_id}", json={"power": "FRANCE", "force": True})
        assert "FRANCE" in receive_json(ws)["state"]["finalized_powers"]

        client.post(f"/api/unfinalize?game_id={sandbox_id}", json={"power": "FRANCE"})
        assert receive_json(ws)["state"]["finalized_powers"] == []

        client.post(f"/api/adjudicate?game_id={sandbox_id}")
        assert receive_json(ws)["state"]["season"] == "Fall"

        client.post(f"/api/scenario?game_id={sandbox_id}", json={"scenario_id": "standard_1901"})
        assert receive_json(ws)["state"]["season"] == "Spring"


def test_ws_lobby_hears_about_resolved_turns():
    client = TestClient(app)
    created = client.post(
        "/api/games",
        json={
            "name": "Lobby Turn",
            "creator_power": "FRANCE",
            "user_id": "host",
            "email": "host@test.com",
        },
    )
    game_id = created.json()["game_id"]

    with client.websocket_connect("/ws/lobby") as ws:
        _ = receive_json(ws)  # Initial lobby

        import os

        from tests.auth_helpers import TEST_JWT_SECRET, auth_headers

        secret = os.getenv("SUPABASE_JWT_SECRET", TEST_JWT_SECRET)
        res = client.post(
            f"/api/adjudicate?game_id={game_id}",
            headers=auth_headers("host", "host@test.com", secret=secret),
        )
        assert res.status_code == 200

        update = receive_json(ws)
        assert update["type"] == "lobby_update"
        assert next(g for g in update["games"] if g["game_id"] == game_id)["season"] == "Fall"


def test_unexpected_socket_failure_is_logged_and_the_socket_dropped(
    monkeypatch, caplog, sandbox_id
):
    import contextlib
    import logging

    import ws.connection_manager as cm
    from ws.connection_manager import manager

    def broken(*args, **kwargs):
        raise ValueError("masking blew up")

    monkeypatch.setattr(cm, "sanitize_game_state_for_viewer", broken)
    client = TestClient(app)
    with caplog.at_level(logging.WARNING, logger="diplomacy.ws"):
        # The server closes the socket on the failure, so the client sees it end.
        with (
            contextlib.suppress(Exception),
            client.websocket_connect(f"/ws/games/{sandbox_id}") as ws,
        ):
            receive_json(ws)

    assert any(
        r.levelno >= logging.ERROR and r.exc_info and "masking blew up" in str(r.exc_info[1])
        for r in caplog.records
    )
    assert not manager.game_connections.get(sandbox_id)


def test_ws_closes_with_1013_on_supabase_outage_cold_cache(monkeypatch):
    """Cold-cache WebSocket connect during a Supabase outage closes cleanly with 1013."""
    from unittest.mock import AsyncMock

    from starlette.websockets import WebSocketDisconnect
    from storage import supabase
    from storage.supabase_http import SupabaseUnavailable

    monkeypatch.setattr(supabase, "is_persistence_enabled", lambda: True)
    monkeypatch.setattr(
        supabase,
        "load_game_from_db",
        AsyncMock(side_effect=SupabaseUnavailable("HTTP 503 upstream down")),
    )

    client = TestClient(app)
    with (
        pytest.raises(WebSocketDisconnect) as exc_info,
        client.websocket_connect("/ws/games/COLD99"),
    ):
        pass

    assert exc_info.value.code == 1013
