"""Matches as a whole: the lobby list, creating, loading, deleting, and saving sandboxes."""

import asyncio
import time
from datetime import UTC, datetime

from api.game_guards import require_can_delete_game
from api.match_ids import new_match_id
from api.saved_sandbox_helpers import file_saved_sandbox, fresh_sandbox_board, new_saved_sandbox_id
from api.solo_sandbox_helpers import collect_export_history, create_or_resume_solo_sandbox
from domain.game_state import GameParticipant, MultiplayerGameSummary
from domain.ids import DEFAULT_MAP_ID
from domain.requests import (
    CreateGameRequest,
    GameBootstrapResponse,
    NewSandboxRequest,
    SaveSandboxRequest,
)
from engine.order_utils import (
    refresh_diagnostics_and_simulation,
)
from engine.topology.registry import get_topology
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from runtime_mode import guest_seats_allowed
from security.auth import AuthUser, get_current_user
from security.passcode import client_address, require_passcode
from security.secrecy import (
    redact_private_summary,
    require_view_access,
    resolve_seat_user,
    sanitize_game_state_for_viewer,
    sanitize_summary_for_viewer,
    viewer_power_for,
)
from services import game_setup, turn_service
from services.waiting_room import PREGAME
from storage import supabase
from storage.lobby import public_summaries
from storage.phases import set_loaded_phase_state
from storage.profiles import (
    collect_summary_user_ids,
    ensure_profile_loaded,
    ensure_profiles_loaded,
    resolve_display_name,
)
from storage.store import (
    GAME_PASSCODES,
    GAME_SUMMARIES,
    GAMES,
    SANDBOX_CHECKPOINTS,
    cache_loaded_game,
    check_game_capacity,
    delete_game_everywhere,
    evict_game,
    has_unsaved_work,
    hydrate_summary_profiles,
    lacks_summary,
    load_saved_game,
    persist_game,
    resolve_game,
    sync_summary,
)
from storage.supabase import SupabaseUnavailable
from storage.supabase_codec import is_lobby_hidden
from ws.connection_manager import (
    broadcast_lobby_update,
    manager,
)

router = APIRouter(tags=["Lobby & Match Management"])


_LOBBY_TTL_SECONDS = 20.0
_LOBBY_REFRESHED_AT: float = 0.0


_LOBBY_SYNC: tuple[asyncio.AbstractEventLoop, "asyncio.Task[None]"] | None = None


def mark_lobby_refreshed() -> None:
    """Record that the in-memory lobby was just synchronized with Supabase."""
    global _LOBBY_REFRESHED_AT
    _LOBBY_REFRESHED_AT = time.monotonic()


def reset_lobby_cache() -> None:
    """Reset the lobby TTL and in-flight sync state (used in tests)."""
    global _LOBBY_REFRESHED_AT, _LOBBY_SYNC
    _LOBBY_REFRESHED_AT = 0.0
    _LOBBY_SYNC = None


async def sync_lobby_with_db(force: bool = False) -> None:
    """Bring the lobby up to date with Supabase, serving from memory within `_LOBBY_TTL_SECONDS`.

    Requests arriving within the TTL window are served directly from `GAME_SUMMARIES` without
    querying Supabase. When a refresh is due, concurrent callers wait for the single in-flight read
    rather than starting their own.
    """
    global _LOBBY_SYNC
    if (
        not force
        and _LOBBY_REFRESHED_AT > 0.0
        and (time.monotonic() - _LOBBY_REFRESHED_AT) < _LOBBY_TTL_SECONDS
    ):
        return
    loop = asyncio.get_running_loop()
    if _LOBBY_SYNC is None or _LOBBY_SYNC[0] is not loop or _LOBBY_SYNC[1].done():
        _LOBBY_SYNC = (loop, asyncio.ensure_future(_sync_lobby_once()))
    # Shielded, so a caller that gives up does not cancel the read the others are waiting on.
    await asyncio.shield(_LOBBY_SYNC[1])


