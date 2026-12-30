"""Host moderation over match participants: kick, ban, unban, and ban list."""

from api.admin_utils import append_admin_log_sync
from api.game_responses import live_bootstrap_response
from domain.game_state import GameBan, MultiplayerGameSummary
from domain.press import PressEventKind
from domain.requests import (
    BanParticipantRequest,
    GameBansResponse,
    GameBootstrapResponse,
    KickParticipantRequest,
    UnbanParticipantRequest,
)
from engine.order_utils import turn_label
from fastapi import APIRouter, Depends, HTTPException
from security.auth import AuthUser, get_current_user
from security.creator import is_creator
from security.deps import HostAccess, require_host_access
from services import waiting_room
from services.order_guards import is_match_finished
from services.press_events import emit_press_event
from services.readiness import everyone_is_ready
from services.seat_vacancy import lift_game_ban, record_game_ban, vacate_seat_mid_match
from services.turn_service import publish_and_maybe_adjudicate, publish_game_state
from storage.profiles import (
    collect_summary_user_ids,
    ensure_profile_loaded,
    ensure_profiles_loaded,
    resolve_display_name,
    resolve_participant_name,
)
from storage.store import hydrate_summary_profiles
from storage.supabase_codec import is_valid_uuid

router = APIRouter(tags=["Lobby & Match Management"])


async def _require_host(
    game_id: str,
    current_user: AuthUser | None,
    guest_user_id: str | None = None,
) -> HostAccess:
    """Resolve the match and verify the caller is its host (auth before sandbox 409)."""
    return await require_host_access(
        game_id,
        current_user,
        guest_user_id=guest_user_id,
        allow_sandbox=False,
        allow_guest_host=True,
        sandbox_error_detail="Sandboxes do not have participant moderation.",
    )


def _require_summary(summary: MultiplayerGameSummary | None) -> MultiplayerGameSummary:
    if summary is None:
        raise HTTPException(status_code=403, detail="Only the host can do this.")
    return summary


@router.get(
    "/api/games/{game_id}/bans",
    response_model=GameBansResponse,
    summary="List Active Game Bans",
    description="Host only: list active bans (surrender or host ban) in this match.",
)
async def list_game_bans(
    game_id: str,
    current_user: AuthUser | None = Depends(get_current_user),
):
    host = await _require_host(game_id, current_user)
    summary = _require_summary(host.summary)
    await ensure_profiles_loaded(collect_summary_user_ids([summary]))
    _, live_summary = host.reverify()
    summary = _require_summary(live_summary)
    hydrate_summary_profiles(summary)
    active: list[GameBan] = []
    seen: set[str] = set()
    for ban in summary.bans:
        seen.add(ban.user_id)
        if ban.lifted_at is None:
            active.append(
                ban.model_copy(
                    update={
                        "display_name": resolve_display_name(
                            ban.user_id, fallback=ban.display_name
                        ),
                        "banned_by_name": (
                            resolve_display_name(ban.banned_by, fallback=ban.banned_by_name)
                            if ban.banned_by
                            else ""
                        ),
                    }
                )
            )
    for sp in summary.surrendered_participants:
        if sp.user_id not in seen and sp.ban_lifted_at is None:
            seen.add(sp.user_id)
            active.append(
                GameBan(
                    user_id=sp.user_id,
                    display_name=resolve_participant_name(sp),
                    reason="surrender",
                    banned_by=sp.user_id,
                    banned_by_name=resolve_participant_name(sp),
                    banned_at=str(sp.surrendered_at or sp.joined_at),
                )
            )
    return GameBansResponse(bans=active)


@router.post(
    "/api/games/{game_id}/kick",
    response_model=GameBootstrapResponse,
    summary="Kick Participant",
    description=(
        "Host only: free a player's seat without banning them. In a waiting room, the seat "
        "opens immediately; mid-match, the power enters Civil Disorder and becomes claimable."
    ),
)
async def kick_participant(
    game_id: str,
    req: KickParticipantRequest,
    current_user: AuthUser | None = Depends(get_current_user),
):
    host = await _require_host(game_id, current_user, req.user_id)
    gid = host.game.game_id
    await ensure_profile_loaded(host.caller_id)
    should_adjudicate = False
    expected_turn = ""
    async with host.locked_with_summary() as (game, summary):
        caller = host.caller_id
        if is_match_finished(game, summary):
            raise HTTPException(
                status_code=409, detail="Cannot kick a player from a finished match."
            )

        seat = summary.participants.get(req.power)
        if seat is None:
            raise HTTPException(status_code=404, detail=f"Nobody holds {req.power}'s seat.")
        if is_creator(summary, seat.user_id):
            raise HTTPException(status_code=400, detail="The host cannot kick their own seat.")

        disp = resolve_participant_name(seat)
        if waiting_room.in_waiting_room(summary):
            del summary.participants[req.power]
            game.state_revision += 1
        else:
            history_line = (
                f"{req.power} ({disp}) was kicked from the match by the host. "
                "Forces have entered Civil Disorder."
            )
            vacate_seat_mid_match(game, summary, req.power, history_line=history_line)
            append_admin_log_sync(
                game,
                [f"[HOST] Kicked {req.power} from the match."],
                caller,
                prepend_history=False,
            )
            game.state_revision += 1
            expected_turn = turn_label(game)
            should_adjudicate = everyone_is_ready(game)
    await publish_and_maybe_adjudicate(
        game,
        expected_turn=expected_turn,
        should_adjudicate=should_adjudicate,
        lobby=True,
        bump_revision=False,
    )
    kicked_data = {"power": req.power, "actor_id": seat.user_id}
    if not is_valid_uuid(seat.user_id) and disp:
        kicked_data["guest_name"] = disp
    await emit_press_event(
        game,
        PressEventKind.PLAYER_KICKED,
        event_data=kicked_data,
    )
    return live_bootstrap_response(gid, current_user, not_found_detail=f"Game '{gid}' not found.")


