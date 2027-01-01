"""FastAPI router for press: the public box and private threads of a match, signed or anonymous."""

from domain.board import PowerId
from domain.game_state import GameState, MultiplayerGameSummary
from domain.press import (
    MAX_PRESS_BODY_LENGTH,
    PressFeed,
    PressMessage,
    PressMessageView,
    PressPostRequest,
    PressReadRequest,
    PressReadResponse,
    normalize_channel_key,
)
from engine.game_over import is_game_over
from engine.topology.registry import get_topology
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, status
from runtime_mode import guest_seats_allowed
from security.auth import AuthUser, get_current_user
from security.deps import reject_sandbox_action, require_game_viewer
from security.passcode import client_address
from security.press import can_read, feed_for, number_for, spectator_feed, view_of
from security.rate_limit import RateLimited, SlidingWindowLimiter
from security.secrecy import (
    caller_holds_seat,
    names_an_account,
    viewer_power_for,
)
from services.moderation import moderate_message
from services.order_guards import resolve_requested_power
from services.press_service import append_and_broadcast_press
from services.press_suggestions import build_suggested_orders
from services.waiting_room import in_waiting_room
from storage.press import press_of
from storage.press_cursors import (
    advance_press_cursor,
    cursors_for_power,
    persist_press_cursors,
    press_cursors_of,
)
from storage.profiles import ensure_profiles_loaded
from storage.store import (
    GAME_SUMMARIES,
    GAMES,
    is_multiplayer_match,
    is_private_sandbox,
    resolve_game,
)
from storage.supabase import SupabaseUnavailable
from ws.connection_manager import manager

router = APIRouter(tags=["Press"])

# A seat may send this many messages within the window before it is asked to slow down.
RATE_LIMIT_MESSAGES = 8
RATE_LIMIT_WINDOW_SECONDS = 10.0
_PRESS_RATE_LIMITER: SlidingWindowLimiter[tuple[str, PowerId]] = SlidingWindowLimiter(
    limit=RATE_LIMIT_MESSAGES,
    window=RATE_LIMIT_WINDOW_SECONDS,
)
# Exported for existing test fixtures that call `_recent_posts.clear()`.
_recent_posts = _PRESS_RATE_LIMITER._attempts


async def _press_match(game_id: str | None, current_user: AuthUser | None) -> GameState:
    """The multiplayer match whose press is asked for. A sandbox has none."""
    if is_private_sandbox(game_id):
        raise HTTPException(status_code=404, detail="A private sandbox has no press.")
    game = await resolve_game(game_id)
    if not is_multiplayer_match(game.game_id):
        reject_sandbox_action(current_user, "Only multiplayer matches have press.")
    return game


def _refuse_unheld(requested: PowerId | None, seat: PowerId | None) -> None:
    """A `power` the caller names only picks among their own seats."""
    if requested is not None and seat != requested:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Press is for the players seated in this match.",
        )


async def _press_seat(
    game_id: str | None, requested: PowerId | None, current_user: AuthUser | None
) -> tuple[GameState, PowerId]:
    """The match and the seat the caller writes press from. Only seated players send press: a
    spectator or a host without a seat is refused (401 when unauthenticated on hosted/account seat)."""
    game = await _press_match(game_id, current_user)
    if current_user is None:
        summary = GAME_SUMMARIES.get(game.game_id)
        part = summary.participants.get(requested) if (summary and requested) else None
        if (
            not guest_seats_allowed()
            or requested is None
            or (part and part.user_id and names_an_account(part.user_id))
        ):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Authentication required to send press.",
            )
    power = viewer_power_for(game.game_id, current_user, requested)
    _refuse_unheld(requested, power)
    if power is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Press is for the players seated in this match.",
        )
    return game, power


async def _loaded_press(game_id: str, all_powers: tuple[PowerId, ...]) -> list[PressMessage]:
    try:
        return await press_of(game_id, all_powers=all_powers)
    except SupabaseUnavailable as ex:
        raise HTTPException(
            status_code=503, detail="Press is unavailable right now. Please try again shortly."
        ) from ex


