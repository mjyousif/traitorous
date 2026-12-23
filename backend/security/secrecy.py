from collections.abc import Collection
from contextvars import ContextVar

from domain.board import PowerId
from domain.game_state import GameState, MultiplayerGameSummary
from domain.ids import DELETED_ACCOUNT_ID
from engine.adjudicator.resolver import adjudicate_turn
from engine.game_over import is_game_over
from engine.order_utils import create_default_orders
from engine.reachability import compute_unit_options
from engine.topology.registry import find_topology, get_topology
from fastapi import Depends, HTTPException, Request, status
from runtime_mode import guest_seats_allowed
from security.auth import AuthUser, get_current_user
from security.creator import is_creator
from security.passcode import require_passcode
from storage.profiles import (
    resolve_actor_name,
    resolve_host_name,
    resolve_participant_name,
)
from storage.store import (
    GAME_SUMMARIES,
    GAMES,
    PRIVATE_SANDBOXES,
    is_multiplayer_match,
    lacks_summary,
    resolve_game,
)
from storage.supabase_codec import is_valid_uuid


def _missing_summary_error(game_id: str) -> HTTPException:
    """A game with no summary has no seats, owner or passcode on record, so nobody passes."""
    return HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail=f"Game '{game_id}' is unavailable: its record is incomplete.",
    )


def require_view_access(
    game_id: str,
    current_user: AuthUser | None,
    passcode: str | None,
    *,
    client: str,
) -> None:
    """Refuse to show a private match to anyone who is neither seated in it nor has its passcode.

    `client` is the caller's address (`security.passcode.client_address`), against which a wrong
    passcode is counted.
    """
    summary = GAME_SUMMARIES.get(game_id)
    if lacks_summary(game_id):
        raise _missing_summary_error(game_id)
    if not (summary and summary.has_passcode and is_multiplayer_match(game_id)):
        return
    if seated_or_host(summary, current_user):
        return
    require_passcode(game_id, passcode, client)


def seated_or_host(summary: MultiplayerGameSummary | None, user: AuthUser | None) -> bool:
    """True when the caller holds a seat, hosts, or voluntarily surrendered (not host-banned)."""
    if not (summary and user):
        return False
    uid = user.user_id
    if is_creator(summary, uid) or any(p.user_id == uid for p in summary.participants.values()):
        return True
    return not any(
        b.user_id == uid and b.reason == "host_ban" and b.lifted_at is None for b in summary.bans
    ) and any(p.user_id == uid for p in summary.surrendered_participants)


def verify_admin_access(game_id: str, user: AuthUser | None = None) -> None:
    """Verify that the caller has game creator / administrator permissions for this game."""
    gid = game_id
    summary = GAME_SUMMARIES.get(gid)
    if not summary and gid not in GAMES:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=f"Game '{gid}' is not loaded."
        )
    if lacks_summary(gid):
        raise _missing_summary_error(gid)
    if not summary or summary.is_sandbox:
        return
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required: Provide a valid Supabase Bearer token to modify multiplayer games.",
        )
    if not is_creator(summary, user.user_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrator access denied: Only the game creator can modify game state.",
        )


def verify_power_authorization(
    game_id: str,
    power: PowerId,
    current_user: AuthUser | None = None,
) -> None:
    """Verify that the caller is authorized to command `power` in this match.

    Only the seat's holder may. The creator gets no override: an order written for another seat
    would come back with that seat's hidden orders, and the host's tools for changing the board
    (Edit Board, rollback, force-resolve) are logged admin actions instead.
    """
    if not is_multiplayer_match(game_id):
        return

    summary = GAME_SUMMARIES.get(game_id)
    if not summary:
        raise _missing_summary_error(game_id)

    part = summary.participants.get(power)
    if not part:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"{power} has no active envoy in this match.",
        )

    if current_user:
        if part.user_id == current_user.user_id:
            return
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Authorization denied: You do not command {power} in this match.",
        )

    if not guest_seats_allowed() or (part.user_id and names_an_account(part.user_id)):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Authentication required: Provide a valid Bearer token to command {power}.",
        )