@router.post(
    "/api/games/{game_id}/ban",
    response_model=GameBootstrapResponse,
    summary="Ban Participant",
    description=(
        "Host only: ban a player from the match (freeing any seat they hold, putting a "
        "started match's power into Civil Disorder, and blocking future seat claims until unbanned)."
    ),
)
async def ban_participant(
    game_id: str,
    req: BanParticipantRequest,
    current_user: AuthUser | None = Depends(get_current_user),
):
    host = await _require_host(game_id, current_user, req.user_id)
    gid = host.game.game_id
    await ensure_profile_loaded(host.caller_id)
    if req.power is None and req.target_user_id and req.target_user_id.strip():
        await ensure_profile_loaded(req.target_user_id.strip())

    should_adjudicate = False
    should_refresh = False
    expected_turn = ""
    async with host.locked_with_summary() as (game, summary):
        caller = host.caller_id
        if is_match_finished(game, summary):
            raise HTTPException(
                status_code=409, detail="Cannot ban a player from a finished match."
            )

        if req.power is not None:
            seat = summary.participants.get(req.power)
            if seat is None:
                raise HTTPException(status_code=404, detail=f"Nobody holds {req.power}'s seat.")
            target_user_id = seat.user_id
            target_name = resolve_participant_name(seat)
        elif req.target_user_id and req.target_user_id.strip():
            target_user_id = req.target_user_id.strip()
            target_name = resolve_display_name(target_user_id)
        else:
            raise HTTPException(status_code=422, detail="Specify a power or target_user_id to ban.")

        if is_creator(summary, target_user_id):
            raise HTTPException(status_code=400, detail="The host cannot ban themselves.")

        held_powers = [
            p for p, part in summary.participants.items() if part.user_id == target_user_id
        ]
        in_pregame = waiting_room.in_waiting_room(summary)
        if in_pregame:
            for power in held_powers:
                del summary.participants[power]
        else:
            for power in held_powers:
                history_line = (
                    f"{power} ({target_name}) was banned from the match by the host. "
                    "Forces have entered Civil Disorder."
                )
                vacate_seat_mid_match(game, summary, power, history_line=history_line)
            log_line = (
                f"[HOST] Banned {', '.join(held_powers)} from the match."
                if held_powers
                else "[HOST] Banned a former participant from rejoining the match."
            )
            append_admin_log_sync(game, [log_line], caller, prepend_history=False)

        record_game_ban(
            summary,
            user_id=target_user_id,
            display_name=target_name,
            reason="host_ban",
            banned_by=caller,
        )
        game.state_revision += 1

        if not in_pregame and held_powers:
            expected_turn = turn_label(game)
            should_refresh = True
            should_adjudicate = everyone_is_ready(game)
    await publish_and_maybe_adjudicate(
        game,
        expected_turn=expected_turn,
        should_adjudicate=should_adjudicate,
        refresh=should_refresh,
        lobby=True,
        bump_revision=False,
    )
    banned_data = {"actor_id": target_user_id}
    if held_powers:
        banned_data["powers"] = list(held_powers)
    if not is_valid_uuid(target_user_id) and target_name:
        banned_data["guest_name"] = target_name
    await emit_press_event(
        game,
        PressEventKind.PLAYER_BANNED,
        event_data=banned_data,
    )
    return live_bootstrap_response(gid, current_user, not_found_detail=f"Game '{gid}' not found.")


@router.post(
    "/api/games/{game_id}/unban",
    response_model=GameBootstrapResponse,
    summary="Unban Participant",
    description="Host only: lift an active ban (host ban or surrender) so the player may claim a seat.",
)
async def unban_participant(
    game_id: str,
    req: UnbanParticipantRequest,
    current_user: AuthUser | None = Depends(get_current_user),
):
    host = await _require_host(game_id, current_user, req.user_id)
    gid = host.game.game_id
    await ensure_profile_loaded(host.caller_id)
    async with host.locked_with_summary() as (game, summary):
        caller = host.caller_id
        lifted = lift_game_ban(summary, user_id=req.target_user_id, lifted_by=caller)
        if lifted is None:
            raise HTTPException(
                status_code=404,
                detail="No active ban found for that player in this match.",
            )

        if not waiting_room.in_waiting_room(summary):
            append_admin_log_sync(
                game,
                ["[HOST] Lifted a player's ban from this match."],
                caller,
                prepend_history=False,
            )
        game.state_revision += 1
    await publish_game_state(game, refresh=False, lobby=True, bump_revision=False)
    unbanned_data = {"actor_id": req.target_user_id}
    if not is_valid_uuid(req.target_user_id):
        unbanned_data["guest_name"] = resolve_display_name(req.target_user_id)
    await emit_press_event(
        game,
        PressEventKind.PLAYER_UNBANNED,
        event_data=unbanned_data,
    )
    return live_bootstrap_response(gid, current_user, not_found_detail=f"Game '{gid}' not found.")
