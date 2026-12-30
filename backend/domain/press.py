"""Press: the messages players send each other in a match (the public box and private threads, signed or anonymous)."""

from collections.abc import Collection, Sequence
from enum import StrEnum
from typing import Any

from domain.board import PowerId
from domain.orders import Order
from pydantic import BaseModel, Field

MAX_PRESS_BODY_LENGTH = 1000


class PressEventKind(StrEnum):
    """Non-chat game lifecycle and moderation events recorded in the public press feed."""

    SEAT_JOINED = "seat_joined"
    SEAT_CLAIMED_FROM_CD = "seat_claimed_from_cd"
    SEAT_RELEASED = "seat_released"
    PLAYER_SURRENDERED = "player_surrendered"
    MATCH_STARTED = "match_started"
    PLAYER_KICKED = "player_kicked"
    PLAYER_BANNED = "player_banned"
    PLAYER_UNBANNED = "player_unbanned"
    ADMIN_ACTION = "admin_action"
    GAME_OVER = "game_over"
    CLOCK_PAUSED = "clock_paused"
    CLOCK_RESUMED = "clock_resumed"
    CLOCK_EXTENDED = "clock_extended"


def normalize_channel_key(
    channel: str,
    seat: PowerId,
    power_order: Sequence[PowerId],
) -> str | None:
    """Validate and canonicalize a press channel key (`public`, `backchannel`, or `POWER+POWER...`)."""
    if channel in ("public", "backchannel"):
        return channel
    parts = channel.split("+")
    if len(parts) < 2:
        return None
    part_set = set(parts)
    if len(part_set) != len(parts):
        return None
    valid_powers = set(power_order)
    if not part_set <= valid_powers or seat not in part_set:
        return None
    return "+".join(p for p in power_order if p in part_set)


class _PressMessageBase(BaseModel):
    """Fields shared verbatim between stored `PressMessage` and viewer-facing `PressMessageView`."""

    id: str
    # In `PressMessage` this counts up within the game and stays on the server (its gaps would
    # show a player how much private press the others exchange). In `PressMessageView`,
    # `security.press.view_of` replaces it with the reader's own feed number (`numbers[viewer]`
    # or `public_number`).
    seq: int
    body: str
    sent_at: str
    season: str
    year: int
    phase: str
    orders: list[Order] = Field(default_factory=list)
    reply_to_id: str | None = None
    draw_powers: list[PowerId] = Field(default_factory=list)
    draw_action: str | None = None
    # Suggestion response action ("decline") for suggested-order response cards.
    suggestion_action: str | None = None
    # Non-chat lifecycle/system event kind and structured non-PII payload (always public).
    event_kind: PressEventKind | None = None
    event_data: dict[str, Any] = Field(default_factory=dict)
    waiting_room: bool = False
    seat_since: str | None = None


class PressMessage(_PressMessageBase):
    """A message as the server keeps it. `sender` is always the real author, so never send this
    to a client: `security.press.view_of` makes the copy a given player may see."""

    # The message's place in each reader's own feed (1, 2, 3...), set when it is sent. This is
    # the `seq` a reader is sent.
    numbers: dict[PowerId, int] = Field(default_factory=dict)
    # A public message's place among the public messages alone (1, 2, 3...), which is the `seq` a
    # spectator is sent. 0 for a private message, which a spectator never reads.
    public_number: int = 0
    # None for seatless system/host event entries (e.g. unseated admin action, match start).
    sender: PowerId | None = None
    anonymous: bool = False
    # Empty for public press. Otherwise the powers it was sent to, never including the sender.
    recipients: list[PowerId] = Field(default_factory=list)

    def readers(self, all_powers: Collection[PowerId]) -> set[PowerId]:
        """Who may read it."""
        if not self.recipients:
            return set(all_powers)
        if self.sender is None:
            return set(self.recipients)
        return {self.sender, *self.recipients}


def number_messages(messages: list[PressMessage], all_powers: Collection[PowerId]) -> None:
    """Give each message that has no `numbers` yet its place in each reader's feed, and each
    public message that has no `public_number` yet its place among public messages, counting on
    from the messages before it. `messages` is in `seq` order. Press saved before either kind of
    numbering existed is numbered the same way when it is loaded."""
    last: dict[PowerId, int] = {}
    last_public = 0
    for message in messages:
        if not message.numbers:
            message.numbers = {p: last.get(p, 0) + 1 for p in message.readers(all_powers)}
        last.update(message.numbers)
        if not message.recipients:
            if not message.public_number:
                message.public_number = last_public + 1
            last_public = message.public_number


class PressMessageView(_PressMessageBase):
    """A message as one player sees it. `sender` is None while an anonymous author is hidden."""

    sender: PowerId | None
    anonymous: bool
    # Who it was sent to. While an anonymous author is hidden in a group thread, this lists every
    # power in the thread instead (author included), since the real list leaves out the author.
    # For a one-to-one anonymous message, it lists only the recipient.
    recipients: list[PowerId]


class PressFeed(BaseModel):
    """What `GET /api/press` answers: the messages the caller's power may read, oldest first.

    For a spectator (a viewer with no seat) `power` is None and the feed is the public box alone.
    """

    power: PowerId | None
    messages: list[PressMessageView]
    last_read: dict[str, int] = Field(default_factory=dict)


class PressReadRequest(BaseModel):
    """Marks a press channel read up to `seq` in the caller's own feed."""

    power: PowerId
    channel: str = Field(min_length=1, max_length=128)
    seq: int = Field(ge=0)


class PressReadResponse(BaseModel):
    """Confirmed per-channel read cursors for the caller's seat."""

    power: PowerId
    last_read: dict[str, int] = Field(default_factory=dict)


class PressPostRequest(BaseModel):
    # The seat the caller is writing from. It only picks among the caller's own seats.
    power: PowerId
    # Empty posts to the public box. Otherwise a private message to these powers.
    recipients: list[PowerId] = Field(default_factory=list)
    anonymous: bool = False
    # May be empty when `orders` are attached.
    body: str = Field(max_length=MAX_PRESS_BODY_LENGTH * 4)
    # Suggested orders, for public press, a signed private thread, or a one-to-one backchannel.
    orders: list[Order] = Field(default_factory=list)
    # Optional ID of an earlier press message this suggestion was edited from.
    reply_to_id: str | None = Field(default=None, max_length=128)
