"""Emit non-chat lifecycle, moderation, clock, and admin events into a match's public press feed.

All events are best-effort (a transient press DB outage never rolls back a board or seat mutation),
always public (`recipients=[]`, `anonymous=False`), and inherit `waiting_room=True` while the match
has not yet started so spectators cannot read waiting-room activity before Start.
"""

from typing import Any

from domain.board import PowerId
from domain.game_state import GameState
from domain.press import PressEventKind, PressMessage
from engine.topology.registry import get_topology
from security.rate_limit import RateLimited, SlidingWindowLimiter
from services.press_service import append_and_broadcast_press
from services.waiting_room import in_waiting_room
from storage.press import press_of
from storage.store import GAME_SUMMARIES, is_multiplayer_match
from storage.supabase import SupabaseUnavailable

_THROTTLED_EVENTS = frozenset(
    {
        PressEventKind.CLOCK_PAUSED,
        PressEventKind.CLOCK_RESUMED,
        PressEventKind.CLOCK_EXTENDED,
        PressEventKind.SEAT_JOINED,
        PressEventKind.SEAT_RELEASED,
        PressEventKind.SEAT_CLAIMED_FROM_CD,
    }
)
_EVENT_RATE_LIMITER: SlidingWindowLimiter[tuple[str, PressEventKind, str]] = SlidingWindowLimiter(
    limit=2,
    window=10.0,
)


async def emit_press_event(
    game: GameState,
    event_kind: PressEventKind,
    *,
    sender: PowerId | None = None,
    body: str = "",
    event_data: dict[str, Any] | None = None,
    waiting_room: bool | None = None,
) -> PressMessage | None:
    """Append and broadcast a public system event in the press feed of a multiplayer match."""
    gid = game.game_id
    if not is_multiplayer_match(gid):
        return None
    if event_kind in _THROTTLED_EVENTS:
        actor = str(sender or (event_data or {}).get("actor_id") or "")
        try:
            _EVENT_RATE_LIMITER.consume((gid, event_kind, actor))
        except RateLimited:
            return None
    topo = get_topology(game.map_id)
    try:
        await press_of(gid, all_powers=topo.powers)
    except SupabaseUnavailable:
        return None

    summary = GAME_SUMMARIES.get(gid)
    is_waiting = in_waiting_room(summary) if waiting_room is None else waiting_room
    return await append_and_broadcast_press(
        game,
        sender=sender,
        recipients=[],
        all_powers=topo.powers,
        body=body,
        event_kind=event_kind,
        event_data=event_data,
        waiting_room=is_waiting,
        summary=summary,
    )