def names_an_account(seat_user_id: str) -> bool:
    """True for a seat id no caller without a token may use: an account's, or a deleted one's."""
    return is_valid_uuid(seat_user_id) or seat_user_id == DELETED_ACCOUNT_ID


def resolve_seat_user(current_user: AuthUser | None, claimed_user_id: str | None) -> str:
    """The user id a seat (or a game or saved sandbox) is filed under for this caller.

    A signed-in caller is always their token's id, whatever the body says. A caller with no
    token may only name a seat id that is not an account id, and only where seats without an
    account are allowed (`runtime_mode.guest_seats_allowed`: local development and tests).
    Otherwise anyone could sit down, or skip a private match's passcode, as another player.
    """
    if current_user:
        return current_user.user_id
    if not guest_seats_allowed():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sign in to take a seat.",
        )
    claimed = (claimed_user_id or "guest").strip() or "guest"
    if names_an_account(claimed):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required to act for that account.",
        )
    return claimed


def caller_holds_seat(
    summary: MultiplayerGameSummary | None,
    power: PowerId,
    current_user: AuthUser | None,
) -> bool:
    """True when the caller sits in `power`'s seat."""
    if not summary:
        return False
    part = summary.participants.get(power)
    if not part:
        return False
    if current_user:
        return bool(part.user_id and part.user_id == current_user.user_id)
    return guest_seats_allowed() and not (part.user_id and names_an_account(part.user_id))


def viewer_power_for(
    game_id: str,
    current_user: AuthUser | None,
    requested: PowerId | None = None,
    *,
    summary: MultiplayerGameSummary | None = None,
) -> PowerId | None:
    """The power whose hidden orders this caller may see in a live match."""
    resolved = summary if summary is not None else GAME_SUMMARIES.get(game_id)
    if not resolved:
        return None
    if requested and caller_holds_seat(resolved, requested, current_user):
        return requested
    if not current_user:
        return None
    for part in resolved.participants.values():
        if caller_holds_seat(resolved, part.power, current_user):
            return part.power
    return None


def require_seat_holder(
    summary: MultiplayerGameSummary | None,
    power: PowerId,
    current_user: AuthUser | None,
    *,
    guest_user_id: str | None = None,
    action: str | None = None,
) -> None:
    """Refuse anyone who does not hold `power`'s seat when that seat is claimed."""
    if not summary:
        return
    part = summary.participants.get(power)
    if not part:
        return
    if current_user:
        if part.user_id != current_user.user_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"You do not command {power} in this match.",
            )
    elif not guest_seats_allowed() or names_an_account(part.user_id):
        verb = action or f"act for {power}"
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Authentication required to {verb}.",
        )
    elif guest_user_id is not None and part.user_id != guest_user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"You do not command {power} in this match.",
        )


def require_own_seat(game_id: str, power: PowerId, current_user: AuthUser | None) -> None:
    """Refuse anything that would show `power`'s hidden orders to someone not in that seat."""
    if is_multiplayer_match(game_id) and not caller_holds_seat(
        GAME_SUMMARIES.get(game_id), power, current_user
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"You do not hold {power}'s seat in this match.",
        )


