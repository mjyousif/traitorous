"""User profile, career statistics, shared games, and historical games contracts."""

from typing import Literal

from domain.board import Power
from pydantic import BaseModel, Field

HistoricalGameResult = Literal["Solo", "Draw", "Survived", "Eliminated", "Surrendered"]


class CareerStats(BaseModel):
    """Aggregated career metrics across completed multiplayer matches."""

    games_played: int = 0
    solos: int = 0
    draws: int = 0
    win_rate: float = 0.0
    survived_games: int = 0
    survival_rate: float = 0.0
    units_created: int = 0
    units_destroyed: int = 0
    foreign_supports_given: int = 0
    foreign_supports_received: int = 0
    favorite_nation: Power | None = None
    favorite_nation_games: int = 0


class SharedGameEntry(BaseModel):
    """One lobby, active, or completed game where both viewer and target user participated."""

    game_id: str
    name: str
    status: str
    season: str
    year: int
    phase: str
    is_private: bool = False
    viewer_power: Power
    target_power: Power
    winner: Power | None = None
    outcome: str | None = None
    created_at: str
    completed_at: str | None = None


class HistoricalGameEntry(BaseModel):
    """One completed game row displayed on a user's profile."""

    game_id: str
    name: str
    map_name: str = "Europe 1901"
    power: Power
    final_sc_count: int = 0
    result: HistoricalGameResult
    winner: Power | None = None
    season: str
    year: int
    completed_at: str | None = None
    created_at: str


class HistoricalGamesPage(BaseModel):
    """Paginated completed games list for a user profile."""

    items: list[HistoricalGameEntry] = Field(default_factory=list)
    total: int = 0
    page: int = 1
    page_size: int = 10


class UserProfileResponse(BaseModel):
    """Full profile payload returned by `/api/users/{username}/profile` and `/api/users/me/profile`."""

    username: str
    display_name: str
    avatar_url: str | None = None
    joined_at: str | None = None
    is_self: bool = False
    stats: CareerStats = Field(default_factory=CareerStats)
    shared_games: list[SharedGameEntry] = Field(default_factory=list)
    historical_games: HistoricalGamesPage = Field(default_factory=HistoricalGamesPage)
