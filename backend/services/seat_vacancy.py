"""What happens to a power whose player is gone from a live match (leaving or deleting an account)."""

from datetime import UTC, datetime
from typing import Literal

from domain.board import PowerId
from domain.game_state import GameBan, GameParticipant, GameState, MultiplayerGameSummary
from engine.draws import drop_member as drop_draw_member
from engine.order_utils import put_into_civil_disorder
from services.turn_service import refresh_timer
from storage.store import PRIVATE_SANDBOXES, evict_game


def active_ban_for(summary: MultiplayerGameSummary, user_id: str) -> GameBan | None:
    """Return the active `GameBan` for `user_id` in `summary`, or None if not banned."""
    for ban in summary.bans:
        if ban.user_id == user_id:
            return ban if ban.lifted_at is None else None
    for sp in summary.surrendered_participants:
        if sp.user_id == user_id and sp.ban_lifted_at is None:
            return GameBan(
                user_id=sp.user_id,
                display_name=sp.display_name,
                reason="surrender",
                banned_by=sp.user_id,
                banned_at=str(sp.surrendered_at or sp.joined_at),
            )
    return None


def is_user_banned(summary: MultiplayerGameSummary, user_id: str) -> bool:
    """True when `user_id` currently has an active ban (surrender or host ban) in `summary`."""
    return active_ban_for(summary, user_id) is not None


def is_surrender_banned(summary: MultiplayerGameSummary, user_id: str) -> bool:
    """True when `user_id` has an unlifted surrender in this match and may not take any seat."""
    return any(
        p.user_id == user_id and p.ban_lifted_at is None for p in summary.surrendered_participants
    )


def record_game_ban(
    summary: MultiplayerGameSummary,
    *,
    user_id: str,
    display_name: str = "",
    reason: Literal["surrender", "host_ban"] = "host_ban",
    banned_by: str | None = None,
) -> GameBan:
    """Upsert the single `GameBan` record for `(summary, user_id)` and mark it active."""
    now_iso = datetime.now(UTC).isoformat()
    existing = next((b for b in summary.bans if b.user_id == user_id), None)
    if existing is not None:
        existing.reason = reason
        if display_name:
            existing.display_name = display_name
        existing.banned_by = banned_by
        existing.banned_at = now_iso
        existing.lifted_by = None
        existing.lifted_at = None
        return existing
    ban = GameBan(
        user_id=user_id,
        display_name=display_name,
        reason=reason,
        banned_by=banned_by,
        banned_at=now_iso,
    )
    summary.bans.append(ban)
    return ban


def lift_game_ban(
    summary: MultiplayerGameSummary,
    *,
    user_id: str,
    lifted_by: str | None = None,
) -> GameBan | None:
    """Lift the active ban for `user_id` (and any matching surrender record), or return None."""
    now_iso = datetime.now(UTC).isoformat()
    lifted: GameBan | None = None
    for ban in summary.bans:
        if ban.user_id == user_id and ban.lifted_at is None:
            ban.lifted_by = lifted_by
            ban.lifted_at = now_iso
            lifted = ban
            break
    for sp in summary.surrendered_participants:
        if sp.user_id == user_id and sp.ban_lifted_at is None:
            sp.ban_lifted_at = now_iso
            if lifted is None:
                lifted = GameBan(
                    user_id=sp.user_id,
                    display_name=sp.display_name,
                    reason="surrender",
                    banned_by=sp.user_id,
                    banned_at=str(sp.surrendered_at or sp.joined_at),
                    lifted_by=lifted_by,
                    lifted_at=now_iso,
                )
                summary.bans.append(lifted)
    return lifted


def evict_seat_private_sandboxes(game_id: str, power: PowerId) -> None:
    """Delete ephemeral Hypothetical Mode copies (`sbx_*`) belonging to a surrendered seat."""
    for sandbox_id, (match_id, sbx_power) in list(PRIVATE_SANDBOXES.items()):
        if match_id == game_id and sbx_power == power:
            evict_game(sandbox_id)


def record_surrender_participant(
    summary: MultiplayerGameSummary, part: GameParticipant, power: PowerId
) -> None:
    """Record a player's surrender on `summary.surrendered_participants`, freeing the seat."""
    now_iso = datetime.now(UTC).isoformat()
    existing_record = next(
        (
            sp
            for sp in summary.surrendered_participants
            if sp.user_id == part.user_id and sp.power == power
        ),
        None,
    )
    if existing_record is not None:
        existing_record.surrendered = True
        existing_record.surrendered_at = now_iso
        existing_record.ban_lifted_at = None
    else:
        summary.surrendered_participants.append(
            part.model_copy(
                update={
                    "surrendered": True,
                    "surrendered_at": now_iso,
                    "ban_lifted_at": None,
                }
            )
        )
    del summary.participants[power]


def vacate_seat_mid_match(
    game: GameState,
    summary: MultiplayerGameSummary,
    power: PowerId,
    *,
    history_line: str,
) -> None:
    """Free `power`'s seat in a started match: Civil Disorder, drop from draws, evict `sbx_*`, and update clock."""
    if power not in game.surrendered_powers:
        game.surrendered_powers.append(power)
    put_into_civil_disorder(game, power)
    drop_draw_member(game, power)
    if power in game.finalized_powers:
        game.finalized_powers.remove(power)
    game.turn_history.append(history_line)
    summary.participants.pop(power, None)
    evict_seat_private_sandboxes(game.game_id, power)
    if len(summary.participants) < 2 and summary.status == "active":
        summary.status = "waiting"
    refresh_timer(game)


def put_vacated_powers_into_civil_disorder(game: GameState, powers: list[PowerId]) -> None:
    """Unfinalize each vacated power, put its units into civil disorder and drop it from a draw.

    The caller has already removed the seats from the summary; this only touches the board.
    """
    for power in powers:
        if power in game.finalized_powers:
            game.finalized_powers.remove(power)
        put_into_civil_disorder(game, power)
        drop_draw_member(game, power)
        game.turn_history.append(
            f"The envoy of {power} has vacated their seat and left the campaign. Imperial units stand in Civil Disorder."
        )
