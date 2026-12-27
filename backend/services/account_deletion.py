"""Deleting an account (#591) without breaking anyone else's match.

The order matters:

1. Find every game the account plays in or hosts, in memory and in Supabase, and load each one.
   A failed read stops here (503): it is never taken for an account with no games.
2. Remove the account's id from stored admin logs (`forget_account`), then delete the Auth user
   with the service role. Running `forget_account` first prevents an unreachable database from
   leaving a deleted Auth user with orphaned admin-log references. The database cascades the rest:
   `profiles` goes, and seat rows, `game_bans` refs, `host_user_id` and `map_packs.author_id` are
   set null. If `forget_account` fails (503), nothing was changed. If Auth deletion fails (502),
   the account stays active and tokens remain valid, though admin-log references were already
   scrubbed.
3. Refuse the account's still-valid tokens, then fix every loaded game in memory, which stays
   authoritative: a live match's seats fall into civil disorder exactly as if the player left; a
   finished game keeps the seat under `DELETED_ACCOUNT_ID`; sandboxes the account owns are
   deleted. Each game is persisted and broadcast through the usual sanitized paths.

Stats records (`game_results`) hold no user ids, so they are untouched.
"""

import logging
from dataclasses import dataclass

from domain.game_state import GameState, MultiplayerGameSummary
from domain.ids import DELETED_ACCOUNT_ID, DELETED_ACCOUNT_NAME
from engine.order_utils import turn_label
from fastapi import HTTPException
from security.auth import mark_account_deleted, unmark_account_deleted
from security.creator import is_creator
from services import waiting_room
from services.order_guards import is_match_finished
from services.readiness import everyone_is_ready
from services.seat_vacancy import evict_seat_private_sandboxes, vacate_seat_mid_match
from services.turn_service import (
    publish_and_maybe_adjudicate,
    publish_game_state,
    refresh_timer,
)
from storage import supabase
from storage.notification_feed import invalidate_unread_cache
from storage.profiles import PROFILE_FETCHED_AT, PROFILE_META, PROFILE_NAMES
from storage.store import (
    GAME_SUMMARIES,
    GAMES,
    delete_game_everywhere,
    persist_game,
    resolve_game_with_summary,
)
from storage.supabase import SupabaseUnavailable
from ws.connection_manager import broadcast_lobby_update, manager

logger = logging.getLogger(__name__)


@dataclass
class DeletionTally:
    vacated_games: int = 0
    detached_games: int = 0
    deleted_games: int = 0


def _touches(summary: MultiplayerGameSummary, user_id: str) -> bool:
    return (
        is_creator(summary, user_id)
        or any(p.user_id == user_id for p in summary.participants.values())
        or any(p.user_id == user_id for p in summary.surrendered_participants)
        or any(user_id in (b.user_id, b.banned_by, b.lifted_by) for b in summary.bans)
    )


async def _load_account_games(
    user_id: str,
) -> list[tuple[GameState, MultiplayerGameSummary]]:
    game_ids = {gid for gid, s in GAME_SUMMARIES.items() if _touches(s, user_id)}
    try:
        if supabase.is_persistence_enabled():
            game_ids |= await supabase.load_account_game_ids(user_id)
        loaded = []
        for gid in sorted(game_ids):
            try:
                loaded.append(await resolve_game_with_summary(gid))
            except HTTPException as ex:
                if ex.status_code != 404:
                    raise
                # Deleted since the read: nothing of the account's is left in it.
        return loaded
    except SupabaseUnavailable as ex:
        raise HTTPException(
            status_code=503,
            detail="Your games could not be read just now, so nothing was deleted. Try again.",
        ) from ex


def _scrub_bans(summary: MultiplayerGameSummary, user_id: str) -> None:
    for ban in summary.bans:
        if ban.user_id == user_id:
            ban.user_id = DELETED_ACCOUNT_ID
            ban.display_name = DELETED_ACCOUNT_NAME
        if ban.banned_by == user_id:
            ban.banned_by = DELETED_ACCOUNT_ID
            ban.banned_by_name = DELETED_ACCOUNT_NAME
        if ban.lifted_by == user_id:
            ban.lifted_by = DELETED_ACCOUNT_ID


def _scrub_admin_log(game: GameState, user_id: str) -> bool:
    changed = False
    for entry in game.admin_log:
        if entry.actor_id == user_id:
            entry.actor_id = None
            entry.actor = ""
            changed = True
        if user_id in entry.acknowledged_by:
            entry.acknowledged_by = [t for t in entry.acknowledged_by if t != user_id]
            changed = True
    return changed


