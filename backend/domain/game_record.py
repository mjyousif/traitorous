"""A finished game's stored statistics record: what the global stats page adds up.

A record is written once, when a game is won, and holds no user ids or names, so it can
outlive the game it came from. `RECORD_VERSION` goes up whenever what a record holds or how
it is computed changes, so stale records can be found and rebuilt.
"""

from typing import Literal

from domain.board import PowerId
from domain.stats import CampaignStatsResponse
from pydantic import BaseModel, Field

RECORD_VERSION = 1

PowerOutcome = Literal["solo", "survived", "eliminated", "surrendered"]


class PowerLine(BaseModel):
    """The part of a power's record a player's career stats read (`load_power_lines`)."""

    power: PowerId
    outcome: PowerOutcome
    final_scs: int = 0
    peak_scs: int = 0
    scs_captured: int = 0
    units_built: int = 0
    units_destroyed: int = 0
    enemies_dislodged: int = 0
    supports_given: int = 0
    supports_received: int = 0

    @classmethod
    def of(cls, record: "PowerRecord") -> "PowerLine":
        return cls.model_validate(record.model_dump(include=set(cls.model_fields)))


class PowerRecord(BaseModel):
    """How one power did in a finished game."""

    power: PowerId
    outcome: PowerOutcome
    seated: bool
    final_scs: int = 0
    peak_scs: int = 0
    scs_captured: int = 0
    scs_lost: int = 0
    units_built: int = 0
    units_destroyed: int = 0
    enemies_dislodged: int = 0
    supports_given: int = 0
    supports_received: int = 0
    moves_succeeded: int = 0
    moves_bounced: int = 0
    orders_total: int = 0
    orders_explicit: int = 0
    eliminated_year: int | None = None
    # Sorted first-turn orders joined with ";"; empty when the power gave no order.
    opening_orders: str = ""
    fall_orders: str = ""
    # Explicit moves keyed by season initial, e.g. {"S|A PAR - BUR": 2}.
    move_counts: dict[str, int] = Field(default_factory=dict)
    # Foreign supports given to and moves made against each other power; zeros left out.
    support_to: dict[PowerId, int] = Field(default_factory=dict)
    attacks_on: dict[PowerId, int] = Field(default_factory=dict)


class GameRecord(BaseModel):
    """One finished game, as the statistics keep it."""

    record_version: int = RECORD_VERSION
    room_code: str
    map_id: str
    is_private: bool = False
    outcome: Literal["solo", "draw"] = "solo"
    winner: PowerId | None = None
    seat_count: int = 0
    phase_count: int = 0
    movement_turns: int = 0
    start_year: int
    end_year: int
    end_season: str
    completed_at: str
    # Province -> [bounces, captures, dislodgements], provinces with none left out.
    province_stats: dict[str, list[int]] = Field(default_factory=dict)
    # The War Ledger with no player names and no press counted.
    ledger: CampaignStatsResponse
    powers: list[PowerRecord] = Field(default_factory=list)