def sanitize_summary_for_viewer(
    summary: MultiplayerGameSummary,
    keep_board: bool = False,
    *,
    viewer_ids: Collection[str] | None = None,
) -> MultiplayerGameSummary:
    """Return a copy of `summary` with public display names resolved and other accounts' ids removed.

    A participant's `user_id` and the `creator_id` are account ids, and an account id is what a
    caller would claim to act as someone else, so a summary keeps only the viewer's own
    (`viewer_ids`; left out, the request being served, as bound by `bind_viewer`). Ids that are
    not account ids (a seat without an account, `guest`) are kept. The lobby list and socket go
    to everyone, so they pass `viewer_ids=()`.

    The board preview is dropped too unless `keep_board` is set, which only a player's own
    games (`GET /api/games/mine`) do. `bans` (account ids) never leaves; `viewer_banned` tells
    only the viewer if they are banned, and `host_power` names the host's seat instead of their id.
    """
    own = set(_VIEWER_ACK_IDS.get() if viewer_ids is None else viewer_ids)

    def visible_id(user_id: str | None) -> str | None:
        if user_id and is_valid_uuid(user_id) and user_id not in own:
            return ""
        return user_id

    def scrub_part(part):
        return part.model_copy(
            update={
                "display_name": resolve_participant_name(part),
                "user_id": visible_id(part.user_id) or "",
            }
        )

    sanitized_participants = {k: scrub_part(p) for k, p in summary.participants.items()}
    sanitized_surrendered = [scrub_part(p) for p in summary.surrendered_participants]
    host_power = next(
        (key for key, part in summary.participants.items() if is_creator(summary, part.user_id)),
        None,
    )
    topology = find_topology(summary.map_id)
    viewer_banned = any(b.user_id in own and b.lifted_at is None for b in summary.bans) or any(
        p.user_id in own and p.ban_lifted_at is None for p in summary.surrendered_participants
    )
    return summary.model_copy(
        update={
            "created_by": resolve_host_name(summary),
            "creator_id": visible_id(summary.creator_id),
            "participants": sanitized_participants,
            "surrendered_participants": sanitized_surrendered,
            "board": summary.board if keep_board else None,
            "host_power": host_power,
            "max_players": (
                len(summary.rules.powers_in_play(topology.powers)) if topology else None
            ),
            "bans": [],
            "viewer_banned": viewer_banned,
        }
    )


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


# Who the caller of the current HTTP request is, as the tokens an admin-log acknowledgement may be
# filed under (`viewer_ack_ids`). `saved_sandbox_guard` binds it for every route, and the game
# socket and the broadcast pass theirs explicitly, so no `sanitize_game_state_for_viewer` call has
# to be handed the caller.
_VIEWER_ACK_IDS: ContextVar[tuple[str, ...]] = ContextVar("viewer_ack_ids", default=())


def viewer_ack_ids(user: AuthUser | None) -> tuple[str, ...]:
    """The acknowledgement tokens `user` files an admin log entry under: their user id."""
    if not user or not user.user_id:
        return ()
    return (user.user_id,)


def bind_viewer(user: AuthUser | None) -> None:
    """Remember who is calling, for the admin log of every state this request returns."""
    _VIEWER_ACK_IDS.set(viewer_ack_ids(user))


def sanitize_admin_log(game: GameState, viewer_ids: Collection[str]) -> list:
    """The admin log as one viewer may see it.

    Actors are resolved centrally from `actor_id` / `PROFILE_NAMES` (`actor_id` is stripped from
    the outgoing entry), and `acknowledged_by` keeps only the viewer's own tokens and the
    nameless ones (a seat, `guest`), scrubbing any legacy email tokens.
    """
    if not game.admin_log:
        return game.admin_log
    topo = get_topology(game.map_id)
    allowed = (topo.power_set | {"guest"}).union(viewer_ids)
    summary = GAME_SUMMARIES.get(game.game_id)
    entries = []
    for entry in game.admin_log:
        update: dict = {}
        resolved_actor = resolve_actor_name(entry, summary)
        if entry.actor != resolved_actor:
            update["actor"] = resolved_actor
        if entry.actor_id is not None:
            update["actor_id"] = None
        kept = [t for t in entry.acknowledged_by if t in allowed and "@" not in t]
        if len(kept) != len(entry.acknowledged_by) or any(
            a != b for a, b in zip(kept, entry.acknowledged_by, strict=False)
        ):
            update["acknowledged_by"] = kept
        entries.append(entry.model_copy(update=update) if update else entry)
    return entries


def with_sanitized_admin_log(game: GameState, user: AuthUser | None) -> GameState:
    """Return a copy of `game` with `admin_log` sanitized for `user`, if any entry changed."""
    if not game.admin_log:
        return game
    sanitized_log = sanitize_admin_log(game, viewer_ack_ids(user))
    if any(a is not b for a, b in zip(sanitized_log, game.admin_log, strict=False)):
        return game.model_copy(update={"admin_log": sanitized_log})
    return game


