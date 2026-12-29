"""A game as the server holds it: the board, its clock, its history and its seats."""

import math
import time
from enum import Enum
from typing import Any, Literal

from domain.board import PowerId, Unit, UnitType
from domain.game_rules import GameRules
from domain.ids import DEFAULT_MAP_ID
from domain.issues import ValidationIssue
from domain.orders import Order, SimulationResult, UnitLoss
from pydantic import BaseModel, Field, computed_field, model_validator


class TimerStage(str, Enum):
    VOTING = "voting"  # Players choose how long this phase lasts
    RUNNING = "running"  # The phase clock is counting down
    PAUSED = "paused"  # No clock: players ready up to open a new vote (a long game resumes)


# A vote on a phase's length: a number of minutes the vote offers ("15"), or "pause".
TimerChoice = str
PAUSE_CHOICE = "pause"
DEFAULT_VOTE_MINUTES = [15, 20, 30]
MAX_CLOCK_MINUTES = 30 * 24 * 60  # Thirty days: the longest a host may set any clock


class ClockMode(str, Enum):
    """The pace a host picks for a match (issue #436)."""

    OFF = "off"  # No clock when the host starts the match; they may start one later
    LIVE = "live"  # Each Movement phase opens with a vote on its length
    LONG = "long"  # Every phase runs a set number of days, with no vote between turns


DAY_MINUTES = 24 * 60
# What +time adds in each mode: five minutes live, a day in a long game.
EXTEND_MINUTES = {ClockMode.OFF: 5, ClockMode.LIVE: 5, ClockMode.LONG: DAY_MINUTES}


class TimerSettings(BaseModel):
    """
    A match's pace and clock lengths. Chosen on the new game page (issue #436); the host may
    change the lengths later (issue #393).

    They apply from the next vote or phase, never to the clock already counting. A game saved
    before pace existed loads as `live` with its old shared Retreats and Adjustments length.
    """

    mode: ClockMode = ClockMode.LIVE
    vote_minutes: list[int] = Field(
        default_factory=lambda: list(DEFAULT_VOTE_MINUTES), min_length=1, max_length=3
    )
    # A long game's Movement length. A live game votes on it instead.
    movement_minutes: int = Field(default=3 * DAY_MINUTES, ge=1, le=MAX_CLOCK_MINUTES)
    retreat_minutes: int = Field(default=5, ge=1, le=MAX_CLOCK_MINUTES)
    adjustment_minutes: int = Field(default=5, ge=1, le=MAX_CLOCK_MINUTES)
    vote_window_seconds: int = Field(default=60, ge=15, le=3600)

    @model_validator(mode="before")
    @classmethod
    def _split_fixed_phase_minutes(cls, data: Any) -> Any:
        """Before #436 one `fixed_phase_minutes` timed both Retreats and Adjustments."""
        if isinstance(data, dict) and "fixed_phase_minutes" in data:
            data = dict(data)
            fixed = data.pop("fixed_phase_minutes")
            data.setdefault("retreat_minutes", fixed)
            data.setdefault("adjustment_minutes", fixed)
        return data

    @model_validator(mode="after")
    def _check_vote_minutes(self) -> "TimerSettings":
        if any(m < 1 or m > MAX_CLOCK_MINUTES for m in self.vote_minutes):
            raise ValueError(f"Each vote option must be 1 to {MAX_CLOCK_MINUTES} minutes.")
        if len(set(self.vote_minutes)) != len(self.vote_minutes):
            raise ValueError("Vote options must all be different.")
        self.vote_minutes = sorted(self.vote_minutes)
        return self

    @property
    def extend_minutes(self) -> int:
        return EXTEND_MINUTES[self.mode]


class PhaseTimer(BaseModel):
    """
    The clock of a live multiplayer match. The rules that change it are in phase_timer.py.

    Everything is stored as absolute time, so a restart or an idle server loses nothing.
    """

    stage: TimerStage
    deadline: float | None = None  # Unix time the vote or phase ends; None while paused
    minutes: int | None = None  # Length the running phase was given
    players: list[PowerId] = Field(default_factory=list)  # Who votes, readies up and extends
    votes: dict[PowerId, TimerChoice] = Field(default_factory=dict)
    # The lengths this vote offers, copied from the match's settings when it opened.
    vote_minutes: list[int] = Field(default_factory=lambda: list(DEFAULT_VOTE_MINUTES))
    # Paused by the host: players cannot ready up out of it, only the host resumes.
    host_paused: bool = False
    extend_requests: list[PowerId] = Field(default_factory=list)
    # Players asking to pause a long game's running clock (a live game pauses by vote).
    pause_requests: list[PowerId] = Field(default_factory=list)
    ready_powers: list[PowerId] = Field(default_factory=list)
    # The time a long game's phase had left when it paused, which it gets back on resuming.
    seconds_left: float | None = None

    @computed_field
    @property
    def remaining_seconds(self) -> float | None:
        """Time left when this was sent, which lets clients count down without trusting their own clock.

        Rounds up to the next tenth of a second while time remains so a client counting down
        from this value never triggers expiry before `deadline` has actually passed (#765).
        """
        if self.deadline is None:
            return None
        left = self.deadline - time.time()
        if left <= 0.0:
            return 0.0
        return math.ceil(left * 10) / 10

    @computed_field
    @property
    def extensions_needed(self) -> int:
        """Players needed to add time, or to pause a long game: 5 of 7, scaled to however many
        are playing."""
        return max(1, math.ceil(len(self.players) * 5 / 7))


