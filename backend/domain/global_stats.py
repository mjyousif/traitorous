"""The public Statistics page (`GET /api/stats/global`): numbers across every finished match.

`GlobalSums` is what `global_game_stats(p_map_id)` returns (and `engine.global_stats.sum_records`
builds the same shape with persistence off): raw grouped sums, no rates. `GlobalStatsResponse` is
what the page is sent. Neither holds a game id, a room code, a user id or a name.
"""

from domain.board import PowerId
from pydantic import BaseModel, Field

# ---------------------------------------------------------------------------
# Raw sums (the SQL function's output)
# ---------------------------------------------------------------------------


class SumTotals(BaseModel):
    games: int = 0
    phases: int = 0
    movement_turns: int = 0
    # Sum of end year minus start year.
    years: int = 0
    orders: int = 0


class PowerSums(BaseModel):
    power: PowerId
    games: int = 0
    solos: int = 0
    survived: int = 0
    eliminated: int = 0
    surrendered: int = 0
    final_scs: int = 0
    peak_scs: int = 0
    scs_captured: int = 0
    # Sum of the years the power was eliminated in, over `eliminated_count` games.
    eliminated_years: int = 0
    eliminated_count: int = 0
    # Sum of game lengths (end year minus start year) over the power's games.
    years: int = 0


class OpeningSums(BaseModel):
    power: PowerId
    # Sorted first-turn orders joined with ";".
    orders: str
    games: int = 0
    solos: int = 0
    final_scs: int = 0


class MoveSums(BaseModel):
    power: PowerId
    # Season initial and order, e.g. "S|A PAR - BUR".
    move: str
    count: int = 0
    games: int = 0


class ProvinceSums(BaseModel):
    province: str
    bounces: int = 0
    captures: int = 0
    dislodgements: int = 0
    games: int = 0


class PairSums(BaseModel):
    from_power: PowerId
    to_power: PowerId
    count: int = 0
    games: int = 0


class GlobalSums(BaseModel):
    totals: SumTotals = Field(default_factory=SumTotals)
    powers: list[PowerSums] = Field(default_factory=list)
    openings: list[OpeningSums] = Field(default_factory=list)
    moves: list[MoveSums] = Field(default_factory=list)
    provinces: list[ProvinceSums] = Field(default_factory=list)
    supports: list[PairSums] = Field(default_factory=list)
    attacks: list[PairSums] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# The page (rates and top-N lists)
# ---------------------------------------------------------------------------


class GlobalTotals(BaseModel):
    games: int
    avg_phases: float
    avg_movement_turns: float
    avg_years: float
    orders: int


class CountryResultRow(BaseModel):
    power: PowerId
    games: int
    win_rate: float
    # Still on the board at the end: the winner and every survivor.
    survival_rate: float
    elimination_rate: float
    surrender_rate: float
    avg_final_scs: float
    avg_peak_scs: float
    avg_scs_captured: float
    avg_game_years: float
    # None when the power was never eliminated.
    avg_eliminated_year: float | None = None


class MoveRow(BaseModel):
    order: str
    count: int
    games: int


class PowerSeasonMoves(BaseModel):
    power: PowerId
    # Season initial as the record keys it ("S", "F").
    season: str
    moves: list[MoveRow]


class ProvinceRow(BaseModel):
    province: str
    count: int
    games: int


class ProvinceHeat(BaseModel):
    """One province's totals for the heatmap, over the games it saw any of them."""

    province: str
    bounces: int
    captures: int
    dislodgements: int
    games: int


class HotSpots(BaseModel):
    bounces: list[ProvinceRow] = Field(default_factory=list)
    captures: list[ProvinceRow] = Field(default_factory=list)
    dislodgements: list[ProvinceRow] = Field(default_factory=list)


class PairRow(BaseModel):
    from_power: PowerId
    to_power: PowerId
    count: int
    games: int
    per_game: float


class Alliances(BaseModel):
    supports: list[PairRow] = Field(default_factory=list)
    attacks: list[PairRow] = Field(default_factory=list)


class OpeningRow(BaseModel):
    power: PowerId
    orders: list[str]
    # Book names; more than one when two openings share the same orders, empty when off-book.
    names: list[str] = Field(default_factory=list)
    games: int
    play_rate: float
    win_rate: float
    avg_final_scs: float


class OpeningsProgress(BaseModel):
    games_logged: int
    games_needed: int


class GlobalStatsResponse(BaseModel):
    map_id: str
    games: int
    # Rows built from fewer games than this are hidden.
    min_games: int
    # None until `min_games` games are logged.
    totals: GlobalTotals | None = None
    countries: list[CountryResultRow] = Field(default_factory=list)
    common_moves: list[PowerSeasonMoves] = Field(default_factory=list)
    hot_spots: HotSpots = Field(default_factory=HotSpots)
    # Every province with at least `min_games` games behind it, for the map view of the hot spots.
    heatmap: list[ProvinceHeat] = Field(default_factory=list)
    alliances: Alliances = Field(default_factory=Alliances)
    # None until `openings_progress.games_needed` games are logged.
    openings: list[OpeningRow] | None = None
    openings_progress: OpeningsProgress