def sanitize_game_state_for_viewer(
    game: GameState,
    viewer_power: PowerId | None = None,
    viewer_ids: Collection[str] | None = None,
) -> GameState:
    """Preserve simultaneous move secrecy (Fog of War) in active multiplayer matches.

    `viewer_ids` are the viewer's acknowledgement tokens (`viewer_ack_ids`). Left out, they come
    from the request being served (`bind_viewer`), and none are known outside one.
    """
    sanitized_log = sanitize_admin_log(
        game, _VIEWER_ACK_IDS.get() if viewer_ids is None else viewer_ids
    )
    if not is_multiplayer_match(game.game_id) or is_game_over(game):
        if sanitized_log is not game.admin_log and any(
            a is not b for a, b in zip(sanitized_log, game.admin_log, strict=False)
        ):
            return game.model_copy(update={"admin_log": sanitized_log})
        return game

    # A lobby nobody has joined yet, or a match that dropped back to one player, is "waiting"
    # but still has a player whose orders are theirs alone.
    masked_game = game.model_copy(update={"admin_log": sanitized_log})
    defaults = create_default_orders(game.units, game.phase, game.builds)

    if viewer_power:
        own_orders = {uid: o for uid, o in game.orders.items() if o.power == viewer_power}
        foreign_defaults = {uid: o for uid, o in defaults.items() if o.power != viewer_power}
        masked_game.orders = {**foreign_defaults, **own_orders}
        masked_game.issues = [issue for issue in game.issues if issue.power == viewer_power]
    else:
        masked_game.orders = defaults
        masked_game.issues = []

    topo = get_topology(game.map_id)

    # Rebuilt for every viewer from what they may see, so the stored preview never leaves.
    masked_game.preview = None
    if not is_game_over(game):
        masked_game.preview = adjudicate_turn(
            game.units,
            masked_game.orders,
            game.ownership,
            game.season,
            game.year,
            game.phase,
            retreats=game.retreats,
            topology=topo,
        )

    # Rebuild options from masked orders so a foreign fleet's secret convoy never turns green.
    masked_game.unit_options = compute_unit_options(
        game.units, masked_game.orders, game.phase, retreats=game.retreats, topology=topo
    )

    return masked_game


def reject_on_multiplayer_match(game_id: str) -> None:
    """Refuse hypothetical work on a shared match: it belongs on a private sandbox copy."""
    if is_multiplayer_match(game_id):
        raise HTTPException(
            status_code=409,
            detail="This is a live match. Hypothetical orders belong in a private sandbox.",
        )


def caller_owns_saved_sandbox(
    summary: MultiplayerGameSummary, current_user: AuthUser | None
) -> bool:
    """True when the caller saved this sandbox. A guest's sandbox stays open, like a guest's seat."""
    if not is_valid_uuid(summary.creator_id):
        return True
    return bool(current_user and is_creator(summary, current_user.user_id))


def require_saved_sandbox_owner(game_id: str, current_user: AuthUser | None) -> None:
    """Refuse anyone but its owner on a saved or private sandbox (one player's study board)."""
    if game_id in PRIVATE_SANDBOXES:
        match_id, seat_power = PRIVATE_SANDBOXES[game_id]
        require_own_seat(match_id, seat_power, current_user)
        return
    summary = GAME_SUMMARIES.get(game_id)
    if summary and summary.is_sandbox and not caller_owns_saved_sandbox(summary, current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN if current_user else status.HTTP_401_UNAUTHORIZED,
            detail="This saved sandbox belongs to another player.",
        )


async def saved_sandbox_guard(
    request: Request,
    current_user: AuthUser | None = Depends(get_current_user),
) -> None:
    """Router dependency: any HTTP route naming a saved sandbox (path or `?game_id=`) is owner-only.

    It runs for every route, so a new endpoint cannot forget the check.
    """
    bind_viewer(current_user)
    gid = request.path_params.get("game_id") or request.query_params.get("game_id")
    if not gid:
        return
    if gid not in GAME_SUMMARIES:
        try:
            await resolve_game(
                gid
            )  # Loads a saved game's summary; the route reports a missing one.
        except HTTPException:
            return
    if gid in PRIVATE_SANDBOXES and (
        request.url.path.startswith("/api/history") or request.url.path == "/api/sandbox/exit"
    ):
        return
    require_saved_sandbox_owner(gid, current_user)
