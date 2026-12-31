import asyncio
import logging
import time
from collections import defaultdict
from collections.abc import Collection
from dataclasses import dataclass

from domain.board import PowerId
from domain.game_state import GameState, MultiplayerGameSummary
from domain.ids import DELETED_ACCOUNT_ID
from domain.press import PressMessage
from fastapi import WebSocket
from security.auth import DELETED_ACCOUNT_IDS, AuthUser
from security.press import can_read, spectator_view, view_of
from security.secrecy import (
    caller_holds_seat,
    caller_owns_saved_sandbox,
    has_active_host_ban,
    sanitize_admin_log,
    sanitize_game_state_for_viewer,
    sanitize_summary_for_viewer,
    seated_or_host,
    viewer_power_for,
)
from starlette.websockets import WebSocketDisconnect
from storage.capacity import set_active_connection_check
from storage.lobby import public_summaries
from storage.store import (
    GAME_SUMMARIES,
    GAMES,
    PRIVATE_SANDBOXES,
    is_multiplayer_match,
    lacks_summary,
    sync_summary,
)

logger = logging.getLogger("diplomacy.ws")

# A client that takes longer than this to accept a message is treated as gone. Sends run
# concurrently, so one stalled socket delays nobody else past this.
SEND_TIMEOUT_SECONDS = 5.0
# Close code sent when a socket is rejected or revoked (no access / deleted account).
# Keep in sync with `useDiplomacyWebSocket`.
CLOSE_FORBIDDEN = 4403


async def send_or_report(ws: WebSocket, payload: dict) -> bool:
    """Send `payload`, answering False when the socket is gone or too slow to keep.

    A socket that closed is routine and logged quietly. A timeout, or any other failure, is not,
    so it is logged: silence there would hide a bug as a client that never gets updates.
    """
    try:
        await asyncio.wait_for(ws.send_json(payload), timeout=SEND_TIMEOUT_SECONDS)
        return True
    except WebSocketDisconnect:
        logger.debug("Socket closed before a broadcast reached it.")
    except RuntimeError as ex:
        # Starlette raises this for a send on a socket that has already closed.
        logger.debug("Socket no longer accepts sends: %s", ex)
    except TimeoutError:
        logger.warning(
            "Dropping a socket that did not accept a send within %ss.", SEND_TIMEOUT_SECONDS
        )
    except Exception:
        logger.warning("Dropping a socket after an unexpected send error.", exc_info=True)
    return False


async def send_to_all(sends: list[tuple[WebSocket, dict]]) -> list[WebSocket]:
    """Send every (socket, payload) at once and return the sockets that failed."""
    results = await asyncio.gather(*(send_or_report(ws, payload) for ws, payload in sends))
    return [ws for (ws, _), ok in zip(sends, results, strict=True) if not ok]


def build_game_update_payload(
    game_id: str,
    state: GameState,
    summary: MultiplayerGameSummary | None,
    power: PowerId | None,
    viewer_ids: Collection[str] = (),
    *,
    summary_json: dict | None = None,
    use_summary_json: bool = False,
) -> dict:
    """Build a per-viewer `game_update` WebSocket payload with sanitized state and summary."""
    rendered_summary = (
        summary_json
        if use_summary_json
        else (
            sanitize_summary_for_viewer(summary, viewer_ids=viewer_ids).model_dump(mode="json")
            if summary
            else None
        )
    )
    return {
        "type": "game_update",
        "game_id": game_id,
        "state": sanitize_game_state_for_viewer(state, power, viewer_ids).model_dump(mode="json"),
        "summary": rendered_summary,
    }


LOBBY_PAYLOAD_TTL_SECONDS = 2.0
_lobby_payload_cache: tuple[float, dict] | None = None


def invalidate_lobby_payload_cache() -> None:
    """Drop the cached `lobby_update` snapshot so the next read rebuilds it."""
    global _lobby_payload_cache
    _lobby_payload_cache = None


