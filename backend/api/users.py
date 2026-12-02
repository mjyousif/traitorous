"""FastAPI router for user profiles, career stats, shared games, and historical games."""

from api.games import refresh_lobby_summaries
from domain.ids import DEFAULT_GAME_ID
from domain.profile import UserProfileResponse
from domain.stats import CampaignStatsResponse
from engine.profile_service import aggregate_career_stats_and_history, build_shared_games
from fastapi import APIRouter, Depends, HTTPException, Query
from security.auth import AuthUser, get_current_user
from storage import supabase
from storage.completed_stats import get_completed_game_stats
from storage.profiles import (
    DEFAULT_DISPLAY_NAME,
    PROFILE_META,
    PROFILE_NAMES,
    ProfileRecord,
    collect_known_users,
    ensure_profile_loaded,
    ensure_profile_meta_loaded,
    resolve_display_name,
    resolve_username_slug,
    sanitize_public_name,
)
from storage.store import GAME_SUMMARIES, cache_loaded_game, load_saved_game
from storage.supabase_codec import is_valid_uuid
from storage.supabase_profiles import load_profile_by_display_name_from_db
from storage.supabase_search import load_user_game_ids_from_db

router = APIRouter(tags=["Users & Profiles"])


async def _ensure_user_games_loaded(user_id: str) -> None:
    if not supabase.is_persistence_enabled():
        return
    await refresh_lobby_summaries()
    if is_valid_uuid(user_id):
        room_codes = await load_user_game_ids_from_db(user_id)
        for gid in room_codes:
            if gid not in GAME_SUMMARIES:
                try:
                    loaded = await load_saved_game(gid)
                    if loaded is not None:
                        cache_loaded_game(gid, loaded)
                except HTTPException:
                    continue


async def _build_profile_response(
    target: ProfileRecord,
    known_users: dict[str, ProfileRecord],
    current_user: AuthUser | None,
    page: int,
    page_size: int,
) -> UserProfileResponse:
    await _ensure_user_games_loaded(target.user_id)
    # Re-collect after DB hydration so join date / slug reflect all discovered games.
    refreshed_users = collect_known_users(GAME_SUMMARIES)
    target_rec = refreshed_users.get(target.user_id, target)
    if target.user_id not in refreshed_users:
        refreshed_users[target.user_id] = target_rec

    viewer_id = current_user.user_id if current_user else None
    is_self = bool(viewer_id and viewer_id == target_rec.user_id)

    stats_by_game: dict[str, CampaignStatsResponse | None] = {}
    for gid, summary in list(GAME_SUMMARIES.items()):
        if gid == DEFAULT_GAME_ID or summary.is_sandbox or summary.is_draft:
            continue
        if summary.status != "completed" and summary.winner is None:
            continue
        if any(p.user_id == target_rec.user_id for p in summary.participants.values()):
            stats_by_game[gid] = await get_completed_game_stats(gid, summary)

    career_stats, history_page = aggregate_career_stats_and_history(
        target_rec.user_id,
        GAME_SUMMARIES,
        stats_by_game,
        viewer_id=viewer_id,
        is_self=is_self,
        page=page,
        page_size=page_size,
    )
    shared_games = (
        [] if is_self else build_shared_games(viewer_id, target_rec.user_id, GAME_SUMMARIES)
    )
    slug = resolve_username_slug(target_rec.user_id, target_rec.display_name, refreshed_users)

    return UserProfileResponse(
        username=slug,
        display_name=target_rec.display_name,
        avatar_url=target_rec.avatar_url,
        joined_at=target_rec.created_at,
        is_self=is_self,
        stats=career_stats,
        shared_games=shared_games,
        historical_games=history_page,
    )


def _find_target_in_memory(
    username: str,
    known_users: dict[str, ProfileRecord],
    viewer_id: str | None,
) -> ProfileRecord | None:
    if username in known_users:
        return known_users[username]

    lowered = username.strip().lower()
    if not lowered:
        return None

    matches = [rec for rec in known_users.values() if rec.display_name.lower() == lowered]
    if not matches:
        return None
    if viewer_id:
        for rec in matches:
            if rec.user_id == viewer_id:
                return rec
    matches.sort(key=lambda rec: (rec.created_at or "9999", rec.user_id))
    return matches[0]


@router.get(
    "/api/users/me/profile",
    response_model=UserProfileResponse,
    summary="Get Current Signed-In User's Profile",
)
async def get_my_profile(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=50),
    current_user: AuthUser | None = Depends(get_current_user),
):
    if not current_user or not current_user.is_authenticated:
        raise HTTPException(status_code=401, detail="Authentication required.")

    await ensure_profile_loaded(current_user.user_id)
    await ensure_profile_meta_loaded(current_user.user_id)
    known_users = collect_known_users(GAME_SUMMARIES)
    rec = known_users.get(current_user.user_id)
    if rec is None:
        meta = PROFILE_META.get(current_user.user_id, {})
        rec = ProfileRecord(
            user_id=current_user.user_id,
            display_name=resolve_display_name(current_user.user_id, default=DEFAULT_DISPLAY_NAME),
            avatar_url=meta.get("avatar_url"),
            created_at=meta.get("created_at"),
        )
    return await _build_profile_response(rec, known_users, current_user, page, page_size)


@router.get(
    "/api/users/{username}/profile",
    response_model=UserProfileResponse,
    summary="Get User Profile by Username or Slug",
)
async def get_user_profile(
    username: str,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=50),
    current_user: AuthUser | None = Depends(get_current_user),
):
    viewer_id = current_user.user_id if current_user else None
    clean_slug = username.strip()
    if not clean_slug or "@" in clean_slug:
        raise HTTPException(status_code=404, detail=f"User '{username}' not found.")

    known_users = collect_known_users(GAME_SUMMARIES)
    target = _find_target_in_memory(clean_slug, known_users, viewer_id)

    if target is None and supabase.is_persistence_enabled():
        if is_valid_uuid(clean_slug):
            await ensure_profile_loaded(clean_slug)
        else:
            rows = await load_profile_by_display_name_from_db(clean_slug)
            for row in rows:
                uid = row.get("id")
                name = sanitize_public_name(row.get("display_name"))
                if uid and name:
                    PROFILE_NAMES.setdefault(uid, name)
                    PROFILE_META.setdefault(
                        uid,
                        {
                            "avatar_url": row.get("avatar_url"),
                            "created_at": row.get("created_at"),
                        },
                    )
        known_users = collect_known_users(GAME_SUMMARIES)
        target = _find_target_in_memory(clean_slug, known_users, viewer_id)

    if target is None:
        raise HTTPException(status_code=404, detail=f"User '{username}' not found.")

    if target.user_id not in PROFILE_META and supabase.is_persistence_enabled():
        await ensure_profile_meta_loaded(target.user_id)
        meta = PROFILE_META.get(target.user_id, {})
        if meta:
            target.avatar_url = meta.get("avatar_url")
            if meta.get("created_at"):
                target.created_at = meta.get("created_at")

    return await _build_profile_response(target, known_users, current_user, page, page_size)