async def _loaded_cursors(game_id: str) -> dict[PowerId, dict[str, int]]:
    try:
        return await press_cursors_of(game_id)
    except SupabaseUnavailable as ex:
        raise HTTPException(
            status_code=503, detail="Press is unavailable right now. Please try again shortly."
        ) from ex


async def _preload_event_actors(messages: list[PressMessage]) -> None:
    actor_ids = [
        m.event_data["actor_id"]
        for m in messages
        if isinstance(m.event_data.get("actor_id"), str) and m.event_data["actor_id"]
    ]
    if actor_ids:
        await ensure_profiles_loaded(actor_ids)


def _reverify_seat(
    gid: str, seat: PowerId, current_user: AuthUser | None
) -> tuple[GameState, MultiplayerGameSummary | None]:
    live_game = GAMES.get(gid)
    if live_game is None:
        raise HTTPException(status_code=404, detail=f"Game '{gid}' not found.")
    summary = GAME_SUMMARIES.get(gid)
    if not caller_holds_seat(summary, seat, current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Press is for the players seated in this match.",
        )
    return live_game, summary


def _refuse_by_press_rule(game: GameState, recipients: list[PowerId]) -> None:
    """The host's press rule (`GameRules.press`), picked when the match was created. Once the
    game is over the public box opens under every rule, so players can talk about the game, and
    quiet phases no longer stop private press either."""
    if game.rules.press_paused_in(game.phase) and not is_game_over(game):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Press is closed during retreats and builds. It reopens with the next orders.",
        )
    if recipients and not game.rules.private_press_allowed():
        detail = (
            "This match has no press."
            if not game.rules.any_press_allowed()
            else "This match allows public press only."
        )
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=detail)
    if not recipients and not game.rules.any_press_allowed() and not is_game_over(game):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This match has no press until the game is over.",
        )


def _refuse_in_waiting_room(req: PressPostRequest, recipients: list[PowerId]) -> None:
    """Before the start, press is the waiting room's chat: public and signed, with nothing
    suggested, whatever the match's press rule. It becomes the game's public press at the start
    (in a match with no press, it is deleted then)."""
    if recipients:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Private messages open when the host starts the game.",
        )
    if req.anonymous:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Messages in the waiting room are signed. Anonymous press opens with the game.",
        )
    if req.orders:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Orders cannot be suggested before the game starts.",
        )


def _check_rate(game_id: str, power: PowerId) -> None:
    try:
        _PRESS_RATE_LIMITER.consume((game_id, power))
    except RateLimited:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="You are sending messages too quickly. Wait a moment.",
        ) from None


@router.get(
    "/api/press",
    response_model=PressFeed,
    summary="Read Press",
    description=(
        "The press the caller's power may read, oldest first: all public messages, and the "
        "private messages it sent or received. Anonymous authors are hidden. Once the game is "
        "over every message and author is shown. `after` returns only newer messages. A caller "
        "with no seat (a spectator) gets the public box alone, with `power` null; a private "
        "match then needs its passcode, as with `GET /api/game`."
    ),
)
async def read_press(
    request: Request,
    game_id: str = Query(),
    power: str | None = Query(default=None),
    after: int = Query(default=0, ge=0),
    x_passcode: str | None = Header(default=None),
    current_user: AuthUser | None = Depends(get_current_user),
):
    if is_private_sandbox(game_id):
        raise HTTPException(status_code=404, detail="A private sandbox has no press.")
    # Enforce view access (passcode + strict host ban) before parsing power or checking waiting room.
    viewer = await require_game_viewer(
        game_id, current_user, x_passcode, client=client_address(request)
    )
    game = viewer.game
    gid = game.game_id
    if not is_multiplayer_match(gid):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="Only multiplayer matches have press."
        )
    topo = get_topology(game.map_id)
    requested_power = resolve_requested_power(power, game.map_id, topo)
    seat = viewer.viewer_power(requested_power)
    _refuse_unheld(requested_power, seat)
    messages = await _loaded_press(gid, topo.powers)
    await _preload_event_actors(messages)
    if seat is None:
        _, live_summary = viewer.reverify()
        if in_waiting_room(live_summary):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="The waiting room's chat is for its seated players.",
            )
        return PressFeed(power=None, messages=spectator_feed(messages, after), last_read={})
    cursors = await _loaded_cursors(gid)
    _, live_summary = viewer.reverify()
    if not caller_holds_seat(live_summary, seat, current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Press is for the players seated in this match.",
        )
    return PressFeed(
        power=seat,
        messages=feed_for(messages, seat, after),
        last_read=dict(cursors.get(seat, {})),
    )


