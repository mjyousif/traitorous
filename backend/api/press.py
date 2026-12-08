"""FastAPI router for press: the public box and private threads of a match, signed or anonymous."""

import time
import uuid
from collections import defaultdict, deque
from datetime import datetime, timezone

from domain.board import PowerId, UnitType, validate_power_id
from domain.game_state import GameState
from domain.orders import Order, OrderType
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
from engine.adjudicator.resolver import compute_current_builds
from engine.game_over import is_game_over
from engine.order_utils import (
    build_slot_power,
    build_slot_province,
    fleet_coast,
    normalize_unit_order,
)
from engine.topology.board import BoardTopology
from engine.topology.registry import get_topology
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, status
from security.auth import AuthUser, get_current_user
from security.passcode import client_address
from security.press import can_read, feed_for, number_for, spectator_feed, view_of
from security.secrecy import require_view_access, viewer_power_for
from services.moderation import moderate_message
from services.order_guards import validate_order_references
from services.waiting_room import in_waiting_room
from storage.press import add_press, next_press_seq, persist_press, press_of
from storage.press_cursors import (
    advance_press_cursor,
    cursors_for_power,
    persist_press_cursors,
    press_cursors_of,
)
from storage.store import (
    GAME_SUMMARIES,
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
_recent_posts: dict[tuple[str, PowerId], deque[float]] = defaultdict(deque)

# What a suggestion may hold, by phase and target kind.
PHASE_UNIT_ORDER_TYPES: dict[str, set[OrderType]] = {
    "Movement": {OrderType.HOLD, OrderType.MOVE, OrderType.SUPPORT, OrderType.CONVOY},
    "Retreats": {OrderType.RETREAT, OrderType.DISBAND},
    "Adjustments": {OrderType.DISBAND},
}
BUILD_SLOT_ORDER_TYPES = {OrderType.BUILD, OrderType.WAIVE}
SUGGESTABLE_ORDER_TYPES = set().union(*PHASE_UNIT_ORDER_TYPES.values()) | BUILD_SLOT_ORDER_TYPES


async def _press_match(game_id: str | None) -> GameState:
    """The multiplayer match whose press is asked for. A sandbox has none."""
    if is_private_sandbox(game_id):
        raise HTTPException(status_code=404, detail="A private sandbox has no press.")
    game = await resolve_game(game_id)
    if not is_multiplayer_match(game.game_id):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="Only multiplayer matches have press."
        )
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
    spectator or a host without a seat is refused."""
    game = await _press_match(game_id)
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


def _refuse_by_press_rule(game: GameState, recipients: list[PowerId]) -> None:
    """The host's press rule (`GameRules.press`), picked when the match was created. Once the
    game is over the public box opens under every rule, so players can talk about the game."""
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
    now = time.monotonic()
    recent = _recent_posts[(game_id, power)]
    while recent and now - recent[0] > RATE_LIMIT_WINDOW_SECONDS:
        recent.popleft()
    if len(recent) >= RATE_LIMIT_MESSAGES:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="You are sending messages too quickly. Wait a moment.",
        )
    recent.append(now)


def _suggested_orders(
    game: GameState,
    seat: PowerId,
    recipients: list[PowerId],
    req: PressPostRequest,
    topology: BoardTopology,
) -> list[Order]:
    """The orders a suggestion will carry, checked and rebuilt from the units or build slots they
    are for."""
    if not req.orders:
        return []
    if req.anonymous and len(recipients) > 1:
        raise HTTPException(
            status_code=422,
            detail="Orders can only be suggested in public press, a signed private message, or a one-to-one backchannel.",
        )
    if is_game_over(game) or game.phase not in PHASE_UNIT_ORDER_TYPES:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Orders cannot be suggested in the current game state or phase.",
        )

    provinces = topology.provinces
    if not recipients:
        members = set(topology.powers)
    elif req.anonymous:
        members = set(recipients)
    else:
        members = {seat, *recipients}

    builds = (
        game.builds
        if game.phase != "Adjustments" or game.builds is not None
        else compute_current_builds(game.units, game.ownership, game.year, topology=topology)
    )
    units = {u.id: u for u in game.units}
    orders: dict[str, Order] = {}
    for order in req.orders:
        if order.unit_id in orders:
            raise HTTPException(
                status_code=422, detail=f"{order.unit_id} has more than one suggested order."
            )
        if order.unit_id.startswith("BUILD_"):
            if game.phase != "Adjustments":
                raise HTTPException(
                    status_code=422,
                    detail="Build slots can only be suggested during Adjustments.",
                )
            slot_power = build_slot_power(order.unit_id)
            home = build_slot_province(order.unit_id)
            b_info = (builds or {}).get(slot_power, {}) if slot_power else {}
            valid_slot = (
                slot_power is not None
                and home is not None
                and home in provinces
                and (
                    order.unit_id in game.orders
                    or (b_info.get("count", 0) > 0 and home in b_info.get("homes", []))
                )
            )
            if not valid_slot or slot_power is None or home is None:
                raise HTTPException(
                    status_code=422,
                    detail=f"There is no build slot {order.unit_id} this phase.",
                )
            if slot_power not in members:
                detail = (
                    f"{order.unit_id} belongs to {slot_power}; anonymous backchannel "
                    "suggestions may only include the recipient's units."
                    if req.anonymous
                    else f"{order.unit_id} belongs to {slot_power}, who is not in this thread."
                )
                raise HTTPException(status_code=422, detail=detail)
            if order.order_type not in BUILD_SLOT_ORDER_TYPES:
                raise HTTPException(
                    status_code=422,
                    detail=f"A {order.order_type.value} order cannot be suggested for a build slot.",
                )
            if order.order_type == OrderType.BUILD:
                if order.unit_type == UnitType.FLEET:
                    if provinces[home].type == "LAND":
                        raise HTTPException(
                            status_code=422,
                            detail=f"Cannot build a fleet in inland province '{home}'.",
                        )
                    if order.origin_coast and order.origin_coast not in provinces[home].coasts:
                        raise HTTPException(
                            status_code=400,
                            detail=f"'{home}' has no coast '{order.origin_coast}'.",
                        )
                    origin_coast = fleet_coast(UnitType.FLEET, provinces[home], order.origin_coast)
                else:
                    origin_coast = None
            else:
                origin_coast = None

            orders[order.unit_id] = Order(
                unit_id=order.unit_id,
                power=slot_power,
                unit_type=UnitType.ARMY if order.order_type == OrderType.WAIVE else order.unit_type,
                origin=home,
                origin_coast=origin_coast,
                order_type=order.order_type,
                via_convoy=False,
                is_explicit=True,
            )
            continue

        unit = units.get(order.unit_id)
        if unit is None:
            raise HTTPException(status_code=422, detail=f"There is no unit {order.unit_id}.")
        if unit.power not in members:
            detail = (
                f"{order.unit_id} belongs to {unit.power}; anonymous backchannel "
                "suggestions may only include the recipient's units."
                if req.anonymous
                else f"{order.unit_id} belongs to {unit.power}, who is not in this thread."
            )
            raise HTTPException(status_code=422, detail=detail)
        if order.order_type not in PHASE_UNIT_ORDER_TYPES[game.phase]:
            raise HTTPException(
                status_code=422,
                detail=f"A {order.order_type.value} order cannot be suggested during {game.phase}.",
            )
        if game.phase == "Retreats":
            if not unit.is_dislodged:
                raise HTTPException(
                    status_code=422,
                    detail=f"{order.unit_id} is not dislodged.",
                )
            if order.order_type == OrderType.RETREAT and not order.target:
                raise HTTPException(
                    status_code=422,
                    detail=f"A RETREAT order for {order.unit_id} needs a target province.",
                )
        validate_order_references(order, topology=topology)
        suggested = normalize_unit_order(order, unit)
        suggested.is_explicit = True
        orders[unit.id] = suggested
    return list(orders.values())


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
    game = await _press_match(game_id)
    gid = game.game_id
    topo = get_topology(game.map_id)
    requested_power: str | None = None
    if power is not None:
        try:
            requested_power = validate_power_id(power)
        except ValueError as ex:
            raise HTTPException(status_code=422, detail=str(ex)) from ex
        if requested_power not in topo.power_set:
            raise HTTPException(
                status_code=422,
                detail=f"Power '{requested_power}' does not exist on map '{game.map_id}'.",
            )
    seat = viewer_power_for(gid, current_user, requested_power)
    _refuse_unheld(requested_power, seat)
    if seat is None:
        if in_waiting_room(GAME_SUMMARIES.get(gid)):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="The waiting room's chat is for its seated players.",
            )
        require_view_access(gid, current_user, x_passcode, client=client_address(request))
        messages = await _loaded_press(gid, topo.powers)
        return PressFeed(power=None, messages=spectator_feed(messages, after), last_read={})
    messages = await _loaded_press(gid, topo.powers)
    cursors = await _loaded_cursors(gid)
    return PressFeed(
        power=seat,
        messages=feed_for(messages, seat, after),
        last_read=dict(cursors.get(seat, {})),
    )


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
    await _loaded_cursors(gid)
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
        "is over (`none`) with 403."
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
    # Checked after the last await, so the orders are for the turn the message is stamped with.
    orders = _suggested_orders(game, seat, recipients, req, topo)
    # No await between reading the next number and adding the message, so no two share one.
    message = PressMessage(
        id=str(uuid.uuid4()),
        seq=next_press_seq(gid),
        sender=seat,
        anonymous=req.anonymous,
        recipients=recipients,
        body=body,
        sent_at=datetime.now(timezone.utc).isoformat(),
        season=game.season,
        year=game.year,
        phase=game.phase,
        orders=orders,
        reply_to_id=reply_to_id,
        waiting_room=waiting_room,
        seat_since=summary.participants[seat].joined_at if waiting_room and summary else None,
    )
    add_press(gid, message, all_powers=topo.powers)

    await manager.broadcast_press(gid, message)
    await persist_press(gid)
    return view_of(message, seat)
