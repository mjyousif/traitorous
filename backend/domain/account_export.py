"""A player's copy of their own data (`GET /api/account/export`, #693).

Everything here is something the player could already see in the app: their account, their own
seats, the press each seat reads (as `security.press.view_of` shows it), the orders their seats
gave in resolved phases, the admin actions they took as host, and their saved sandboxes. It never
names another account: no other player's email or account id.
"""

from typing import Any

from domain.board import PowerId, Unit
from domain.game_rules import GameRules
from domain.game_state import AdminActionLogEntry
from domain.orders import Order
from domain.press import PressMessageView
from pydantic import BaseModel, Field

EXPORT_FORMAT_VERSION = 1


class ExportedAccount(BaseModel):
    user_id: str
    email: str | None = None
    username: str | None = None
    portrait_url: str | None = None
    created_at: str | None = None
    # Supabase Auth `user_metadata`: the account's saved display settings and sign-in provider
    # details (name, picture) it was created with.
    user_metadata: dict[str, Any] = Field(default_factory=dict)


class ExportedTurnOrders(BaseModel):
    """The orders one of the player's seats gave in a resolved phase."""

    season: str
    year: int
    phase: str
    orders: list[Order] = Field(default_factory=list)


class ExportedSeat(BaseModel):
    power: PowerId
    joined_at: str
    surrendered: bool = False
    surrendered_at: str | None = None
    hidden_at: str | None = None
    # won, drew, lost, surrendered, or in_progress.
    result: str
    press: list[PressMessageView] = Field(default_factory=list)
    orders: list[ExportedTurnOrders] = Field(default_factory=list)


class ExportedGame(BaseModel):
    game_id: str
    name: str
    map_id: str
    status: str
    created_at: str
    completed_at: str | None = None
    season: str
    year: int
    phase: str
    is_private: bool = False
    is_host: bool = False
    winner: PowerId | None = None
    draw_powers: list[PowerId] = Field(default_factory=list)
    rules: GameRules = Field(default_factory=GameRules)
    seats: list[ExportedSeat] = Field(default_factory=list)
    admin_actions: list[AdminActionLogEntry] = Field(default_factory=list)


class ExportedSandbox(BaseModel):
    game_id: str
    name: str
    map_id: str
    created_at: str
    season: str
    year: int
    phase: str
    units: list[Unit] = Field(default_factory=list)
    ownership: dict[str, PowerId] = Field(default_factory=dict)
    orders: dict[str, Order] = Field(default_factory=dict)


class AccountExport(BaseModel):
    format_version: int = EXPORT_FORMAT_VERSION
    exported_at: str
    account: ExportedAccount
    games: list[ExportedGame] = Field(default_factory=list)
    sandboxes: list[ExportedSandbox] = Field(default_factory=list)
