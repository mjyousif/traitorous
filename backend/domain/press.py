"""Press: the messages players send each other in a match (the public box and private threads, signed or anonymous)."""

from collections.abc import Collection, Sequence

from domain.board import PowerId
from domain.orders import Order
from pydantic import BaseModel, Field

MAX_PRESS_BODY_LENGTH = 1000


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


class PressMessage(BaseModel):
    """A message as the server keeps it. `sender` is always the real author, so never send this
    to a client: `security.press.view_of` makes the copy a given player may see."""

    id: str
    # Counts up within the game. It stays on the server: its gaps would show a player how much
    # private press the others exchange.
    seq: int
    # The message's place in each reader's own feed (1, 2, 3...), set when it is sent. This is
    # the `seq` a reader is sent.
    numbers: dict[PowerId, int] = Field(default_factory=dict)
    # A public message's place among the public messages alone (1, 2, 3...), which is the `seq` a
    # spectator is sent. 0 for a private message, which a spectator never reads.
    public_number: int = 0
    sender: PowerId
    anonymous: bool = False
    # Empty for public press. Otherwise the powers it was sent to, never including the sender.
    recipients: list[PowerId] = Field(default_factory=list)
    body: str
    sent_at: str
    # The turn it was sent in.
    season: str
    year: int
    phase: str
    # A suggestion: orders the sender proposes for this turn (Movement, Retreats, or Adjustments).
    # In public press, for any unit or build slot on the board; in a signed thread, for units or
    # build slots of the sender and the recipients; in a one-to-one anonymous backchannel, only
    # for those of the recipient. Empty for a plain message. It is only what the sender attached:
    # it is never read from the game's orders and never written to them.
    orders: list[Order] = Field(default_factory=list)
    # Optional ID of an earlier press message this suggestion replies to / counter-suggests.
    reply_to_id: str | None = None
    # Powers included when this message announces a draw proposal.
    draw_powers: list[PowerId] = Field(default_factory=list)
    # Draw lifecycle action ("propose", "accept", or "decline") for draw press cards.
    draw_action: str | None = None
    # Sent in the waiting room, before the host started the game. Such a message is public and
    # signed, and spectators read it only once the game has started.
    waiting_room: bool = False
    # When the sender took the seat they wrote from (`GameParticipant.joined_at`), stamped on
    # every press message so clients can tell a former holder's messages from the current one's
    # (and in a drawn waiting room, identify the sign-up that wrote each message).
    seat_since: str | None = None

    def readers(self, all_powers: Collection[PowerId]) -> set[PowerId]:
        """Who may read it."""
        if not self.recipients:
            return set(all_powers)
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


class PressMessageView(BaseModel):
    """A message as one player sees it. `sender` is None while an anonymous author is hidden."""

    id: str
    # Its place in this player's own feed, counting from 1.
    seq: int
    sender: PowerId | None
    anonymous: bool
    # Who it was sent to. While an anonymous author is hidden in a group thread, this lists every
    # power in the thread instead (author included), since the real list leaves out the author.
    # For a one-to-one anonymous message, it lists only the recipient.
    recipients: list[PowerId]
    body: str
    sent_at: str
    season: str
    year: int
    phase: str
    orders: list[Order] = Field(default_factory=list)
    reply_to_id: str | None = None
    draw_powers: list[PowerId] = Field(default_factory=list)
    draw_action: str | None = None
    waiting_room: bool = False
    seat_since: str | None = None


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