async def _sync_lobby_once() -> None:
    global _LOBBY_REFRESHED_AT
    # Only a game this process already knew of before the read can be called deleted by it. One
    # created and saved while the read was in flight is missing from the rows through no fault of
    # its own, and by the time the read returns it is no longer "unsaved" either.
    known_at_read = set(GAME_SUMMARIES)
    unsaved_at_read = {gid for gid in known_at_read if has_unsaved_work(gid)}
    try:
        db_summaries = await supabase.load_all_summaries_from_db()
    except SupabaseUnavailable:
        return

    try:
        await ensure_profiles_loaded(collect_summary_user_ids(db_summaries.values()))
    except Exception as ex:
        supabase.logger.debug("Profile refresh skipped during lobby sync: %s", ex)

    evicted = False
    for gid in list(GAME_SUMMARIES.keys()):
        if (
            gid in known_at_read
            and gid not in db_summaries
            and gid not in unsaved_at_read
            and not has_unsaved_work(gid)
        ):
            prior = GAME_SUMMARIES.get(gid)
            evict_game(gid)
            if not is_lobby_hidden(prior):
                evicted = True

    for gid, summary in db_summaries.items():
        # None is a saved game whose summary cannot be read: withheld, not listed.
        if summary is not None and gid not in GAMES:
            existing = GAME_SUMMARIES.get(gid)
            if (
                summary.board is None
                and existing is not None
                and existing.board is not None
                and (
                    existing.season,
                    existing.year,
                    existing.phase,
                    existing.status,
                    existing.last_moved_at,
                )
                == (
                    summary.season,
                    summary.year,
                    summary.phase,
                    summary.status,
                    summary.last_moved_at,
                )
            ):
                summary.board = existing.board
            GAME_SUMMARIES[gid] = hydrate_summary_profiles(summary)

    _LOBBY_REFRESHED_AT = time.monotonic()

    if evicted:
        await manager.broadcast_lobby()


@router.get(
    "/api/games",
    response_model=list[MultiplayerGameSummary],
    summary="List Games",
)
async def list_games():
    """Public matches only. Private campaigns and sandboxes are listed to their players by
    `GET /api/games/mine`."""
    await refresh_lobby_summaries()
    return [sanitize_summary_for_viewer(s, viewer_ids=()) for s in public_summaries()]


async def refresh_lobby_summaries() -> None:
    """Bring the lobby's summaries up to date with Supabase and with the games in memory."""
    if supabase.is_persistence_enabled():
        await sync_lobby_with_db()

    for gid in list(GAME_SUMMARIES.keys()):
        sync_summary(gid)


async def _load_game_summary(game_id: str) -> MultiplayerGameSummary:
    """Load a game summary from Supabase if persistence is enabled, raising 404 if missing."""
    if supabase.is_persistence_enabled():
        known_at_read = game_id in GAME_SUMMARIES or game_id in GAMES
        unsaved_at_read = has_unsaved_work(game_id)
        try:
            loaded = await supabase.load_game_from_db(game_id)
        except SupabaseUnavailable:
            if game_id not in GAME_SUMMARIES:
                raise HTTPException(
                    status_code=503,
                    detail="Saved games are unavailable right now. Please try again shortly.",
                )
        else:
            if loaded is not None:
                cache_loaded_game(game_id, loaded)
            elif known_at_read and not unsaved_at_read and not has_unsaved_work(game_id):
                evict_game(game_id)

    sync_summary(game_id)
    summary = GAME_SUMMARIES.get(game_id)
    if not summary:
        raise HTTPException(status_code=404, detail=f"Game lobby '{game_id}' not found.")
    return summary


@router.get(
    "/api/games/{game_id}",
    response_model=MultiplayerGameSummary,
    summary="Get Game Lobby Details",
)
async def get_game_details(
    game_id: str,
    request: Request,
    x_passcode: str | None = Header(default=None),
    current_user: AuthUser | None = Depends(get_current_user),
):
    summary = await _load_game_summary(game_id)
    try:
        require_view_access(game_id, current_user, x_passcode, client=client_address(request))
    except HTTPException as ex:
        if ex.status_code != 403 or not summary.has_passcode:
            raise
        # A link to a private match still needs to know it asks for a passcode, but nothing more.
        return redact_private_summary(summary)
    return sanitize_summary_for_viewer(summary)


