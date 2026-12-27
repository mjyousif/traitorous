"""Summary visibility, participant lookup, host-ban checks, and private-match redaction."""

from domain.game_state import GameParticipant, MultiplayerGameSummary
from fastapi import HTTPException, status
from security.auth import AuthUser
from security.creator import is_creator
from security.passcode import require_passcode
from storage.store import GAME_SUMMARIES, is_multiplayer_match, lacks_summary


def _missing_summary_error(game_id: str) -> HTTPException:
    """A game with no summary has no seats, owner or passcode on record, so nobody passes."""
    return HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail=f"Game '{game_id}' is unavailable: its record is incomplete.",
    )


missing_summary_error = _missing_summary_error


def user_has_active_host_ban(summary: MultiplayerGameSummary | None, user_id: str | None) -> bool:
    """True when `user_id` has an unlifted `host_ban` on `summary` (never true for surrender bans)."""
    if not (summary and user_id):
        return False
    return any(
        b.user_id == user_id and b.reason == "host_ban" and b.lifted_at is None
        for b in summary.bans
    )


def has_active_host_ban(summary: MultiplayerGameSummary | None, user: AuthUser | None) -> bool:
    """True when `user` has an unlifted `host_ban` on `summary` (never true for surrender bans)."""
    return user_has_active_host_ban(summary, user.user_id if user else None)


def find_participant_for_user(
    summary: MultiplayerGameSummary, user_id: str | None
) -> tuple[GameParticipant | None, bool]:
    """Return `(participant, surrendered)` for `user_id` across active and surrendered seats."""
    if not user_id:
        return None, False
    active = next((p for p in summary.participants.values() if p.user_id == user_id), None)
    if active is not None:
        return active, bool(active.surrendered)
    former = next(
        (p for p in reversed(summary.surrendered_participants) if p.user_id == user_id),
        None,
    )
    if former is not None:
        return former, True
    return None, False


def can_view_private_summary_metadata(
    summary: MultiplayerGameSummary, viewer_id: str | None
) -> bool:
    """True when `viewer_id` may see unredacted private-match metadata (host or non-host-banned participant)."""
    if not viewer_id or user_has_active_host_ban(summary, viewer_id):
        return False
    if is_creator(summary, viewer_id):
        return True
    part, _ = find_participant_for_user(summary, viewer_id)
    return part is not None


def seated_or_host(summary: MultiplayerGameSummary | None, user: AuthUser | None) -> bool:
    """True when the caller holds a seat, hosts, or voluntarily surrendered (not host-banned)."""
    if not (summary and user):
        return False
    uid = user.user_id
    if is_creator(summary, uid) or any(p.user_id == uid for p in summary.participants.values()):
        return True
    return not has_active_host_ban(summary, user) and any(
        p.user_id == uid for p in summary.surrendered_participants
    )


def require_unbanned_passcode(
    game_id: str,
    summary: MultiplayerGameSummary,
    current_user: AuthUser | None,
    passcode: str | None,
    *,
    client: str,
) -> None:
    """Enforce active host-ban denial and passcode verification on a private match."""
    if has_active_host_ban(summary, current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You have been banned from this match by the host.",
        )
    if seated_or_host(summary, current_user):
        return
    require_passcode(game_id, passcode, client)


def require_view_access(
    game_id: str,
    current_user: AuthUser | None,
    passcode: str | None,
    *,
    client: str,
) -> None:
    """Refuse to show a private match to anyone who is neither seated in it nor has its passcode.

    An active `host_ban` denies viewing a private match even with the passcode. `client` is the
    caller's address (`security.passcode.client_address`), against which a wrong passcode is counted.
    """
    summary = GAME_SUMMARIES.get(game_id)
    if lacks_summary(game_id):
        raise _missing_summary_error(game_id)
    if not (summary and summary.has_passcode and is_multiplayer_match(game_id)):
        return
    require_unbanned_passcode(game_id, summary, current_user, passcode, client=client)


def redact_private_summary(summary: MultiplayerGameSummary) -> MultiplayerGameSummary:
    """What a private match's summary shows to someone who has neither a seat nor its passcode.

    Enough to ask for the passcode (it exists, it is not a sandbox, which map), and nothing about
    who plays it, its name or its board.
    """
    return MultiplayerGameSummary(
        game_id=summary.game_id,
        name="Private campaign",
        map_id=summary.map_id,
        status=summary.status,
        created_by="",
        created_at=summary.created_at,
        participants={},
        surrendered_participants=[],
        finalized_powers=[],
        required_powers=[],
        is_sandbox=summary.is_sandbox,
        is_private=summary.is_private,
        has_passcode=summary.has_passcode,
    )
