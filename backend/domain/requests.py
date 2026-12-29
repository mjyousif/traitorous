"""Request and response bodies for the HTTP API and WebSocket messages."""

from functools import cache
from typing import Literal
from zoneinfo import available_timezones

from domain.board import PowerId, ProvinceInfo, Unit
from domain.game_rules import GameRules
from domain.game_state import (
    ClockMode,
    GameBan,
    GameState,
    MultiplayerGameSummary,
    TimerChoice,
    TimerSettings,
    TurnHistoryEntry,
)
from domain.ids import DEFAULT_MAP_ID
from domain.issues import ValidationIssue
from domain.orders import Order
from pydantic import BaseModel, Field, model_validator


class OrderSubmissionRequest(BaseModel):
    power: PowerId
    orders: list[Order]
    turn: str | None = None  # See SingleOrderUpdateRequest.turn


class SetPowerRequest(BaseModel):
    power: PowerId


class SandboxRewindRequest(BaseModel):
    snapshot_index: int = Field(ge=0)


class SingleOrderUpdateRequest(BaseModel):
    order: Order
    active_power: PowerId | None = None
    # The turn the player was looking at, e.g. "Spring 1901 Movement". A request for an older
    # turn is refused, because a clock can resolve the phase while it is on its way.
    turn: str | None = None


class FinalizeRequest(BaseModel):
    power: PowerId
    force: bool = False
    turn: str | None = None  # See SingleOrderUpdateRequest.turn


class TimerVoteRequest(BaseModel):
    power: PowerId
    choice: TimerChoice = Field(pattern=r"^(pause|[1-9][0-9]{0,5})$")


class TimerDeadlineRequest(BaseModel):
    """
    The host sets when the clock runs out (issue #393). Give exactly one: how long is left from
    now, a change to the running deadline, or a wall-clock Unix time.
    """

    seconds_left: float | None = Field(default=None, allow_inf_nan=False)
    adjust_seconds: float | None = Field(default=None, allow_inf_nan=False)
    deadline: float | None = Field(default=None, allow_inf_nan=False)

    @model_validator(mode="after")
    def _exactly_one(self) -> "TimerDeadlineRequest":
        given = [
            v for v in (self.seconds_left, self.adjust_seconds, self.deadline) if v is not None
        ]
        if len(given) != 1:
            raise ValueError("Give exactly one of seconds_left, adjust_seconds or deadline.")
        return self


class TimerToggleRequest(BaseModel):
    """Ready up for a paused game, or ask for more time. `active=False` takes it back."""

    power: PowerId
    active: bool = True


class FinalizeResponse(BaseModel):
    finalized: bool
    requires_confirmation: bool
    issues: list[ValidationIssue]
    state: GameState


class ScenarioRequest(BaseModel):
    scenario_id: str
    active_power: PowerId | None = None
    map_id: str | None = None


class SeedScenarioRequest(BaseModel):
    scenario_id: str
    game_id: str
    active_power: PowerId | None = None
    map_id: str | None = None


MAX_GAME_NAME_LENGTH = 80
MAX_PASSCODE_LENGTH = 64


class CreateGameRequest(BaseModel):
    name: str = Field(max_length=MAX_GAME_NAME_LENGTH)
    # The host's country. Required unless the countries are drawn (`GameRules.assignment`).
    creator_power: PowerId | None = None
    map_id: str = DEFAULT_MAP_ID
    user_id: str = "guest"
    display_name: str | None = None
    is_private: bool = False
    passcode: str | None = Field(default=None, max_length=MAX_PASSCODE_LENGTH)
    # The options picked on the new game page; the defaults are a classic game.
    rules: GameRules = Field(default_factory=GameRules)
    # The pace (#436). By default no clock starts with the game, as before the page had a Pace card.
    clock: TimerSettings = Field(default_factory=lambda: TimerSettings(mode=ClockMode.OFF))


class JoinGameRequest(BaseModel):
    # The seat to claim. Left out (or ignored) to sign up to a game whose countries are drawn at
    # Start, which picks the seat itself.
    power: PowerId | None = None
    user_id: str = "guest"
    display_name: str | None = None
    passcode: str | None = None


class ReleaseSeatRequest(BaseModel):
    user_id: str | None = None
    power: PowerId | None = None


class HideGameRequest(BaseModel):
    user_id: str | None = None
    power: PowerId | None = None


class StartGameRequest(BaseModel):
    """The host starts a match from its waiting room. `user_id` names a seat without an account
    (local development only, as joining does)."""

    user_id: str | None = None


class KickParticipantRequest(BaseModel):
    """The host frees a player's seat in the waiting room or mid-match without banning them."""

    power: PowerId
    user_id: str | None = None


class BanParticipantRequest(BaseModel):
    """The host bans a player from the match (by seat `power` or `target_user_id`)."""

    power: PowerId | None = None
    target_user_id: str | None = None
    user_id: str | None = None


class UnbanParticipantRequest(BaseModel):
    """The host lifts an active ban for `target_user_id`."""

    target_user_id: str
    user_id: str | None = None


class GameBansResponse(BaseModel):
    bans: list[GameBan]


class SurrenderRequest(BaseModel):
    power: PowerId
    user_id: str | None = None