@router.post(
    "/api/games/{game_id}/unlock",
    response_model=MultiplayerGameSummary,
    summary="Verify Passcode and Unlock Game Summary",
)
async def unlock_game(
    game_id: str,
    request: Request,
    x_passcode: str | None = Header(default=None),
):
    """Verify the lobby passcode without bypassing for hosts or seated players."""
    summary = await _load_game_summary(game_id)
    if summary.has_passcode:
        require_passcode(game_id, x_passcode, client_address(request))
    return sanitize_summary_for_viewer(summary)


@router.delete(
    "/api/games/{game_id}",
    summary="Delete Game",
)
async def delete_game(
    game_id: str,
    user: AuthUser | None = Depends(get_current_user),
):
    summary = GAME_SUMMARIES.get(game_id)
    game = GAMES.get(game_id)
    if not summary and supabase.is_persistence_enabled():
        loaded = await load_saved_game(game_id)
        if loaded:
            summary = loaded.summary
            game = game or loaded.state

    if not summary and game_id not in GAMES:
        return {"status": "deleted", "game_id": game_id}

    if lacks_summary(game_id):
        raise HTTPException(
            status_code=403,
            detail=f"Game '{game_id}' is unavailable: its record is incomplete.",
        )

    require_can_delete_game(game_id, summary, game, user, allow_guest=guest_seats_allowed())

    if not await delete_game_everywhere(game_id):
        raise HTTPException(
            status_code=503,
            detail="Could not delete this game right now. Please try again.",
        )

    await manager.broadcast_lobby()
    return {"status": "deleted", "game_id": game_id}


@router.post(
    "/api/games",
    response_model=MultiplayerGameSummary,
    summary="Create Multiplayer Game",
)
async def create_multiplayer_game(
    req: CreateGameRequest,
    current_user: AuthUser | None = Depends(get_current_user),
):
    effective_user_id = resolve_seat_user(current_user, req.user_id)
    await ensure_profile_loaded(effective_user_id)
    check_game_capacity()
    topo = game_setup.topology_for_new_game((req.map_id or DEFAULT_MAP_ID).strip())
    game_setup.check_new_game(req, topo)

    gid = new_match_id()
    now_iso = datetime.now(UTC).isoformat()
    game_state = game_setup.new_game_state(req, gid, topo)
    display_name = resolve_display_name(effective_user_id, fallback=req.display_name)
    is_priv = bool(req.is_private)
    clean_passcode = req.passcode.strip() if req.passcode else None
    has_pw = bool(is_priv and clean_passcode)

    GAMES[gid] = game_state
    SANDBOX_CHECKPOINTS[gid] = None
    set_loaded_phase_state(gid, phase_count=0, history=[])
    if has_pw:
        GAME_PASSCODES[gid] = clean_passcode
    # The host waits in the waiting room without a seat unless the request named one.
    participants = (
        {
            req.creator_power: GameParticipant(
                user_id=effective_user_id,
                display_name=display_name,
                power=req.creator_power,
                joined_at=now_iso,
            )
        }
        if req.creator_power
        else {}
    )
    summary = MultiplayerGameSummary(
        game_id=gid,
        name=req.name.strip() or f"{topo.manifest.name} Theater",
        map_id=game_state.map_id,
        # The waiting room: nobody opens the board until the host starts the game.
        status=PREGAME,
        season=game_state.season,
        year=game_state.year,
        phase=game_state.phase,
        created_by="",
        creator_id=effective_user_id,
        created_at=now_iso,
        participants=participants,
        finalized_powers=[],
        is_sandbox=False,
        is_private=is_priv,
        has_passcode=has_pw,
        rules=game_state.rules.model_copy(deep=True),
    )
    GAME_SUMMARIES[gid] = summary
    await persist_game(gid)
    await broadcast_lobby_update()
    return sanitize_summary_for_viewer(summary)


@router.post(
    "/api/games/solo-sandbox",
    response_model=GameBootstrapResponse,
    summary="Create, Export, or Resume Personal Solo Sandbox",
)
async def create_solo_sandbox(
    request: Request,
    resume_game_id: str | None = Query(default=None),
    source_game_id: str | None = Query(default=None),
    map_id: str | None = Query(default=None),
    x_passcode: str | None = Header(default=None),
    current_user: AuthUser | None = Depends(get_current_user),
):
    return await create_or_resume_solo_sandbox(
        resume_game_id=resume_game_id,
        source_game_id=source_game_id,
        map_id=map_id,
        passcode=x_passcode,
        current_user=current_user,
        sync_lobby=sync_lobby_with_db,
        client=client_address(request),
    )


