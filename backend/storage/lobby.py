"""Which games the lobby lists, and to whom.

The public lobby holds only public matches: never a private campaign, a sandbox or a draft.
A player's own games, private ones included, come from `summaries_for_user` instead.
"""

from datetime import UTC, datetime
from typing import Literal

from domain.board import PowerId
from domain.game_state import MultiplayerGameSummary
from domain.requests import LobbyBrowsePage, LobbyGameRow
from engine.game_over import is_game_over
from engine.topology.registry import find_topology, get_topology
from storage.profiles import resolve_host_name
from storage.store import GAME_SUMMARIES

SEASON_ORDER = {"Spring": 0, "Fall": 1, "Winter": 2}
SeatFilter = Literal["open", "full", "all"]
TurnOp = Literal["at", "before", "after"]


def is_public_listing(summary: MultiplayerGameSummary) -> bool:
    return (
        not summary.is_private
        and not summary.is_sandbox
        and not summary.is_draft
        and summary.status != "completed"
        and not is_game_over(summary)
    )


def public_summaries() -> list[MultiplayerGameSummary]:
    """Every listed match whose map still exists: a row needs the map to count its seats."""
    return [
        s
        for s in GAME_SUMMARIES.values()
        if is_public_listing(s) and find_topology(s.map_id) is not None
    ]


def summaries_for_user(user_id: str) -> list[MultiplayerGameSummary]:
    """Every game the user holds a seat in or owns, private ones and saved sandboxes included.

    A finished game the user has left (every seat of theirs `hidden_at`) is not listed.
    """
    return [s for s in GAME_SUMMARIES.values() if not s.is_draft and _listed_for(s, user_id)]


def _listed_for(summary: MultiplayerGameSummary, user_id: str) -> bool:
    seats = [p for p in summary.participants.values() if p.user_id == user_id]
    if seats:
        return any(p.hidden_at is None for p in seats)
    return summary.creator_id == user_id


def open_powers(summary: MultiplayerGameSummary) -> list[PowerId]:
    """Seats nobody holds, among the countries the match plays with."""
    in_play = summary.rules.powers_in_play(get_topology(summary.map_id).powers)
    return [p for p in in_play if p not in summary.participants]


def to_row(summary: MultiplayerGameSummary) -> LobbyGameRow:
    in_play = summary.rules.powers_in_play(get_topology(summary.map_id).powers)
    open_seats = open_powers(summary)
    open_set = set(open_seats)
    return LobbyGameRow(
        game_id=summary.game_id,
        name=summary.name,
        map_id=summary.map_id,
        status=summary.status,
        season=summary.season,
        year=summary.year,
        phase=summary.phase,
        host_name=resolve_host_name(summary),
        created_at=summary.created_at,
        last_moved_at=summary.last_moved_at or summary.created_at,
        claimed_powers=[p for p in in_play if p not in open_set],
        open_powers=open_seats,
        # Inline, not `services.waiting_room.draw_pending`: storage does not import services.
        draw_pending=summary.status == "pregame" and summary.rules.draws_countries(),
    )


def _when(stamp: str) -> datetime:
    """Parse a stored ISO time. Unreadable ones sort last rather than failing the whole lobby."""
    try:
        parsed = datetime.fromisoformat(stamp.replace("Z", "+00:00"))
    except ValueError:
        return datetime.min.replace(tzinfo=UTC)
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=UTC)


def _turn_key(season: str, year: int) -> tuple[int, int]:
    return (year, SEASON_ORDER.get(season, 0))


def _matches_turn(row: LobbyGameRow, op: TurnOp, season: str | None, year: int) -> bool:
    if season is None:
        mine, wanted = (row.year,), (year,)
    else:
        mine, wanted = _turn_key(row.season, row.year), _turn_key(season, year)
    if op == "at":
        return mine == wanted
    if op == "before":
        return mine < wanted
    return mine > wanted


def _is_open(row: LobbyGameRow) -> bool:
    return bool(row.open_powers) and row.status != "completed"


def browse(
    summaries: list[MultiplayerGameSummary],
    seats: SeatFilter = "open",
    countries: list[PowerId] | None = None,
    turn_op: TurnOp | None = None,
    season: str | None = None,
    year: int | None = None,
    page: int = 1,
    page_size: int = 10,
) -> LobbyBrowsePage:
    """Filter, sort and page the given games."""
    rows = [to_row(s) for s in summaries]
    if seats == "open":
        rows = [r for r in rows if _is_open(r)]
    elif seats == "full":
        rows = [r for r in rows if not r.open_powers]
    if countries:
        # A pool's seats are not countries yet, so no country is open to pick in it.
        rows = [
            r for r in rows if not r.draw_pending and all(c in r.open_powers for c in countries)
        ]
    if turn_op and year is not None:
        rows = [r for r in rows if _matches_turn(r, turn_op, season, year)]

    rows.sort(key=lambda r: (_when(r.last_moved_at), _when(r.created_at)), reverse=True)
    rows.sort(key=lambda r: not _is_open(r))

    start = (page - 1) * page_size
    return LobbyBrowsePage(
        games=rows[start : start + page_size],
        total=len(rows),
        page=page,
        page_size=page_size,
    )