class DrawProposeRequest(BaseModel):
    """Propose a draw: `power` is the caller's own seat. A draw is shared by every power still in
    the game, which the server works out; `powers` may name the others, but must name them all."""

    power: PowerId
    powers: list[PowerId] = Field(default_factory=list, max_length=64)


class DrawResponseRequest(BaseModel):
    """Accept or decline the draw on the table for `power`, the caller's own seat."""

    power: PowerId


class NewSandboxRequest(BaseModel):
    name: str = ""
    display_name: str | None = None
    map_id: str | None = None
    inactive_powers: list[PowerId] = Field(default_factory=list)


class SaveSandboxRequest(BaseModel):
    name: str
    user_id: str
    display_name: str | None = None


class AuthUser(BaseModel):
    user_id: str
    is_authenticated: bool = True


class AdminRollbackRequest(BaseModel):
    snapshot_index: int | None = None


class AdminSetTurnRequest(BaseModel):
    season: str
    year: int
    phase: str


class AdminAcknowledgeRequest(BaseModel):
    entry_ids: list[str] | None = None
    power: PowerId | None = None


class AdminBatchBoardEditRequest(BaseModel):
    expected_revision: int
    expected_season: str
    expected_year: int
    expected_phase: str
    units: list[Unit]
    ownership: dict[str, PowerId]
    orders: dict[str, Order] | None = None


class AdminStatusResponse(BaseModel):
    is_creator: bool
    can_rollback: bool
    history_count: int
    history_entries: list[TurnHistoryEntry] = Field(default_factory=list)
    creator_id: str | None = None


class GameBootstrapResponse(BaseModel):
    state: GameState
    provinces: dict[str, ProvinceInfo]
    summary: MultiplayerGameSummary | None = None


class LobbyGameRow(BaseModel):
    """One public game in the lobby browser. It names players only by display name, never email."""

    game_id: str
    name: str
    map_id: str = DEFAULT_MAP_ID
    status: str
    season: str
    year: int
    phase: str
    host_name: str
    created_at: str
    last_moved_at: str
    claimed_powers: list[PowerId]
    open_powers: list[PowerId]
    # A waiting room whose countries are drawn at Start: its seats are a pool's places, not
    # countries, so a row shows how full the pool is and the country filter skips it.
    draw_pending: bool = False
    end_year: int | None = None  # `GameRules.end_year`: the last year played, if the host set one


class LobbyBrowsePage(BaseModel):
    games: list[LobbyGameRow]
    total: int
    page: int
    page_size: int


class UpdateProfileRequest(BaseModel):
    display_name: str


class UpdateProfileResponse(BaseModel):
    status: str
    display_name: str
    updated_games: int


class UpdateFullNameRequest(BaseModel):
    full_name: str | None = None


class UpdateFullNameResponse(BaseModel):
    status: str
    full_name: str | None = None


class UpdatePortraitRequest(BaseModel):
    portrait_id: str | None = None


class UpdatePortraitResponse(BaseModel):
    status: str
    avatar_url: str | None = None


class DeleteAccountResponse(BaseModel):
    """What deleting an account did: live matches left, finished seats kept, games removed."""

    status: str
    vacated_games: int = 0
    detached_games: int = 0
    deleted_games: int = 0


class NotificationSettingsResponse(BaseModel):
    """The caller's notification channel settings (#494, #831), and whether email delivery is on."""

    email_on_adjudication: bool = True
    push_on_adjudication: bool = False
    timezone: str | None = None
    delivery_enabled: bool = False


@cache
def _known_timezones() -> frozenset[str]:
    """Cached IANA timezone set so request validation does not rescan the tz database."""
    return frozenset(available_timezones())


class UpdateNotificationSettingsRequest(BaseModel):
    email_on_adjudication: bool | None = None
    push_on_adjudication: bool | None = None
    timezone: str | None = None

    @model_validator(mode="after")
    def _validate_settings(self) -> "UpdateNotificationSettingsRequest":
        updating_timezone = "timezone" in self.model_fields_set
        if (
            self.email_on_adjudication is None
            and self.push_on_adjudication is None
            and not updating_timezone
        ):
            raise ValueError("Provide email_on_adjudication, push_on_adjudication or timezone.")
        if updating_timezone and self.timezone is not None:
            tz = self.timezone.strip()
            if not tz or len(tz) > 64 or tz not in _known_timezones():
                raise ValueError("Invalid timezone.")
            self.timezone = tz
        return self


class MagicLinkRequest(BaseModel):
    identifier: str
    redirect_to: str | None = None


class MagicLinkResponse(BaseModel):
    sent: bool = True


class PasswordResetRequest(BaseModel):
    identifier: str
    redirect_to: str | None = None


class PasswordResetResponse(BaseModel):
    sent: bool = True


class LoginRequest(BaseModel):
    identifier: str
    password: str


class LoginResponse(BaseModel):
    access_token: str
    refresh_token: str


class ClientErrorReport(BaseModel):
    """Bounded client-side error report sent to POST /api/client-errors."""

    message: str = Field(..., min_length=1, max_length=1000)
    component_stack: str = Field(default="", max_length=4000)
    app_version: str = Field(default="unknown", max_length=64)
    route: str = Field(default="/", max_length=128)
    source: Literal["error_boundary", "window_error", "unhandled_rejection"] = "error_boundary"
