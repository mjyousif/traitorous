"""The pieces of the board: powers, provinces and units."""

import re
from enum import Enum
from typing import Annotated

from pydantic import AfterValidator, BaseModel, Field

_POWER_ID_PATTERN = re.compile(r"^[A-Z][A-Z0-9_]{1,31}$")


def validate_power_id(value: str) -> str:
    """Normalize and validate an open nation identifier."""
    normalized = value.strip().upper()
    if not _POWER_ID_PATTERN.match(normalized):
        raise ValueError(f"Invalid power ID '{value}': must match ^[A-Z][A-Z0-9_]{{1,31}}$.")
    return normalized


PowerId = Annotated[str, AfterValidator(validate_power_id)]


class UnitType(str, Enum):
    ARMY = "A"
    FLEET = "F"


class ProvinceType(str, Enum):
    LAND = "LAND"
    COAST = "COAST"
    SEA = "SEA"
    IMPASSABLE = "IMPASSABLE"


class ProvinceInfo(BaseModel):
    id: str
    name: str
    type: ProvinceType
    is_supply_center: bool = False
    home_power: PowerId | None = None
    coasts: list[str] = Field(default_factory=list)
    army_adj: list[str] = Field(default_factory=list)
    fleet_adj: dict[str, list[str]] = Field(
        default_factory=dict
    )  # key "" or coast like "NC", "SC", "EC"


class Unit(BaseModel):
    id: str
    power: PowerId
    unit_type: UnitType
    province: str  # Base 3-letter code e.g. "STP", "LON"
    coast: str | None = None  # e.g. "NC", "SC", "EC"
    is_dislodged: bool = False