class ConvoyReach(BaseModel):
    """Provinces a convoy can reach, split by whether this fleet completes the chain now."""

    direct: list[str] = Field(default_factory=list)
    chained: list[str] = Field(default_factory=list)


class SupportOption(BaseModel):
    """A unit this piece can legally support, and where."""

    unit_id: str
    province: str
    hold: bool = False
    moves: list[str] = Field(default_factory=list)


class UnitMoveOptions(BaseModel):
    """
    Everything one unit may be ordered to do this phase, computed by the engine.

    The client only displays it: green for `direct_moves` and `active_convoys`, ocean blue for
    `potential_convoys`, and an outline only for the `potential_convoys` missing from
    `own_fleet_convoys` (they need another power's fleet to agree). In a live match it is rebuilt from the orders the viewer may see, so a
    foreign fleet's hidden convoy order never turns a destination green.
    """

    direct_moves: list[str] = Field(default_factory=list)
    active_convoys: list[str] = Field(default_factory=list)
    potential_convoys: list[str] = Field(default_factory=list)
    own_fleet_convoys: list[str] = Field(default_factory=list)
    convoyable_armies: ConvoyReach | None = None
    convoy_targets: dict[str, ConvoyReach] = Field(default_factory=dict)
    valid_supports: list[SupportOption] = Field(default_factory=list)


class AdminActionLogEntry(BaseModel):
    """Audit log entry for a creator/administrator intervention on a match."""

    id: str
    timestamp: str
    actor_id: str | None = None
    actor: str = ""
    season: str
    year: int
    phase: str
    summary_lines: list[str] = Field(default_factory=list)
    acknowledged_by: list[str] = Field(default_factory=list)


class DrawProposal(BaseModel):
    """A draw offered to every power still in the game. Public: every player sees it.

    It holds for the turn it was made in (`season`, `year`, `phase`) and lapses when that phase
    resolves. When every power in `powers` has accepted, the game ends as a draw they share.
    """

    proposer: PowerId
    powers: list[PowerId]  # Every power in the draw, the proposer included
    accepted: list[PowerId] = Field(default_factory=list)
    season: str
    year: int
    phase: str


class GameState(BaseModel):
    game_id: str
    season: str  # "Spring", "Fall", or "Winter"
    year: int
    phase: str  # "Movement", "Retreats", "Adjustments", or "Admin" (in history snapshots)
    map_id: str = DEFAULT_MAP_ID
    scenario_id: str = "standard_1901"
    active_power: PowerId = "FRANCE"
    units: list[Unit]
    orders: dict[str, Order]  # key: unit_id or order_id
    ownership: dict[str, PowerId]  # key: province_id -> PowerId
    finalized_powers: list[PowerId] = Field(default_factory=list)
    surrendered_powers: list[PowerId] = Field(default_factory=list)
    issues: list[ValidationIssue] = Field(default_factory=list)
    # The phase being played, resolved from the orders as they stand (for a viewer: their own
    # orders, every other power holding). A guess at the result, never a resolved phase.
    preview: SimulationResult | None = None
    # Only on an "Admin" history snapshot: the board edit it records, as a resolution.
    admin_resolution: SimulationResult | None = None
    turn_history: list[str] = Field(default_factory=list)
    builds: dict[str, Any] | None = None
    retreats: dict[str, Any] | None = None
    # Units lost without a disband order when the last turn resolved, for their owners to be told
    # (#982). Public, like every resolved phase. Holds until the next turn resolves.
    unit_losses: list[UnitLoss] = Field(default_factory=list)
    winner: PowerId | None = None  # Set once the game has been won; no further turns resolve
    # Set once a draw is agreed: the powers that share it. Like `winner`, the game is then over.
    draw_powers: list[PowerId] = Field(default_factory=list)
    draw_proposal: DrawProposal | None = None
    # The game ended because `rules.end_year` ran out, not by an outright win or an agreed draw.
    end_year_reached: bool = False
    timer: PhaseTimer | None = None  # None until the host starts the clock
    timer_settings: TimerSettings = Field(default_factory=TimerSettings)
    # The options the host picked at creation (issue #292). Match settings: fixed for the game.
    rules: GameRules = Field(default_factory=GameRules)
    admin_log: list[AdminActionLogEntry] = Field(default_factory=list)
    state_revision: int = 1
    board_revision: int = 1
    # Per unit id: where it may move, convoy and support. Rebuilt on refresh and load, never saved.
    unit_options: dict[str, UnitMoveOptions] = Field(default_factory=dict)

    @model_validator(mode="before")
    @classmethod
    def _migrate_last_resolution(cls, data: Any) -> Any:
        """Saved games from before the rename hold `last_resolution`. On an Admin snapshot it was
        the board edit; anywhere else it was the preview, which refresh rebuilds."""
        if isinstance(data, dict) and "last_resolution" in data:
            data = dict(data)
            legacy = data.pop("last_resolution")
            if data.get("phase") == "Admin" and data.get("admin_resolution") is None:
                data["admin_resolution"] = legacy
        return data