def build_lobby_update_payload(*, use_cache: bool = False) -> dict:
    """Sync summaries and build the public `lobby_update` WebSocket payload."""
    global _lobby_payload_cache
    now = time.monotonic()
    if (
        use_cache
        and _lobby_payload_cache is not None
        and now - _lobby_payload_cache[0] < LOBBY_PAYLOAD_TTL_SECONDS
    ):
        return _lobby_payload_cache[1]
    for gid in list(GAME_SUMMARIES.keys()):
        sync_summary(gid)
    payload = {
        "type": "lobby_update",
        # One payload goes to every socket, so it holds public matches only.
        "games": [
            sanitize_summary_for_viewer(s, viewer_ids=()).model_dump(mode="json")
            for s in public_summaries()
        ],
    }
    _lobby_payload_cache = (now, payload)
    return payload


@dataclass(slots=True)
class _SocketBinding:
    current_user: AuthUser | None = None
    requested_power: PowerId | None = None
    passcode_verified: bool = False


class ConnectionManager:
    """Manages active WebSocket connections for game rooms and lobby."""

    def __init__(self) -> None:
        self.game_connections: dict[str, dict[WebSocket, PowerId | None]] = defaultdict(dict)
        self.lobby_connections: set[WebSocket] = set()
        # Who each game socket is, as the admin-log tokens it may be shown (`viewer_ack_ids`).
        self.socket_viewers: dict[WebSocket, tuple[str, ...]] = {}
        self.socket_bindings: dict[WebSocket, _SocketBinding] = {}

    def register_game(
        self,
        game_id: str,
        websocket: WebSocket,
        power: PowerId | None = None,
        viewer_ids: tuple[str, ...] = (),
        *,
        current_user: AuthUser | None = None,
        requested_power: PowerId | None = None,
        dynamic_seat: bool = False,
        passcode_verified: bool = False,
    ) -> None:
        """Add a socket that has already been accepted."""
        self.game_connections[game_id][websocket] = power
        self.socket_viewers[websocket] = viewer_ids
        if dynamic_seat:
            self.socket_bindings[websocket] = _SocketBinding(
                current_user=current_user,
                requested_power=requested_power,
                passcode_verified=passcode_verified,
            )

    def socket_has_access(
        self,
        game_id: str,
        ws: WebSocket,
        summary: MultiplayerGameSummary | None = None,
    ) -> bool:
        """Return False when an open game socket's user was deleted or lost access."""
        binding = self.socket_bindings.get(ws)
        if binding is None:
            return True
        user = binding.current_user
        if user and (user.user_id in DELETED_ACCOUNT_IDS or user.user_id == DELETED_ACCOUNT_ID):
            return False
        if game_id in PRIVATE_SANDBOXES:
            match_id, seat_power = PRIVATE_SANDBOXES[game_id]
            return caller_holds_seat(GAME_SUMMARIES.get(match_id), seat_power, user)
        if lacks_summary(game_id):
            return False
        resolved_summary = summary if summary is not None else GAME_SUMMARIES.get(game_id)
        if game_id not in GAMES and resolved_summary is None:
            return False
        if resolved_summary and resolved_summary.is_sandbox:
            return caller_owns_saved_sandbox(resolved_summary, user)
        if resolved_summary and resolved_summary.has_passcode and is_multiplayer_match(game_id):
            if has_active_host_ban(resolved_summary, user):
                return False
            if not binding.passcode_verified and not seated_or_host(resolved_summary, user):
                return False
        return True

    async def close_game_sockets(self, game_id: str, code: int = CLOSE_FORBIDDEN) -> None:
        """Disconnect and close every open game socket connected to `game_id`."""
        await self.close_revoked(game_id, list(self.game_connections.get(game_id, ())), code=code)

    async def close_revoked(
        self, game_id: str, sockets: Collection[WebSocket], code: int = CLOSE_FORBIDDEN
    ) -> None:
        """Disconnect and close revoked game sockets with `code`."""
        for ws in sockets:
            self.disconnect_game(game_id, ws)
        if sockets:
            await asyncio.gather(*(self._safe_close(ws, code) for ws in sockets))

    async def close_user_sockets(self, user_id: str, code: int = CLOSE_FORBIDDEN) -> None:
        """Disconnect and close every open game socket belonging to `user_id`."""
        targets: list[tuple[str, WebSocket]] = []
        for game_id, connections in list(self.game_connections.items()):
            for ws in list(connections):
                binding = self.socket_bindings.get(ws)
                user = binding.current_user if binding else None
                if user and user.user_id == user_id:
                    targets.append((game_id, ws))
        for game_id, ws in targets:
            self.disconnect_game(game_id, ws)
        if targets:
            await asyncio.gather(*(self._safe_close(ws, code) for _, ws in targets))

    @staticmethod
    async def _safe_close(ws: WebSocket, code: int) -> None:
        try:
            await ws.close(code=code)
        except Exception:
            logger.debug("Socket already closed while revoking access.")

    def disconnect_game(self, game_id: str, websocket: WebSocket) -> None:
        self.game_connections[game_id].pop(websocket, None)
        self.socket_viewers.pop(websocket, None)
        self.socket_bindings.pop(websocket, None)
        if not self.game_connections[game_id]:
            self.game_connections.pop(game_id, None)

    def _resolve_socket_power(
        self,
        game_id: str,
        ws: WebSocket,
        fallback_power: PowerId | None,
        summary: MultiplayerGameSummary | None = None,
    ) -> PowerId | None:
        binding = self.socket_bindings.get(ws)
        if binding is None:
            return fallback_power
        resolved = viewer_power_for(
            game_id, binding.current_user, binding.requested_power, summary=summary
        )
        if game_id in self.game_connections and ws in self.game_connections[game_id]:
            self.game_connections[game_id][ws] = resolved
        return resolved

    async def connect_lobby(self, websocket: WebSocket) -> None:
        await websocket.accept()
        self.lobby_connections.add(websocket)

    def disconnect_lobby(self, websocket: WebSocket) -> None:
        self.lobby_connections.discard(websocket)

    def has_game_connections(self, game_id: str) -> bool:
        return bool(self.game_connections.get(game_id))

    def _resolve_active_sockets(
        self,
        game_id: str,
        summary: MultiplayerGameSummary | None,
    ) -> tuple[list[tuple[WebSocket, PowerId | None]], list[WebSocket]]:
        connections = self.game_connections.get(game_id)
        if not connections:
            return [], []
        active: list[tuple[WebSocket, PowerId | None]] = []
        revoked: list[WebSocket] = []
        for ws, cached_power in list(connections.items()):
            if not self.socket_has_access(game_id, ws, summary=summary):
                revoked.append(ws)
                continue
            active.append(
                (ws, self._resolve_socket_power(game_id, ws, cached_power, summary=summary))
            )
        return active, revoked

    async def _flush_game_sends(
        self,
        game_id: str,
        sends: list[tuple[WebSocket, dict]],
        revoked: list[WebSocket],
    ) -> None:
        if revoked:
            await self.close_revoked(game_id, revoked)
        if not sends:
            return
        for ws in await send_to_all(sends):
            self.disconnect_game(game_id, ws)

    async def broadcast_game(
        self,
        game_id: str,
        state: GameState | None = None,
        summary: MultiplayerGameSummary | None = None,
    ) -> None:
        if not self.game_connections.get(game_id):
            return

        if state is None and game_id in GAMES:
            state = GAMES[game_id]
        if summary is None and game_id in GAME_SUMMARIES:
            summary = GAME_SUMMARIES[game_id]
        if state is None:
            return

        # Masking a state runs the adjudicator, so it is built once per viewing power (there are
        # at most eight, though many sockets may share one), not once per socket.
        # Built for nobody in particular: it names no account. A signed-in socket gets its own
        # copy below, which keeps that player's own ids.
        summary_json = (
            sanitize_summary_for_viewer(summary, viewer_ids=()).model_dump(mode="json")
            if summary
            else None
        )
        active, revoked = self._resolve_active_sockets(game_id, summary)
        payload_by_power: dict[PowerId | None, dict] = {}
        payload_by_viewer: dict[tuple[PowerId | None, tuple[str, ...]], dict] = {}
        sends: list[tuple[WebSocket, dict]] = []
        for ws, ws_power in active:
            if ws_power not in payload_by_power:
                payload_by_power[ws_power] = build_game_update_payload(
                    game_id,
                    state,
                    summary,
                    ws_power,
                    (),
                    summary_json=summary_json,
                    use_summary_json=True,
                )
            payload = payload_by_power[ws_power]
            # The admin log and the summary differ between sockets of one power: each keeps the
            # viewer's own ids. Players with an account are the only ones with any.
            viewer_ids = self.socket_viewers.get(ws, ())
            if viewer_ids:
                key = (ws_power, viewer_ids)
                if key not in payload_by_viewer:
                    viewer_payload = {**payload}
                    if state.admin_log:
                        log = sanitize_admin_log(state, viewer_ids)
                        viewer_payload["state"] = {
                            **payload["state"],
                            "admin_log": [entry.model_dump(mode="json") for entry in log],
                        }
                    if summary:
                        viewer_payload["summary"] = sanitize_summary_for_viewer(
                            summary, viewer_ids=viewer_ids
                        ).model_dump(mode="json")
                    payload_by_viewer[key] = viewer_payload
                payload = payload_by_viewer[key]
            sends.append((ws, payload))

        await self._flush_game_sends(game_id, sends, revoked)

    async def broadcast_press(self, game_id: str, message: PressMessage) -> None:
        """Send a new press message to each seated player's socket that may read it, as that
        player may see it. A socket with no seat (a spectator) is sent public messages alone, as
        a spectator may see them, with `power` null."""
        if not self.game_connections.get(game_id):
            return

        summary = GAME_SUMMARIES.get(game_id)
        active, revoked = self._resolve_active_sockets(game_id, summary)
        sends: list[tuple[WebSocket, dict]] = []
        for ws, ws_power in active:
            if ws_power is None:
                # The waiting room's chat is for its seated players until the game starts.
                if message.recipients or message.waiting_room:
                    continue
                view = spectator_view(message)
            elif can_read(message, ws_power):
                view = view_of(message, ws_power)
            else:
                continue
            sends.append(
                (
                    ws,
                    {
                        "type": "press",
                        "game_id": game_id,
                        "power": ws_power if ws_power else None,
                        "messages": [view.model_dump(mode="json")],
                    },
                )
            )

        await self._flush_game_sends(game_id, sends, revoked)

    async def broadcast_press_read(
        self, game_id: str, power: PowerId, last_read: dict[str, int]
    ) -> None:
        """Push updated read cursors strictly to open sockets holding `power`'s seat."""
        if not self.game_connections.get(game_id):
            return

        payload = {
            "type": "press_read",
            "game_id": game_id,
            "power": power,
            "last_read": dict(last_read),
        }
        summary = GAME_SUMMARIES.get(game_id)
        active, revoked = self._resolve_active_sockets(game_id, summary)
        sends = [(ws, payload) for ws, ws_power in active if ws_power == power]
        await self._flush_game_sends(game_id, sends, revoked)

    async def notify_accounts(self, user_ids: Collection[str]) -> None:
        """Tell these accounts' open game sockets that their notices changed (#683).

        The message carries nothing but its type: the client fetches its own count over HTTP,
        signed in, so a socket never learns about another account's notices. Lobby sockets are
        anonymous and refetch on every `lobby_update` instead.
        """
        wanted = set(user_ids) - DELETED_ACCOUNT_IDS
        if not wanted:
            return
        payload = {"type": "notifications_changed"}
        sends: list[tuple[WebSocket, dict]] = []
        owners: dict[WebSocket, str] = {}
        for game_id, connections in list(self.game_connections.items()):
            for ws in list(connections):
                binding = self.socket_bindings.get(ws)
                user = binding.current_user if binding else None
                if user and user.is_authenticated and user.user_id in wanted:
                    sends.append((ws, payload))
                    owners[ws] = game_id
        for ws in await send_to_all(sends):
            self.disconnect_game(owners[ws], ws)

    async def broadcast_lobby(self) -> None:
        invalidate_lobby_payload_cache()
        if not self.lobby_connections:
            return

        payload = build_lobby_update_payload()
        sends = [(ws, payload) for ws in list(self.lobby_connections)]
        for ws in await send_to_all(sends):
            self.disconnect_lobby(ws)


manager = ConnectionManager()
set_active_connection_check(manager.has_game_connections)


async def broadcast_game_update(
    game_id: str,
    state: GameState | None = None,
    summary: MultiplayerGameSummary | None = None,
) -> None:
    sync_summary(game_id)
    await manager.broadcast_game(game_id, state=state, summary=summary)


async def broadcast_lobby_update() -> None:
    await manager.broadcast_lobby()
