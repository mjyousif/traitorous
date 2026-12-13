"""FastAPI router for the lobby browser: paged public matches and the caller's own games."""

from typing import Literal

from api.games import refresh_lobby_summaries
from domain.board import PowerId, validate_power_id
from domain.game_state import MultiplayerGameSummary
from domain.requests import LobbyBrowsePage
from fastapi import APIRouter, Depends, HTTPException, Query
from security.auth import AuthUser, get_current_user
from security.secrecy import sanitize_summary_for_viewer
from storage import supabase
from storage.lobby import browse, public_summaries, summaries_for_user
from storage.store import GAMES
from storage.supabase_codec import build_board_preview_from_raw

router = APIRouter(tags=["Lobby & Match Management"])

MAX_PAGE_SIZE = 50


def _parse_countries(raw: str | None) -> list[PowerId]:
    if not raw:
        return []
    try:
        return [validate_power_id(c) for c in raw.split(",") if c.strip()]
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=f"Unknown country in '{raw}'.") from exc


@router.get(
    "/api/games/browse",
    response_model=LobbyBrowsePage,
    summary="Browse Public Games",
)
async def browse_games(
    seats: Literal["open", "full", "all"] = "open",
    countries: str | None = Query(None, description="Comma-separated powers that must be open"),
    turn_op: Literal["at", "before", "after"] | None = None,
    season: Literal["Spring", "Fall", "Winter"] | None = None,
    year: int | None = Query(None, ge=-5000, le=5000),
    page: int = Query(1, ge=1),
    page_size: int = Query(10, ge=1, le=MAX_PAGE_SIZE),
):
    """Public matches only, without emails or user ids. Open games first, then most recently played."""
    await refresh_lobby_summaries()
    return browse(
        public_summaries(),
        seats=seats,
        countries=_parse_countries(countries),
        turn_op=turn_op,
        season=season,
        year=year,
        page=page,
        page_size=page_size,
    )


async def _hydrate_board_previews(summaries: list[MultiplayerGameSummary]) -> None:
    """Fetch and attach `board_preview` for the caller's uncached games (used only by `/mine`)."""
    if not supabase.is_persistence_enabled():
        return
    missing = [s for s in summaries if s.board is None and s.game_id not in GAMES]
    if not missing:
        return
    raw_previews = await supabase.load_board_previews_from_db([s.game_id for s in missing])
    for s in missing:
        raw = raw_previews.get(s.game_id)
        if raw is None:
            continue
        try:
            s.board = build_board_preview_from_raw(
                raw, map_id=s.map_id, inactive_powers=s.rules.inactive_powers
            )
        except Exception as ex:
            supabase.logger.warning("Could not decode board_preview for '%s': %s", s.game_id, ex)


@router.get(
    "/api/games/mine",
    response_model=list[MultiplayerGameSummary],
    summary="List My Games",
)
async def list_my_games(current_user: AuthUser | None = Depends(get_current_user)):
    """Every game the signed-in caller holds a seat in or saved, private campaigns included.

    Each carries its board preview, which no other summary response does.
    """
    if not current_user:
        raise HTTPException(status_code=401, detail="Sign in to list your games.")
    await refresh_lobby_summaries()
    mine = summaries_for_user(current_user.user_id)
    await _hydrate_board_previews(mine)
    return [sanitize_summary_for_viewer(s, keep_board=True) for s in mine]
