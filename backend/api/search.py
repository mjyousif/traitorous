"""FastAPI router for unified global search (`/api/search`)."""

from domain.game_state import MultiplayerGameSummary
from domain.search import GlobalSearchResponse, SearchType
from fastapi import APIRouter, Depends, HTTPException, Query
from security.auth import AuthUser, get_current_user
from services.search_service import search_games, search_maps, search_users
from storage import supabase
from storage.profiles import (
    PROFILE_META,
    PROFILE_NAMES,
    collect_known_users,
    sanitize_public_name,
)
from storage.store import GAME_SUMMARIES, hydrate_summary_profiles
from storage.supabase_http import SupabaseUnavailable
from storage.supabase_profiles import search_profiles_in_db
from storage.supabase_search import search_games_in_db

router = APIRouter(tags=["Search & Discovery"])


@router.get(
    "/api/search",
    response_model=GlobalSearchResponse,
    summary="Global Search (Games, Users, Maps)",
)
async def global_search(
    q: str = Query(default="", max_length=100),
    type: SearchType = Query(default="all"),
    limit: int = Query(default=5, ge=1, le=20),
    current_user: AuthUser | None = Depends(get_current_user),
):
    """Search games, users, and future maps with strict privacy filtering for private matches."""
    clean_q = q.strip()
    if not clean_q:
        return GlobalSearchResponse(query="", games=[], users=[], maps=[])

    viewer_id = current_user.user_id if current_user else None
    merged_summaries: dict[str, MultiplayerGameSummary] = dict(GAME_SUMMARIES)

    if supabase.is_persistence_enabled():
        try:
            if type in ("all", "games"):
                db_games = await search_games_in_db(clean_q, limit=max(limit * 3, 15))
                for gid, summary in db_games.items():
                    if gid not in merged_summaries:
                        merged_summaries[gid] = hydrate_summary_profiles(summary)
            if type in ("all", "users"):
                db_profiles = await search_profiles_in_db(clean_q, limit=max(limit * 3, 15))
                for row in db_profiles:
                    uid = row.get("id")
                    name = sanitize_public_name(row.get("display_name"))
                    if not uid or not name:
                        continue
                    PROFILE_NAMES.setdefault(uid, name)
                    PROFILE_META.setdefault(
                        uid,
                        {
                            "avatar_url": row.get("avatar_url"),
                            "created_at": row.get("created_at"),
                        },
                    )
        except SupabaseUnavailable as ex:
            raise HTTPException(
                status_code=503,
                detail="Search is unavailable right now. Please try again shortly.",
            ) from ex

    games = (
        search_games(clean_q, merged_summaries, viewer_id=viewer_id, limit=limit)
        if type in ("all", "games")
        else []
    )

    users = (
        search_users(
            clean_q,
            collect_known_users(merged_summaries),
            merged_summaries,
            viewer_id=viewer_id,
            limit=limit,
        )
        if type in ("all", "users")
        else []
    )

    maps = search_maps(clean_q, limit=limit) if type in ("all", "maps") else []

    return GlobalSearchResponse(query=clean_q, games=games, users=users, maps=maps)
