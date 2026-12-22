"""Orders and what adjudicating them produced."""

from enum import Enum
from typing import Any

from domain.board import PowerId, Unit, UnitType
from pydantic import BaseModel


class OrderType(str, Enum):
    HOLD = "HOLD"
    MOVE = "MOVE"
    SUPPORT = "SUPPORT"
    CONVOY = "CONVOY"
    BUILD = "BUILD"
    DISBAND = "DISBAND"
    WAIVE = "WAIVE"
    RETREAT = "RETREAT"


class Order(BaseModel):
    unit_id: str
    power: PowerId
    unit_type: UnitType
    origin: str  # Base province e.g. "LON"
    origin_coast: str | None = None
    order_type: OrderType = OrderType.HOLD
    target: str | None = None  # Target province for MOVE, or destination of supported/convoyed unit
    target_coast: str | None = None
    aux_unit_origin: str | None = (
        None  # For SUPPORT or CONVOY: the province of the unit being supported/convoyed
    )
    via_convoy: bool = False
    is_explicit: bool = False  # True if the user explicitly assigned or confirmed this order
    picked_seq: int = 0  # Monotonic per-power pick sequence for Winter Adjustments LRU capping


class OrderResolution(BaseModel):
    unit_id: str
    origin: str
    order_type: OrderType
    target: str | None = None
    succeeded: bool
    bounced: bool = False
    cut: bool = False
    dislodged: bool = False
    dislodged_by: str | None = None
    attack_strength: int = 1
    defense_strength: int = 1
    reason: str = ""


class UnitLossReason(str, Enum):
    NO_RETREAT = "no_retreat"  # Dislodged with nowhere to go
    RETREAT_FAILED = "retreat_failed"  # Ordered to retreat, but bounced or could not get there
    NO_ORDER = "no_order"  # Dislodged and never ordered to retreat or disband
    WINTER = "winter"  # Picked by the rules because the player left a disband unpicked


class UnitLoss(BaseModel):
    """A unit a power lost without ordering its disband, and the phase that took it."""

    power: PowerId
    unit_type: UnitType
    province: str
    season: str
    year: int
    phase: str
    reason: UnitLossReason


class SimulationResult(BaseModel):
    resolutions: dict[str, OrderResolution]
    summary: list[str]
    new_units: list[Unit]
    new_ownership: dict[str, PowerId]
    next_season: str | None = None
    next_year: int | None = None
    next_phase: str | None = None
    builds: dict[str, Any] | None = None
    retreats: dict[str, Any] | None = None
    winner: PowerId | None = None  # Set when these orders would end the game