def _enforce_send_rules(
    game: GameState,
    summary: MultiplayerGameSummary | None,
    seat: PowerId,
    req: PressPostRequest,
    recipients: list[PowerId],
) -> bool:
    """Enforce surrender and waiting-room/press rules; return whether the match is in waiting room."""
    if seat in game.surrendered_powers:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"{seat} has surrendered and can no longer send press.",
        )
    waiting_room = in_waiting_room(summary)
    if waiting_room:
        _refuse_in_waiting_room(req, recipients)
    else:
        _refuse_by_press_rule(game, recipients)
    return waiting_room


@router.post(
    "/api/press/read",
    response_model=PressReadResponse,
    summary="Mark Press Channel Read",
    description=(
        "Advance the caller's own per-channel read cursor monotonically to `seq` (clamped to "
        "the highest message sequence readable by that seat). Pushes `press_read` to other open "
        "sockets of the same seat and persists to Supabase."
    ),
)
async def mark_press_read(
    req: PressReadRequest,
    game_id: str = Query(),
    current_user: AuthUser | None = Depends(get_current_user),
):
    game, seat = await _press_seat(game_id, req.power, current_user)
    gid = game.game_id
    topo = get_topology(game.map_id)
    channel = normalize_channel_key(req.channel, seat, topo.powers)
    if channel is None:
        raise HTTPException(status_code=422, detail="Invalid press channel.")

    messages = await _loaded_press(gid, topo.powers)
    await _preload_event_actors(messages)
    await _loaded_cursors(gid)
    _reverify_seat(gid, seat, current_user)
    max_seq = max((number_for(m, seat) for m in messages if can_read(m, seat)), default=0)
    clamped = min(req.seq, max_seq)
    if advance_press_cursor(gid, seat, channel, clamped):
        seat_cursors = cursors_for_power(gid, seat)
        await manager.broadcast_press_read(gid, seat, seat_cursors)
        await persist_press_cursors(gid)
    else:
        seat_cursors = cursors_for_power(gid, seat)
    return PressReadResponse(power=seat, last_read=seat_cursors)


