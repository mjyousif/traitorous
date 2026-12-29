"""In-app notices (#683): the bell's feed of what happened in a player's matches while away.

A notice says only what a turn email may say (#494): the match's name, the turn, the reader's own
power, the deadline, and the winner or the powers sharing a draw. Never orders, press, another player's
name or a passcode.
"""

from enum import StrEnum

from pydantic import BaseModel, Field, model_validator

# The most notices one feed page returns, and the most ids one mark-read call takes.
NOTIFICATION_PAGE_SIZE = 50
MAX_MARK_READ_IDS = 100
# The unread count stops here; the bell shows "9+" long before.
MAX_UNREAD_COUNT = 99


class NotificationKind(StrEnum):
    ORDERS_DUE = "orders_due"  # A turn resolved and the reader's power must act now
    GAME_OVER = "game_over"  # The resolution ended the match


class Notification(BaseModel):
    """One notice for the reader, about one match they hold a seat in."""

    id: str
    game_id: str
    kind: NotificationKind
    # The phase now open (orders_due) or the turn that ended the match (game_over).
    turn: str
    game_name: str = ""
    power_name: str = ""
    deadline: float | None = None  # Unix time the phase's clock ends; None without a clock
    winner_name: str | None = None
    draw_powers: list[str] | None = None
    end_year: int | None = None  # Set when the match ended because its end year ran out
    created_at: str
    read: bool = False


class NotificationCountResponse(BaseModel):
    """What the bell shows: how many notices are unread, and for which matches."""

    unread_count: int = 0
    # Lets the client mark a match's notices read while it is on screen (#683).
    unread_game_ids: list[str] = Field(default_factory=list)


class NotificationFeedResponse(NotificationCountResponse):
    notifications: list[Notification] = Field(default_factory=list)
    has_more: bool = False


class MarkNotificationsReadRequest(BaseModel):
    """Mark the caller's own notices read: by id, every notice of one match, or all of them."""

    ids: list[str] = Field(default_factory=list, max_length=MAX_MARK_READ_IDS)
    game_id: str | None = Field(default=None, max_length=64)
    all: bool = False

    @model_validator(mode="after")
    def _exactly_one_target(self) -> "MarkNotificationsReadRequest":
        targets = sum((bool(self.ids), self.game_id is not None, self.all))
        if targets != 1:
            raise ValueError("Give exactly one of ids, game_id or all.")
        return self