@router.post(
    "/api/games/save-sandbox",
    response_model=MultiplayerGameSummary,
    summary="Save Sandbox to Account",
)
async def save_sandbox_to_account(
    req: SaveSandboxRequest,
    request: Request,
    game_id: str = Query(),
    x_passcode: str | None = Header(default=None),
    current_user: AuthUser | None = Depends(get_current_user),
):
    check_game_capacity()
    source_game = await resolve_game(game_id)
    gid = source_game.game_id
    now_iso = datetime.now(UTC).isoformat()

    effective_user_id = resolve_seat_user(current_user, req.user_id)
    # A copy shows the board and its history, so it needs the same access as viewing the source.
    require_view_access(gid, current_user, x_passcode, client=client_address(request))
    await ensure_profile_loaded(effective_user_id)
    display_name = resolve_display_name(effective_user_id, fallback=req.display_name)

    existing_summary = GAME_SUMMARIES.get(gid)
    if existing_summary and existing_summary.is_sandbox and existing_summary.is_draft:
        chosen_name = (
            req.name.strip()
            or existing_summary.name
            or f"Saved Tactical Sandbox ({source_game.season} {source_game.year})"
        )
        existing_summary.name = chosen_name
        existing_summary.is_draft = False
        existing_summary.creator_id = effective_user_id
        existing_summary.created_by = ""
        existing_summary.participants = {
            source_game.active_power: GameParticipant(
                user_id=effective_user_id,
                display_name=display_name,
                power=source_game.active_power,
                joined_at=now_iso,
            )
        }
        sync_summary(gid)
        await persist_game(gid)
        await broadcast_lobby_update()
        return sanitize_summary_for_viewer(existing_summary)

    visible = sanitize_game_state_for_viewer(
        source_game, viewer_power_for(source_game.game_id, current_user)
    )
    cloned_state = visible.model_copy(deep=True)
    cloned_state.game_id = new_saved_sandbox_id()
    return await file_saved_sandbox(
        cloned_state,
        await collect_export_history(gid),
        name=req.name,
        owner_id=effective_user_id,
        display_name=display_name,
    )


@router.post(
    "/api/games/new-sandbox",
    response_model=MultiplayerGameSummary,
    summary="Create a New Sandbox",
)
async def create_new_sandbox(
    req: NewSandboxRequest,
    current_user: AuthUser | None = Depends(get_current_user),
):
    """Save a fresh standard board as a sandbox owned by the caller (the lobby's New Sandbox).

    The board is built here, so it always starts on Spring 1901.
    """
    if current_user is None:
        raise HTTPException(status_code=401, detail="Sign in to create a sandbox.")
    check_game_capacity()
    await ensure_profile_loaded(current_user.user_id)
    display_name = resolve_display_name(current_user.user_id, fallback=req.display_name)
    gid = new_saved_sandbox_id()
    return await file_saved_sandbox(
        fresh_sandbox_board(gid),
        [],
        name=req.name,
        owner_id=current_user.user_id,
        display_name=display_name,
    )


@router.get(
    "/api/game",
    response_model=GameBootstrapResponse,
    summary="Get Game State",
)
async def get_game(
    request: Request,
    game_id: str = Query(),
    power: str | None = Query(default=None),
    x_passcode: str | None = Header(default=None),
    current_user: AuthUser | None = Depends(get_current_user),
):
    game = await resolve_game(game_id)
    gid = game.game_id
    topo = get_topology(game.map_id)
    from api.admin_utils import resolve_requested_power

    requested_power = resolve_requested_power(power, game.map_id, topo)
    # Before the clock is ticked, so a caller who may not see the match cannot resolve its turn.
    require_view_access(gid, current_user, x_passcode, client=client_address(request))
    await turn_service.tick_timer(game)
    refresh_diagnostics_and_simulation(game)
    sync_summary(gid)
    summary = GAME_SUMMARIES.get(gid)

    viewer_power = viewer_power_for(gid, current_user, requested_power)

    return GameBootstrapResponse(
        state=sanitize_game_state_for_viewer(game, viewer_power),
        provinces=topo.provinces,
        summary=sanitize_summary_for_viewer(summary) if summary else None,
    )
