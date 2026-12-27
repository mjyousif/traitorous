"""Global search domain contracts for Games, Users, and extensible Maps."""

from typing import Literal

from domain.board import PowerId
from domain.ids import DEFAULT_MAP_ID
from pydantic import BaseModel, Field

SearchType = Literal["all", "games", "users", "maps"]


class SearchGameHit(BaseModel):
    """One game match returned by `GET /api/search`."""

    game_id: str
    name: str
    map_id: str = DEFAULT_MAP_ID
    map_name: str = "Europe 1901"
    status: str = "waiting"  # "waiting" | "active" | "completed"
    season: str = "Spring"
    year: int = 1901
    phase: str = "Movement"
    player_count: int = 0
    max_players: int = 7
    is_private: bool = False
    has_passcode: bool = False
    is_participant: bool = False
    my_power: PowerId | None = None
    open_powers: list[PowerId] = Field(default_factory=list)
    action: Literal["open", "join", "spectate"] = "spectate"
    winner: PowerId | None = None


class SearchUserHit(BaseModel):
    """One user profile match returned by `GET /api/search`."""

    username: str
    display_name: str
    avatar_url: str | None = None
    shared_games_count: int = 0
    is_self: bool = False


class SearchMapHit(BaseModel):
    """Extensible slot for future custom map search results."""

    map_id: str
    name: str
    creator: str | None = None
    supply_center_count: int = 0


class GlobalSearchResponse(BaseModel):
    """Scoped response payload for `GET /api/search`."""

    query: str
    games: list[SearchGameHit] = Field(default_factory=list)
    users: list[SearchUserHit] = Field(default_factory=list)
    maps: list[SearchMapHit] = Field(default_factory=list)