class TurnHistoryEntry(BaseModel):
    """One resolved phase in a game's history, as the turn selector lists it."""

    index: int  # Position in the game's history, oldest first
    season: str
    year: int
    phase: str


class TurnRecord(TurnHistoryEntry):
    """
    A resolved phase as it began, with every power's orders and what they did.

    Orders are public once their phase has resolved. This holds only what the map needs, so a
    snapshot's clock, log and finalize marks never leave the server.
    """

    units: list[Unit]
    orders: dict[str, Order]
    ownership: dict[str, PowerId]
    builds: dict[str, Any] | None = None
    retreats: dict[str, Any] | None = None
    resolution: SimulationResult


class GameParticipant(BaseModel):
    user_id: str
    display_name: str = "Envoy"
    power: PowerId
    joined_at: str
    surrendered: bool = False
    surrendered_at: str | None = None
    ban_lifted_at: str | None = None
    game_over_seen_at: str | None = None
    # Set when the player leaves a finished game: it leaves their "My games" but the seat stays,
    # so the game keeps counting in their history and career stats.
    hidden_at: str | None = None


class GameBan(BaseModel):
    """One ban record per `(game_id, user_id)`, shared across surrender and host bans."""

    user_id: str
    display_name: str = ""
    reason: Literal["surrender", "host_ban"] = "host_ban"
    banned_by: str | None = None
    banned_by_name: str = ""
    banned_at: str
    lifted_by: str | None = None
    lifted_at: str | None = None


class PreviewUnit(BaseModel):
    power: PowerId
    unit_type: UnitType
    province: str
    coast: str | None = None


class BoardPreview(BaseModel):
    """What the homepage draws a small map from: who owns what and where the units stand.

    `ownership` is the board's as a map colors it (`displayed_owners`): it also names the home
    power of land nobody has claimed yet. It holds no orders, retreats or builds, so it shows
    nothing a player in the game cannot see.
    """

    ownership: dict[str, PowerId] = Field(default_factory=dict)
    units: list[PreviewUnit] = Field(default_factory=list)


class MultiplayerGameSummary(BaseModel):
    game_id: str
    name: str
    map_id: str = DEFAULT_MAP_ID
    # "pregame" (the waiting room: nobody can open the board until the host starts it), "waiting"
    # (started, fewer than two players), "active" or "completed".
    status: str = "waiting"
    winner: PowerId | None = None
    draw_powers: list[PowerId] = Field(default_factory=list)
    completed_at: str | None = None
    season: str = "Spring"
    year: int = 1901
    phase: str = "Movement"
    created_by: str = ""
    creator_id: str | None = None
    created_at: str
    # When a phase last resolved. None until the first one does; the lobby then uses created_at.
    last_moved_at: str | None = None
    participants: dict[str, GameParticipant] = Field(default_factory=dict)
    # Former participants who surrendered in this match; kept off `participants` so their
    # seats are free while preserving the surrender ban (until `ban_lifted_at`) and stats.
    surrendered_participants: list[GameParticipant] = Field(default_factory=list)
    finalized_powers: list[PowerId] = Field(default_factory=list)
    # Powers that must act this phase (`engine.order_utils.get_required_finalizing_powers`).
    # Defaults to empty so stored rows from before the column load cleanly.
    required_powers: list[PowerId] = Field(default_factory=list)
    surrendered_powers: list[PowerId] = Field(default_factory=list)
    is_sandbox: bool = False
    is_draft: bool = False
    is_private: bool = False
    has_passcode: bool = False
    # The board as of the last sync, for the map on a player's own games. Only
    # `GET /api/games/mine` serves it; `sanitize_summary_for_viewer` drops it everywhere else.
    board: BoardPreview | None = None
    # Unix time the running phase clock ends. None when the match is untimed, voting or paused.
    deadline: float | None = None
    # A copy of `GameState.rules`, so the lobby can show a match's options without its board.
    rules: GameRules = Field(default_factory=GameRules)
    # Unified ban records per `(game, user)`: server-only (`sanitize_summary_for_viewer` empties it).
    bans: list[GameBan] = Field(default_factory=list)
    # Computed per viewer by `sanitize_summary_for_viewer`: True when the viewer has an active ban.
    viewer_banned: bool = False
    # The host's seat, filled in for a viewer by `sanitize_summary_for_viewer`, since the host's
    # account id (`creator_id`) is scrubbed for everyone else.
    host_power: PowerId | None = None
    # How many countries the match plays with, filled in by `sanitize_summary_for_viewer` from the
    # map and `rules.inactive_powers`. None when the map pack no longer exists.
    max_players: int | None = None


FIRST_YEAR = 1901


PHASES_BY_SEASON: dict[str, list[str]] = {
    "Spring": ["Movement", "Retreats"],
    "Fall": ["Movement", "Retreats"],
    "Winter": ["Adjustments"],
}
