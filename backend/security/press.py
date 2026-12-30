"""Who may read a press message, and what they see of it.

A message is public (no recipients), which every seated player reads, or a private thread
message (recipients), which the sender and the recipients read. Either may be `anonymous`: the
same readers, but nobody is told who wrote it.

An anonymous author is hidden from everyone but themself, the host included. In a group thread
(two or more recipients), a hidden author's message lists the whole thread as its recipients,
author included, since the real list leaves out exactly the author. In a one-to-one anonymous
message (one recipient), `recipients` stays just that recipient so the sender is not revealed.

A spectator (someone watching with no seat) reads the public box alone, numbered by
`PressMessage.public_number`, so the gaps private press would leave never show. An anonymous public
author stays hidden from them. A spectator never reads a private message and never sends.

The `seq` a player is sent numbers the messages they may read 1, 2, 3... (`PressMessage.numbers`),
never the game-wide count, whose gaps would show how much private press the others exchange.
Press visibility, anonymity, and numbering never change when the game ends.
"""

from typing import Any

from domain.board import PowerId
from domain.press import PressMessage, PressMessageView
from storage.profiles import resolve_display_name


def _public_event_data(event_data: dict[str, Any]) -> dict[str, Any]:
    """Strip internal `actor_id` from event payloads and resolve `username` at read time."""
    if not event_data:
        return {}
    out = dict(event_data)
    actor_id = out.pop("actor_id", None)
    if isinstance(actor_id, str) and actor_id and "username" not in out:
        fallback = out.get("guest_name") if isinstance(out.get("guest_name"), str) else None
        out["username"] = resolve_display_name(actor_id, fallback=fallback)
    out.pop("guest_name", None)
    return out


def can_read(message: PressMessage, viewer: PowerId) -> bool:
    if not message.recipients:
        return True
    return viewer == message.sender or viewer in message.recipients


def number_for(message: PressMessage, viewer: PowerId) -> int:
    """The `seq` `viewer` is sent for `message`: its place in their own feed."""
    return message.numbers.get(viewer, 0)


def _thread_of(message: PressMessage) -> list[PowerId]:
    """Every power in a message's thread, the sender included; empty for public press."""
    if not message.recipients:
        return []
    if message.sender is None:
        return sorted(set(message.recipients))
    return sorted({message.sender, *message.recipients})


def _build_press_view(
    message: PressMessage,
    *,
    seq: int,
    recipients: list[PowerId],
    author_shown: bool,
) -> PressMessageView:
    return PressMessageView(
        id=message.id,
        seq=seq,
        sender=message.sender if author_shown else None,
        anonymous=message.anonymous,
        recipients=recipients,
        body=message.body,
        sent_at=message.sent_at,
        season=message.season,
        year=message.year,
        phase=message.phase,
        orders=[order.model_copy() for order in message.orders],
        reply_to_id=message.reply_to_id,
        draw_powers=list(message.draw_powers),
        draw_action=message.draw_action,
        suggestion_action=message.suggestion_action,
        event_kind=message.event_kind,
        event_data=_public_event_data(message.event_data),
        waiting_room=message.waiting_room,
        seat_since=message.seat_since if author_shown else None,
    )


def view_of(message: PressMessage, viewer: PowerId) -> PressMessageView:
    """The copy of `message` that `viewer` may be sent. Call `can_read` first."""
    author_shown = message.sender is not None and (
        not message.anonymous or viewer == message.sender
    )
    if not author_shown and len(message.recipients) >= 2:
        recipients = _thread_of(message)
    else:
        recipients = list(message.recipients)
    return _build_press_view(
        message,
        seq=number_for(message, viewer),
        recipients=recipients,
        author_shown=author_shown,
    )


def feed_for(
    messages: list[PressMessage], viewer: PowerId, after: int = 0
) -> list[PressMessageView]:
    """Every message `viewer` may read numbered after `after` in their own feed, oldest first."""
    return [
        view_of(message, viewer)
        for message in messages
        if can_read(message, viewer) and number_for(message, viewer) > after
    ]


def spectator_view(message: PressMessage) -> PressMessageView:
    """The copy of a public message a spectator may be sent. Never call it for a private one."""
    if message.recipients:
        raise ValueError("A spectator never reads a private message.")
    return _build_press_view(
        message,
        seq=message.public_number,
        recipients=[],
        author_shown=message.sender is not None and not message.anonymous,
    )


def spectator_feed(messages: list[PressMessage], after: int = 0) -> list[PressMessageView]:
    """Every public message numbered after `after` among public messages, oldest first."""
    return [
        spectator_view(message)
        for message in messages
        if not message.recipients and message.public_number > after
    ]