@router.post(
    "/api/press",
    response_model=PressMessageView,
    summary="Send Press",
    description=(
        "Post to the public box (no recipients) or to a private thread (recipients). With "
        "`anonymous` the author is hidden (one-to-one anonymous messages go to the recipient's "
        "backchannel). The sender is the caller's own seat. Public press (signed or anonymous), "
        "signed private messages, and one-to-one backchannels may carry `orders` in any active "
        "phase (Movement, Retreats, or Adjustments), which change nobody's real orders. The "
        "match's press rule may refuse private threads (`public`) or all press until the game "
        "is over (`none`) with 403. `quiet` refuses all press during Retreats and Adjustments."
    ),
)
async def send_press(
    req: PressPostRequest,
    game_id: str = Query(),
    current_user: AuthUser | None = Depends(get_current_user),
):
    game, seat = await _press_seat(game_id, req.power, current_user)
    gid = game.game_id
    topo = get_topology(game.map_id)

    body = req.body.strip()
    if not body and not req.orders:
        raise HTTPException(status_code=422, detail="A message cannot be empty.")
    if len(body) > MAX_PRESS_BODY_LENGTH:
        raise HTTPException(
            status_code=422,
            detail=f"A message can be at most {MAX_PRESS_BODY_LENGTH} characters.",
        )
    if invalid := [p for p in req.recipients if p not in topo.power_set]:
        raise HTTPException(
            status_code=422,
            detail=f"Unknown recipient power(s) for map '{game.map_id}': {', '.join(invalid)}.",
        )
    recipients = sorted({p for p in req.recipients if p != seat})
    if req.recipients and not recipients:
        raise HTTPException(status_code=422, detail="You cannot send a message to yourself.")
    summary = GAME_SUMMARIES.get(gid)
    seated = set(summary.participants) if summary else set()
    if empty := [p for p in recipients if p not in seated]:
        raise HTTPException(
            status_code=422,
            detail=f"Nobody holds {', '.join(empty)} yet, so nobody would read it.",
        )
    _enforce_send_rules(game, summary, seat, req, recipients)

    _check_rate(gid, seat)
    existing_messages = await _loaded_press(gid, topo.powers)
    reply_to_id: str | None = None
    if req.reply_to_id:
        target = next((m for m in existing_messages if m.id == req.reply_to_id), None)
        readers = [seat, *recipients] if recipients else list(topo.powers)
        if target is None or not all(can_read(target, p) for p in readers):
            raise HTTPException(
                status_code=422,
                detail="Referenced message was not found.",
            )
        reply_to_id = target.id
    if body:
        await moderate_message(body)

    # Re-verify game presence, seat, surrender, and press rules after awaits (kick/ban/delete/start).
    game, summary = _reverify_seat(gid, seat, current_user)
    waiting_room = _enforce_send_rules(game, summary, seat, req, recipients)

    # Checked after the last await, so the orders are for the turn the message is stamped with.
    orders = build_suggested_orders(game, seat, recipients, req, topo)
    message = await append_and_broadcast_press(
        game,
        sender=seat,
        recipients=recipients,
        all_powers=topo.powers,
        body=body,
        anonymous=req.anonymous,
        orders=orders,
        reply_to_id=reply_to_id,
        waiting_room=waiting_room,
        summary=summary,
    )
    return view_of(message, seat)


@router.post(
    "/api/press/{message_id}/decline",
    response_model=PressMessageView,
    summary="Decline Suggested Orders",
    description=(
        "Record a decline response card inside the same thread as a suggested-orders message."
    ),
)
async def decline_suggested_orders(
    message_id: str,
    game_id: str = Query(),
    power: str | None = Query(default=None),
    current_user: AuthUser | None = Depends(get_current_user),
):
    topo_power_req = None
    game_preview = await _press_match(game_id, current_user)
    topo = get_topology(game_preview.map_id)
    if power is not None:
        from api.admin_utils import resolve_requested_power

        topo_power_req = resolve_requested_power(power, game_preview.map_id, topo)
    game, seat = await _press_seat(game_id, topo_power_req, current_user)
    gid = game.game_id
    _check_rate(gid, seat)
    messages = await _loaded_press(gid, topo.powers)

    # Re-verify game presence and seat after awaits (kick/ban/delete/start).
    game, summary = _reverify_seat(gid, seat, current_user)

    target = next((m for m in messages if m.id == message_id), None)
    if target is None or not can_read(target, seat) or not target.orders:
        raise HTTPException(status_code=404, detail="Suggested orders message not found.")
    if target.sender == seat:
        raise HTTPException(status_code=422, detail="You cannot decline your own suggestion.")
    if target.anonymous:
        raise HTTPException(
            status_code=422,
            detail="Anonymous suggestions cannot be declined.",
        )
    if any(
        m.suggestion_action == "decline" and m.reply_to_id == target.id and m.sender == seat
        for m in messages
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="You have already declined this suggestion.",
        )
    if not target.recipients:
        recipients: list[PowerId] = []
    else:
        thread = {p for p in [target.sender, *target.recipients] if p is not None and p != seat}
        recipients = sorted(thread)
    decline_req = PressPostRequest(power=seat, recipients=recipients, body="")
    waiting_room = _enforce_send_rules(game, summary, seat, decline_req, recipients)
    message = await append_and_broadcast_press(
        game,
        sender=seat,
        recipients=recipients,
        all_powers=topo.powers,
        reply_to_id=target.id,
        suggestion_action="decline",
        waiting_room=waiting_room,
        summary=summary,
    )
    return view_of(message, seat)
