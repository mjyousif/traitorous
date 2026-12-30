"""Shared press message construction, persistence, and broadcast orchestration."""

import uuid
from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Any

from domain.board import PowerId
from domain.game_state import GameState, MultiplayerGameSummary
from domain.orders import Order
from domain.press import PressEventKind, PressMessage
from storage.press import add_press, next_press_seq, persist_press
from storage.store import GAME_SUMMARIES
from ws.connection_manager import manager


async def append_and_broadcast_press(
    game: GameState,
    *,
    sender: PowerId | None,
    recipients: list[PowerId],
    all_powers: Sequence[PowerId],
    body: str = "",
    anonymous: bool = False,
    orders: list[Order] | None = None,
    reply_to_id: str | None = None,
    waiting_room: bool = False,
    draw_powers: list[PowerId] | None = None,
    draw_action: str | None = None,
    suggestion_action: str | None = None,
    event_kind: PressEventKind | None = None,
    event_data: dict[str, Any] | None = None,
    summary: MultiplayerGameSummary | None = None,
) -> PressMessage:
    """Build, sequence, append, broadcast, and persist a `PressMessage`."""
    gid = game.game_id
    resolved_summary = summary if summary is not None else GAME_SUMMARIES.get(gid)
    seat_since = (
        resolved_summary.participants[sender].joined_at
        if (sender is not None and resolved_summary and sender in resolved_summary.participants)
        else None
    )
    # No await between reading the next sequence number and adding the message, so no two share one.
    message = PressMessage(
        id=str(uuid.uuid4()),
        seq=next_press_seq(gid),
        sender=sender,
        anonymous=anonymous,
        recipients=recipients,
        body=body,
        sent_at=datetime.now(UTC).isoformat(),
        season=game.season,
        year=game.year,
        phase=game.phase,
        orders=orders or [],
        reply_to_id=reply_to_id,
        waiting_room=waiting_room,
        draw_powers=draw_powers or [],
        draw_action=draw_action,
        suggestion_action=suggestion_action,
        event_kind=event_kind,
        event_data=dict(event_data) if event_data else {},
        seat_since=seat_since,
    )
    add_press(gid, message, all_powers=all_powers)
    await manager.broadcast_press(gid, message)
    await persist_press(gid)
    return message
