"""FastAPI router for real-time WebSocket communication (game turns and multiplayer lobby)."""

import asyncio
import contextlib
import logging
import time

from domain.board import PowerId, validate_power_id
from engine.topology.registry import get_topology
from fastapi import APIRouter, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.security import HTTPAuthorizationCredentials
from security.auth import AuthUser, get_current_user
from security.passcode import PasscodeRateLimited, check_passcode, client_address
from security.secrecy import (
    caller_holds_seat,
    caller_owns_saved_sandbox,
    has_active_host_ban,
    seated_or_host,
    viewer_ack_ids,
    viewer_power_for,
)
from security.ws_limits import (
    CLOSE_TRY_AGAIN_LATER,
    WS_CONNECTION_TRACKER,
    WS_IDLE_TIMEOUT_SECONDS,
    SocketMessageRateLimiter,
)
from services import turn_service
from storage.store import (
    GAME_SUMMARIES,
    GAMES,
    PRIVATE_SANDBOXES,
    ensure_game_loaded,
    is_multiplayer_match,
    lacks_summary,
    sync_summary,
)
from storage.supabase import SupabaseUnavailable
from ws.connection_manager import (
    CLOSE_FORBIDDEN,
    build_game_update_payload,
    build_lobby_update_payload,
    manager,
)

logger = logging.getLogger("diplomacy.ws")

router = APIRouter()

SOCKET_AUTH_TIMEOUT_SECONDS = 10.0
REFRESH_COOLDOWN_SECONDS = 1.0
# Close codes the client must not reconnect after: no such game, not allowed, too many wrong
# passcodes. Keep in sync with `useDiplomacyWebSocket`.
CLOSE_NOT_FOUND = 4004
CLOSE_TOO_MANY_PASSCODES = 4429


async def _push_game_snapshot(
    game_id: str,
    websocket: WebSocket,
    current_user: AuthUser | None,
    requested: PowerId | None,
    viewer_ids: tuple[str, ...],
) -> bool:
    """Tick timer, re-check socket access, and push sanitized state; return False if revoked."""
    game = GAMES.get(game_id)
    if game is None:
        return False
    await turn_service.tick_timer(game)
    game = GAMES.get(game_id)
    summary = GAME_SUMMARIES.get(game_id)
    if game is None or not manager.socket_has_access(game_id, websocket, summary):
        manager.disconnect_game(game_id, websocket)
        with contextlib.suppress(Exception):
            await websocket.close(code=CLOSE_FORBIDDEN)
        return False
    current_power = viewer_power_for(game_id, current_user, requested, summary=summary)
    await websocket.send_json(
        build_game_update_payload(game_id, game, summary, current_power, viewer_ids)
    )
    return True


async def receive_socket_identity(websocket: WebSocket) -> tuple[AuthUser | None, str | None]:
    """
    Read who is on an accepted game socket, and the passcode they offer.

    Browsers cannot put an Authorization header on a WebSocket, and a token or passcode in the URL
    would end up in request logs, so the client sends `{"type": "auth", "token": ..., "passcode":
    ...}` as its first message (it asks for this with `?handshake=1`). Either may be absent. A
    missing, late or invalid token means signed out, and no first message means no passcode.
    """
    try:
        data = await asyncio.wait_for(websocket.receive_json(), timeout=SOCKET_AUTH_TIMEOUT_SECONDS)
    except (TimeoutError, ValueError, KeyError, WebSocketDisconnect):
        return None, None
    if not isinstance(data, dict) or data.get("type") != "auth":
        return None, None
    passcode = data.get("passcode")
    passcode = passcode if isinstance(passcode, str) else None
    if not data.get("token"):
        return None, passcode
    credentials = HTTPAuthorizationCredentials(scheme="Bearer", credentials=str(data["token"]))
    try:
        return await get_current_user(credentials), passcode
    except HTTPException:
        return None, passcode