def _scrub_account_metadata(game: GameState, summary: MultiplayerGameSummary, user_id: str) -> None:
    """Anonymize surrendered seats, bans, host attribution, and admin-log tokens for `user_id`."""
    for part in summary.surrendered_participants:
        if part.user_id == user_id:
            part.user_id = DELETED_ACCOUNT_ID
            part.display_name = DELETED_ACCOUNT_NAME
    _scrub_bans(summary, user_id)
    if is_creator(summary, user_id):
        summary.creator_id = None
        summary.created_by = ""
    _scrub_admin_log(game, user_id)


async def _vacate_live_match(
    game: GameState, summary: MultiplayerGameSummary, user_id: str
) -> bool:
    """Seat the account's powers in civil disorder, as leaving does. False if the match is gone."""
    gid = game.game_id
    powers = [k for k, p in summary.participants.items() if p.user_id == user_id]
    _scrub_account_metadata(game, summary, user_id)
    pregame = waiting_room.in_waiting_room(summary)
    if pregame:
        for power in powers:
            summary.participants.pop(power, None)
        evict_seat_private_sandboxes(gid, powers)
    else:
        for power in powers:
            vacate_seat_mid_match(
                game,
                summary,
                power,
                history_line=(
                    f"The envoy of {power} has vacated their seat and left the campaign. "
                    "Imperial units stand in Civil Disorder."
                ),
            )

    if not summary.participants:
        if await delete_game_everywhere(gid):
            return False
        logger.warning(
            "Could not delete empty match '%s' during account deletion for %s.", gid, user_id
        )
    if pregame:
        # Only a host ever starts a game, so the waiting room needs a new one.
        waiting_room.pass_host_on(summary)
    if len(summary.participants) < 2 and summary.status == "active":
        summary.status = "waiting"
    refresh_timer(game)
    await publish_and_maybe_adjudicate(
        game,
        expected_turn=turn_label(game),
        should_adjudicate=everyone_is_ready(game),
        lobby=False,
        bump_revision=True,
    )
    return True


async def _detach_finished_game(
    game: GameState, summary: MultiplayerGameSummary, user_id: str
) -> None:
    """Keep the seat, so the game's history and everyone's stats stay whole, but name no one."""
    for part in summary.participants.values():
        if part.user_id == user_id:
            part.user_id = DELETED_ACCOUNT_ID
            part.display_name = DELETED_ACCOUNT_NAME
    _scrub_account_metadata(game, summary, user_id)
    await publish_game_state(game, refresh=False)


async def delete_account(user_id: str) -> DeletionTally:
    """Delete the account `user_id` and detach it from every game. See the module docstring."""
    games = await _load_account_games(user_id)

    if not await supabase.forget_account_in_db(user_id):
        raise HTTPException(
            status_code=503,
            detail="Your account could not be deleted just now, so nothing was changed. Try again.",
        )
    mark_account_deleted(user_id)
    if not await supabase.delete_auth_user(user_id):
        unmark_account_deleted(user_id)
        raise HTTPException(
            status_code=502,
            detail=(
                "Your account could not be deleted just now. "
                "Your account is still active; try again."
            ),
        )
    await manager.close_user_sockets(user_id)

    tally = DeletionTally()
    for game, summary in games:
        gid = game.game_id
        if summary.is_sandbox and is_creator(summary, user_id):
            if await delete_game_everywhere(gid):
                tally.deleted_games += 1
            else:
                logger.warning(
                    "Could not delete sandbox '%s' during account deletion for %s.", gid, user_id
                )
        elif is_match_finished(game, summary):
            await _detach_finished_game(game, summary, user_id)
            tally.detached_games += 1
        elif await _vacate_live_match(game, summary, user_id):
            tally.vacated_games += 1
        else:
            tally.deleted_games += 1

    for gid, game in list(GAMES.items()):
        if gid not in {g.game_id for g, _ in games} and _scrub_admin_log(game, user_id):
            await persist_game(gid)

    PROFILE_NAMES.pop(user_id, None)
    PROFILE_META.pop(user_id, None)
    PROFILE_FETCHED_AT.pop(user_id, None)
    invalidate_unread_cache(user_id)
    if games:
        await broadcast_lobby_update()
    return tally
