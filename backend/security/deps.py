"""Composable FastAPI auth dependencies and match/seat/host access contexts."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass

from domain.board import PowerId
from domain.game_state import GameState, MultiplayerGameSummary
from fastapi import Depends, HTTPException, status
from runtime_mode import guest_seats_allowed
from security.auth import AuthUser, get_current_user
from security.creator import is_creator
from security.secrecy import (
    _missing_summary_error,
    require_view_access,
    resolve_seat_user,
    sanitize_game_state_for_viewer,
    sanitize_summary_for_viewer,
    verify_admin_access,
    verify_power_authorization,
    viewer_power_for,
)
from storage.store import (
    GAME_SUMMARIES,
    GAMES,
    adjudication_lock,
    is_multiplayer_match,
    lacks_summary,
    resolve_game,
)
from storage.supabase_codec import is_valid_uuid
from storage.supabase_http import is_persistence_enabled


def _require_live_game(gid: str) -> GameState:
    live_game = GAMES.get(gid)
    if live_game is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Game '{gid}' not found.",
        )
    return live_game


def reject_sandbox_action(current_user: AuthUser | None, detail: str) -> None:
    """Fail with 401 for unauthenticated hosted callers before exposing sandbox/live-match 409."""
    if current_user is None and not guest_seats_allowed():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )
    raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=detail)


@asynccontextmanager
async def locked_live_game(gid: str) -> AsyncIterator[GameState]:
    """Acquire `adjudication_lock(gid)` and re-fetch live `GameState` (404 if deleted)."""
    async with adjudication_lock(gid):
        yield _require_live_game(gid)


@asynccontextmanager
async def locked_live_game_with_summary(
    gid: str,
) -> AsyncIterator[tuple[GameState, MultiplayerGameSummary]]:
    """Acquire `adjudication_lock(gid)` and re-fetch live `(GameState, Summary)` (404 if missing)."""
    async with adjudication_lock(gid):
        live_game = GAMES.get(gid)
        live_summary = GAME_SUMMARIES.get(gid)
        if live_game is None or live_summary is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Game lobby '{gid}' not found.",
            )
        yield live_game, live_summary


def require_authenticated_user(
    current_user: AuthUser | None = Depends(get_current_user),
) -> AuthUser:
    """FastAPI dependency requiring a verified signed-in caller (never None or bare 'guest')."""
    if (
        not current_user
        or not current_user.is_authenticated
        or not current_user.user_id
        or current_user.user_id == "guest"
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )
    return current_user


def require_account_user(
    user: AuthUser = Depends(require_authenticated_user),
) -> AuthUser:
    """FastAPI dependency requiring a real account (non-guest; UUID when persistence is enabled)."""
    if user.user_id.startswith("guest_"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )
    if is_persistence_enabled() and not is_valid_uuid(user.user_id):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )
    return user


@dataclass
class ViewerAccess:
    """Authorized view handle for a game, binding re-verification and sanitization to live store."""

    game: GameState
    summary: MultiplayerGameSummary | None
    user: AuthUser | None
    passcode: str | None = None
    client: str = ""
    allow_private_sandbox_owner: bool = False

    def reverify(self) -> tuple[GameState, MultiplayerGameSummary | None]:
        """Re-check live game presence and view access after an `await`."""
        gid = self.game.game_id
        live_game = _require_live_game(gid)
        _verify_viewer_access(
            gid,
            self.user,
            self.passcode,
            client=self.client,
            allow_private_sandbox_owner=self.allow_private_sandbox_owner,
        )
        live_summary = GAME_SUMMARIES.get(gid)
        self.game = live_game
        self.summary = live_summary
        return live_game, live_summary

    def viewer_power(self, requested: PowerId | None = None) -> PowerId | None:
        return viewer_power_for(
            self.game.game_id,
            self.user,
            requested,
            summary=GAME_SUMMARIES.get(self.game.game_id),
        )

    def sanitize_state(self, requested: PowerId | None = None) -> GameState:
        gid = self.game.game_id
        live_game = _require_live_game(gid)
        return sanitize_game_state_for_viewer(
            live_game,
            self.viewer_power(requested),
        )

    def sanitize_summary(self, *, keep_board: bool = False) -> MultiplayerGameSummary | None:
        summary = GAME_SUMMARIES.get(self.game.game_id)
        return sanitize_summary_for_viewer(summary, keep_board=keep_board) if summary else None


def _verify_viewer_access(
    gid: str,
    current_user: AuthUser | None,
    passcode: str | None,
    *,
    client: str,
    allow_private_sandbox_owner: bool,
) -> None:
    if allow_private_sandbox_owner:
        from security.sandbox_access import require_saved_sandbox_owner
        from storage.store import PRIVATE_SANDBOXES

        if gid in PRIVATE_SANDBOXES:
            require_saved_sandbox_owner(gid, current_user)
            return
    require_view_access(gid, current_user, passcode, client=client)


async def require_game_viewer(
    game_id: str,
    current_user: AuthUser | None,
    passcode: str | None,
    *,
    client: str,
    allow_private_sandbox_owner: bool = False,
) -> ViewerAccess:
    """Resolve `game_id` and enforce view access (passcode + strict host ban) before state checks."""
    game = await resolve_game(game_id)
    gid = game.game_id
    _verify_viewer_access(
        gid,
        current_user,
        passcode,
        client=client,
        allow_private_sandbox_owner=allow_private_sandbox_owner,
    )
    return ViewerAccess(
        game=game,
        summary=GAME_SUMMARIES.get(gid),
        user=current_user,
        passcode=passcode,
        client=client,
        allow_private_sandbox_owner=allow_private_sandbox_owner,
    )


@dataclass
class SeatAccess:
    """Authorized seat handle supporting locked post-await re-verification and sanitization."""

    game: GameState
    summary: MultiplayerGameSummary | None
    power: PowerId
    user: AuthUser | None
    allow_sandbox: bool = True
    sandbox_error_detail: str = "This action is only available in multiplayer matches."

    def reverify(self) -> tuple[GameState, MultiplayerGameSummary | None]:
        """Re-check live game existence and seat ownership after an `await` or inside the lock."""
        gid = self.game.game_id
        live_game = _require_live_game(gid)
        live_summary = GAME_SUMMARIES.get(gid)
        _verify_seat(
            gid,
            self.power,
            self.user,
            allow_sandbox=self.allow_sandbox,
            sandbox_error_detail=self.sandbox_error_detail,
        )
        self.game = live_game
        self.summary = live_summary
        return live_game, live_summary

    @asynccontextmanager
    async def locked(self) -> AsyncIterator[tuple[GameState, MultiplayerGameSummary | None]]:
        """Acquire `adjudication_lock` and re-verify live game presence and seat ownership."""
        async with adjudication_lock(self.game.game_id):
            yield self.reverify()

    def sanitize_state(self) -> GameState:
        gid = self.game.game_id
        live_game = _require_live_game(gid)
        return sanitize_game_state_for_viewer(
            live_game,
            viewer_power_for(gid, self.user, self.power, summary=GAME_SUMMARIES.get(gid)),
        )


def _verify_seat(
    gid: str,
    power: PowerId,
    current_user: AuthUser | None,
    *,
    allow_sandbox: bool,
    sandbox_error_detail: str,
) -> None:
    if not is_multiplayer_match(gid):
        if not allow_sandbox:
            reject_sandbox_action(current_user, sandbox_error_detail)
        return
    verify_power_authorization(gid, power, current_user)


async def require_seat_access(
    game_id: str,
    power: PowerId,
    current_user: AuthUser | None,
    *,
    allow_sandbox: bool = True,
    sandbox_error_detail: str = "This action is only available in multiplayer matches.",
) -> SeatAccess:
    """Resolve `game_id` and enforce seat ownership consistently (401 hosted anon, 403 wrong seat)."""
    game = await resolve_game(game_id)
    gid = game.game_id
    summary = GAME_SUMMARIES.get(gid)
    _verify_seat(
        gid,
        power,
        current_user,
        allow_sandbox=allow_sandbox,
        sandbox_error_detail=sandbox_error_detail,
    )
    return SeatAccess(
        game=game,
        summary=summary,
        power=power,
        user=current_user,
        allow_sandbox=allow_sandbox,
        sandbox_error_detail=sandbox_error_detail,
    )


@dataclass
class HostAccess:
    """Authorized host/admin handle supporting locked post-await re-verification."""

    game: GameState
    summary: MultiplayerGameSummary | None
    user: AuthUser | None
    caller_id: str
    guest_user_id: str | None = None
    allow_sandbox: bool = True
    allow_guest_host: bool = False
    sandbox_error_detail: str = "Only multiplayer matches support this host control."

    def reverify(self) -> tuple[GameState, MultiplayerGameSummary | None]:
        """Re-check live game existence and host authority after an `await` or inside the lock."""
        gid = self.game.game_id
        live_game = _require_live_game(gid)
        live_summary = GAME_SUMMARIES.get(gid)
        caller_id = _verify_host(
            gid,
            live_summary,
            self.user,
            guest_user_id=self.guest_user_id,
            allow_sandbox=self.allow_sandbox,
            allow_guest_host=self.allow_guest_host,
            sandbox_error_detail=self.sandbox_error_detail,
        )
        self.game = live_game
        self.summary = live_summary
        self.caller_id = caller_id
        return live_game, live_summary

    @asynccontextmanager
    async def locked(self) -> AsyncIterator[tuple[GameState, MultiplayerGameSummary | None]]:
        """Acquire `adjudication_lock` and re-verify live game presence and host authority."""
        async with adjudication_lock(self.game.game_id):
            yield self.reverify()

    @asynccontextmanager
    async def locked_with_summary(self) -> AsyncIterator[tuple[GameState, MultiplayerGameSummary]]:
        """Acquire `adjudication_lock`, re-verify host authority, and guarantee a live summary."""
        async with adjudication_lock(self.game.game_id):
            live_game, live_summary = self.reverify()
            if live_summary is None:
                raise _missing_summary_error(live_game.game_id)
            yield live_game, live_summary

    def sanitize_state(self) -> GameState:
        gid = self.game.game_id
        live_game = _require_live_game(gid)
        return sanitize_game_state_for_viewer(
            live_game,
            viewer_power_for(gid, self.user, summary=GAME_SUMMARIES.get(gid)),
        )


def _verify_host(
    gid: str,
    summary: MultiplayerGameSummary | None,
    current_user: AuthUser | None,
    *,
    guest_user_id: str | None,
    allow_sandbox: bool,
    allow_guest_host: bool,
    sandbox_error_detail: str,
) -> str:
    if lacks_summary(gid):
        raise _missing_summary_error(gid)
    if not summary or summary.is_sandbox:
        if not allow_sandbox:
            reject_sandbox_action(current_user, sandbox_error_detail)
        return current_user.user_id if current_user else (guest_user_id or "guest")
    if allow_guest_host:
        caller = resolve_seat_user(current_user, guest_user_id)
        if not is_creator(summary, caller):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only the host can do this.",
            )
        return caller
    verify_admin_access(gid, current_user)
    return current_user.user_id if current_user else "guest"


async def require_host_access(
    game_id: str,
    current_user: AuthUser | None,
    *,
    guest_user_id: str | None = None,
    allow_sandbox: bool = True,
    allow_guest_host: bool = False,
    sandbox_error_detail: str = "Only multiplayer matches support this host control.",
) -> HostAccess:
    """Resolve `game_id` and enforce host/creator access before sandbox or lifecycle 409 checks."""
    game = await resolve_game(game_id)
    gid = game.game_id
    summary = GAME_SUMMARIES.get(gid)
    caller_id = _verify_host(
        gid,
        summary,
        current_user,
        guest_user_id=guest_user_id,
        allow_sandbox=allow_sandbox,
        allow_guest_host=allow_guest_host,
        sandbox_error_detail=sandbox_error_detail,
    )
    return HostAccess(
        game=game,
        summary=summary,
        user=current_user,
        caller_id=caller_id,
        guest_user_id=guest_user_id,
        allow_sandbox=allow_sandbox,
        allow_guest_host=allow_guest_host,
        sandbox_error_detail=sandbox_error_detail,
    )