@router.websocket("/ws/games/{game_id}")
async def ws_game_endpoint(
    websocket: WebSocket,
    game_id: str,
    power: str | None = Query(default=None),
    handshake: bool = Query(default=False),
):
    ip = client_address(websocket)
    if not WS_CONNECTION_TRACKER.try_acquire(ip):
        await websocket.close(code=CLOSE_TRY_AGAIN_LATER)
        return
    try:
        try:
            await ensure_game_loaded(game_id)
        except (SupabaseUnavailable, HTTPException):
            await websocket.close(code=1013)
            return

        if game_id not in GAMES:
            await websocket.close(code=CLOSE_NOT_FOUND)
            return

        await websocket.accept()
        current_user, passcode = (
            await receive_socket_identity(websocket) if handshake else (None, None)
        )

        requested: PowerId | None = None
        if power:
            try:
                cand = validate_power_id(power)
                if cand in get_topology(GAMES[game_id].map_id).power_set:
                    requested = cand
            except ValueError:
                pass
        power_enum = viewer_power_for(game_id, current_user, requested)

        if game_id in PRIVATE_SANDBOXES:
            match_id, seat_power = PRIVATE_SANDBOXES[game_id]
            if not caller_holds_seat(GAME_SUMMARIES.get(match_id), seat_power, current_user):
                await websocket.close(code=CLOSE_FORBIDDEN)
                return

        if lacks_summary(game_id):
            await websocket.close(code=CLOSE_FORBIDDEN)
            return

        summary = GAME_SUMMARIES.get(game_id)
        if summary and summary.is_sandbox and not caller_owns_saved_sandbox(summary, current_user):
            await websocket.close(code=CLOSE_FORBIDDEN)
            return
        passcode_verified = False
        if summary and summary.has_passcode and is_multiplayer_match(game_id):
            if has_active_host_ban(summary, current_user):
                await websocket.close(code=CLOSE_FORBIDDEN)
                return
            if power_enum is None and not seated_or_host(summary, current_user):
                try:
                    allowed = check_passcode(game_id, passcode, ip)
                except PasscodeRateLimited:
                    await websocket.close(code=CLOSE_TOO_MANY_PASSCODES)
                    return
                if not allowed:
                    await websocket.close(code=CLOSE_FORBIDDEN)
                    return
                passcode_verified = True

        viewer_ids = viewer_ack_ids(current_user)
        manager.register_game(
            game_id,
            websocket,
            power=power_enum,
            viewer_ids=viewer_ids,
            current_user=current_user,
            requested_power=requested,
            dynamic_seat=True,
            passcode_verified=passcode_verified,
        )
        sync_summary(game_id)
        try:
            if not await _push_game_snapshot(
                game_id, websocket, current_user, requested, viewer_ids
            ):
                return
            last_refresh_at: float | None = None
            msg_limiter = SocketMessageRateLimiter()
            while True:
                try:
                    data = await asyncio.wait_for(
                        websocket.receive_json(), timeout=WS_IDLE_TIMEOUT_SECONDS
                    )
                except TimeoutError:
                    await websocket.close(code=1001)
                    return
                if not msg_limiter.allow():
                    await websocket.close(code=1008)
                    return
                if isinstance(data, dict):
                    msg_type = data.get("type")
                    if msg_type == "ping":
                        await websocket.send_json({"type": "pong"})
                    elif msg_type == "refresh":
                        if not manager.socket_has_access(
                            game_id, websocket, GAME_SUMMARIES.get(game_id)
                        ):
                            manager.disconnect_game(game_id, websocket)
                            with contextlib.suppress(Exception):
                                await websocket.close(code=CLOSE_FORBIDDEN)
                            return
                        now = time.monotonic()
                        if (
                            last_refresh_at is not None
                            and now - last_refresh_at < REFRESH_COOLDOWN_SECONDS
                        ):
                            continue
                        last_refresh_at = now
                        if game_id in GAMES and not await _push_game_snapshot(
                            game_id, websocket, current_user, requested, viewer_ids
                        ):
                            return
        except WebSocketDisconnect:
            manager.disconnect_game(game_id, websocket)
        except Exception:
            # A socket that closed is routine (above). Anything else is a bug the client would only
            # see as updates that stop, so it is logged with its traceback.
            logger.exception("Game socket for '%s' failed unexpectedly.", game_id)
            manager.disconnect_game(game_id, websocket)
            with contextlib.suppress(Exception):
                await websocket.close(code=1011)
    finally:
        manager.disconnect_game(game_id, websocket)
        WS_CONNECTION_TRACKER.release(ip)


@router.websocket("/ws/lobby")
async def ws_lobby_endpoint(websocket: WebSocket):
    ip = client_address(websocket)
    if not WS_CONNECTION_TRACKER.try_acquire(ip):
        await websocket.close(code=CLOSE_TRY_AGAIN_LATER)
        return
    try:
        await manager.connect_lobby(websocket)
        try:
            await websocket.send_json(build_lobby_update_payload(use_cache=True))
            last_refresh_at: float | None = None
            msg_limiter = SocketMessageRateLimiter()
            while True:
                try:
                    data = await asyncio.wait_for(
                        websocket.receive_json(), timeout=WS_IDLE_TIMEOUT_SECONDS
                    )
                except TimeoutError:
                    await websocket.close(code=1001)
                    return
                if not msg_limiter.allow():
                    await websocket.close(code=1008)
                    return
                if isinstance(data, dict):
                    msg_type = data.get("type")
                    if msg_type == "ping":
                        await websocket.send_json({"type": "pong"})
                    elif msg_type == "refresh":
                        now = time.monotonic()
                        if (
                            last_refresh_at is not None
                            and now - last_refresh_at < REFRESH_COOLDOWN_SECONDS
                        ):
                            continue
                        last_refresh_at = now
                        await websocket.send_json(build_lobby_update_payload(use_cache=True))
        except WebSocketDisconnect:
            manager.disconnect_lobby(websocket)
        except Exception:
            logger.exception("Lobby socket failed unexpectedly.")
            manager.disconnect_lobby(websocket)
            with contextlib.suppress(Exception):
                await websocket.close(code=1011)
    finally:
        manager.disconnect_lobby(websocket)
        WS_CONNECTION_TRACKER.release(ip)
