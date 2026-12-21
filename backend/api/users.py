"""FastAPI router for user profiles, career stats, shared games, and historical games."""

import asyncio

from api.games import refresh_lobby_summaries
from domain.board import PowerId
from domain.game_record import PowerLine
from domain.game_state import MultiplayerGameSummary
from domain.profile import CareerStats, UserGamesResponse, UserProfileResponse
from engine.game_over import is_game_over
from engine.game_record import is_stats_eligible, power_lines_from_ledger
from fastapi import APIRouter, Depends, HTTPException, Query
from security.auth import AuthUser, get_current_user
from services.profile_service import aggregate_career_stats_and_history, build_shared_games
from storage import supabase
from storage.completed_stats import COMPLETED_STATS_CACHE, get_completed_game_stats
from storage.game_results import stored_power_lines
from storage.profiles import (
    DEFAULT_DISPLAY_NAME,
    PROFILE_META,
    PROFILE_NAMES,
    ProfileRecord,
    collect_known_users,
    collect_summary_user_ids,
    ensure_profile_loaded,
    ensure_profile_meta_loaded,
    ensure_profiles_loaded,
    resolve_display_name,
    resolve_username_slug,
    sanitize_public_name,
)
from storage.store import GAME_SUMMARIES, GAMES, hydrate_summary_profiles
from storage.supabase_codec import is_valid_uuid
from storage.supabase_http import SupabaseUnavailable
from storage.supabase_profiles import load_profile_by_display_name_from_db
from storage.supabase_search import (
    load_summaries_by_room_codes_from_db,
    load_user_game_ids_from_db,
)

router = APIRouter(tags=["Users & Profiles"])

_DB_CONCURRENCY_LIMIT = 5
_PROFILES_UNAVAILABLE_DETAIL = "Profiles are unavailable right now. Please try again shortly."


def _profiles_unavailable_error(ex: SupabaseUnavailable) -> HTTPException:
    return HTTPException(status_code=503, detail=_PROFILES_UNAVAILABLE_DETAIL)


async def _ensure_user_games_loaded(user_id: str) -> None:
    if not supabase.is_persistence_enabled():
        return
    try:
        if is_valid_uuid(user_id):
            _, room_codes = await asyncio.gather(
                refresh_lobby_summaries(),
                load_user_game_ids_from_db(user_id),
            )
            missing = [gid for gid in room_codes if gid not in GAME_SUMMARIES]
            if missing:
                summaries = await load_summaries_by_room_codes_from_db(missing)
                try:
                    await ensure_profiles_loaded(collect_summary_user_ids(summaries.values()))
                except Exception as ex:
                    supabase.logger.debug("Profile refresh skipped during user games load: %s", ex)
                for gid, summary in summaries.items():
                    if gid not in GAMES and gid not in GAME_SUMMARIES:
                        hydrate_summary_profiles(summary)
                        GAME_SUMMARIES[gid] = summary
        else:
            await refresh_lobby_summaries()
    except SupabaseUnavailable as ex:
        raise _profiles_unavailable_error(ex) from ex


def _record_matches(lines: dict[PowerId, PowerLine], summary: MultiplayerGameSummary) -> bool:
    """Whether a stored record has the game's current winner (a stale one is rebuilt only when
    its ledger is next read)."""
    solo = {power for power, line in lines.items() if line.outcome == "solo"}
    return solo == ({summary.winner} if summary.winner else set())


def _finished_games_for_user(user_id: str) -> dict[str, MultiplayerGameSummary]:
    return {
        gid: summary
        for gid, summary in list(GAME_SUMMARIES.items())
        if not summary.is_sandbox
        and not summary.is_draft
        and (summary.status == "completed" or is_game_over(summary))
        and any(p.user_id == user_id for p in summary.participants.values())
    }


async def _fetch_stored_lines(
    finished: dict[str, MultiplayerGameSummary],
) -> dict[str, dict[PowerId, PowerLine]]:
    recorded = [gid for gid, summary in finished.items() if is_stats_eligible(gid, summary)]
    try:
        return await stored_power_lines(recorded)
    except SupabaseUnavailable as ex:
        raise _profiles_unavailable_error(ex) from ex


async def _stored_lines_only(user_id: str) -> dict[str, dict[PowerId, PowerLine] | None]:
    """Read stored per-power lines (and any already-cached ledgers) without loading full games."""
    finished = _finished_games_for_user(user_id)
    stored = await _fetch_stored_lines(finished)
    lines: dict[str, dict[PowerId, PowerLine] | None] = {}
    for gid, summary in finished.items():
        game_lines = stored.get(gid)
        if game_lines is None or not _record_matches(game_lines, summary):
            cached = COMPLETED_STATS_CACHE.get(gid)
            game_lines = power_lines_from_ledger(cached[1], summary.winner) if cached else None
        lines[gid] = game_lines
    return lines


async def _career_lines(user_id: str) -> dict[str, dict[PowerId, PowerLine] | None]:
    """Each finished game the user played: its per-power lines, read from the stored records in
    one batch. A game with no usable record (bot games, games won before records existed) falls
    back to its ledger concurrently. A failed read answers 503 rather than showing zeroed stats."""
    finished = _finished_games_for_user(user_id)
    stored = await _fetch_stored_lines(finished)

    lines: dict[str, dict[PowerId, PowerLine] | None] = {}
    missing: list[tuple[str, MultiplayerGameSummary]] = []
    for gid, summary in finished.items():
        game_lines = stored.get(gid)
        if game_lines is None or not _record_matches(game_lines, summary):
            missing.append((gid, summary))
        else:
            lines[gid] = game_lines

    if missing:
        sem = asyncio.Semaphore(_DB_CONCURRENCY_LIMIT)

        async def _load_ledger(gid: str, summary: MultiplayerGameSummary):
            async with sem:
                ledger = await get_completed_game_stats(gid, summary)
                return gid, (power_lines_from_ledger(ledger, summary.winner) if ledger else None)

        results = await asyncio.gather(*(_load_ledger(gid, summary) for gid, summary in missing))
        for gid, game_lines in results:
            lines[gid] = game_lines

    return lines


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


async def _resolve_me_target(current_user: AuthUser | None) -> ProfileRecord:
    if not current_user or not current_user.is_authenticated:
        raise HTTPException(status_code=401, detail="Authentication required.")

    try:
        await ensure_profile_meta_loaded(current_user.user_id)
        if current_user.user_id not in PROFILE_NAMES:
            await ensure_profile_loaded(current_user.user_id)
    except SupabaseUnavailable as ex:
        raise _profiles_unavailable_error(ex) from ex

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
    return rec


async def _resolve_username_target(username: str, viewer_id: str | None) -> ProfileRecord:
    clean_slug = username.strip()
    if not clean_slug or "@" in clean_slug:
        raise HTTPException(status_code=404, detail=f"User '{username}' not found.")

    known_users = collect_known_users(GAME_SUMMARIES)
    target = _find_target_in_memory(clean_slug, known_users, viewer_id)

    if target is None and supabase.is_persistence_enabled():
        try:
            if is_valid_uuid(clean_slug):
                await ensure_profile_meta_loaded(clean_slug)
                if clean_slug not in PROFILE_NAMES:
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
        except SupabaseUnavailable as ex:
            raise _profiles_unavailable_error(ex) from ex
        known_users = collect_known_users(GAME_SUMMARIES)
        target = _find_target_in_memory(clean_slug, known_users, viewer_id)

    if target is None:
        raise HTTPException(status_code=404, detail=f"User '{username}' not found.")

    meta = PROFILE_META.get(target.user_id)
    if (meta is None or "created_at" not in meta) and supabase.is_persistence_enabled():
        try:
            await ensure_profile_meta_loaded(target.user_id)
        except SupabaseUnavailable as ex:
            raise _profiles_unavailable_error(ex) from ex
        meta = PROFILE_META.get(target.user_id, {})
        if meta:
            target.avatar_url = meta.get("avatar_url")
            if meta.get("created_at"):
                target.created_at = meta.get("created_at")

    return target


def _build_profile_header(
    target: ProfileRecord, current_user: AuthUser | None
) -> UserProfileResponse:
    known_users = collect_known_users(GAME_SUMMARIES)
    target_rec = known_users.get(target.user_id, target)
    if target.user_id not in known_users:
        known_users[target.user_id] = target_rec

    viewer_id = current_user.user_id if current_user else None
    is_self = bool(viewer_id and viewer_id == target_rec.user_id)
    slug = resolve_username_slug(target_rec.user_id, target_rec.display_name, known_users)

    return UserProfileResponse(
        username=slug,
        display_name=target_rec.display_name,
        avatar_url=target_rec.avatar_url,
        joined_at=target_rec.created_at,
        is_self=is_self,
    )


def _build_user_games(
    target_id: str,
    lines_by_game: dict[str, dict[PowerId, PowerLine] | None],
    current_user: AuthUser | None,
    page: int,
    page_size: int,
) -> UserGamesResponse:
    viewer_id = current_user.user_id if current_user else None
    is_self = bool(viewer_id and viewer_id == target_id)
    _, history_page = aggregate_career_stats_and_history(
        target_id,
        GAME_SUMMARIES,
        lines_by_game,
        viewer_id=viewer_id,
        is_self=is_self,
        page=page,
        page_size=page_size,
    )
    shared_games = [] if is_self else build_shared_games(viewer_id, target_id, GAME_SUMMARIES)
    return UserGamesResponse(shared_games=shared_games, historical_games=history_page)


@router.get(
    "/api/users/me/profile",
    response_model=UserProfileResponse,
    summary="Get Current Signed-In User's Profile Header",
)
async def get_my_profile(current_user: AuthUser | None = Depends(get_current_user)):
    target = await _resolve_me_target(current_user)
    return _build_profile_header(target, current_user)


@router.get(
    "/api/users/{username}/profile",
    response_model=UserProfileResponse,
    summary="Get User Profile Header by Username or Slug",
)
async def get_user_profile(
    username: str,
    current_user: AuthUser | None = Depends(get_current_user),
):
    viewer_id = current_user.user_id if current_user else None
    target = await _resolve_username_target(username, viewer_id)
    return _build_profile_header(target, current_user)


@router.get(
    "/api/users/me/games",
    response_model=UserGamesResponse,
    summary="Get Current Signed-In User's Historical Games",
)
async def get_my_games(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=50),
    current_user: AuthUser | None = Depends(get_current_user),
):
    if not current_user or not current_user.is_authenticated:
        raise HTTPException(status_code=401, detail="Authentication required.")
    target, _ = await asyncio.gather(
        _resolve_me_target(current_user),
        _ensure_user_games_loaded(current_user.user_id),
    )
    lines_by_game = await _stored_lines_only(target.user_id)
    return _build_user_games(target.user_id, lines_by_game, current_user, page, page_size)


@router.get(
    "/api/users/{username}/games",
    response_model=UserGamesResponse,
    summary="Get User's Shared and Historical Games",
)
async def get_user_games(
    username: str,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=50),
    current_user: AuthUser | None = Depends(get_current_user),
):
    viewer_id = current_user.user_id if current_user else None
    target = await _resolve_username_target(username, viewer_id)
    await _ensure_user_games_loaded(target.user_id)
    lines_by_game = await _stored_lines_only(target.user_id)
    return _build_user_games(target.user_id, lines_by_game, current_user, page, page_size)


@router.get(
    "/api/users/me/stats",
    response_model=CareerStats,
    summary="Get Current Signed-In User's Career Statistics",
)
async def get_my_stats(current_user: AuthUser | None = Depends(get_current_user)):
    if not current_user or not current_user.is_authenticated:
        raise HTTPException(status_code=401, detail="Authentication required.")
    target, _ = await asyncio.gather(
        _resolve_me_target(current_user),
        _ensure_user_games_loaded(current_user.user_id),
    )
    lines_by_game = await _career_lines(target.user_id)
    viewer_id = current_user.user_id
    career_stats, _ = aggregate_career_stats_and_history(
        target.user_id,
        GAME_SUMMARIES,
        lines_by_game,
        viewer_id=viewer_id,
        is_self=True,
        page=1,
        page_size=1,
    )
    return career_stats


@router.get(
    "/api/users/{username}/stats",
    response_model=CareerStats,
    summary="Get User's Career Statistics",
)
async def get_user_stats(
    username: str,
    current_user: AuthUser | None = Depends(get_current_user),
):
    viewer_id = current_user.user_id if current_user else None
    target = await _resolve_username_target(username, viewer_id)
    await _ensure_user_games_loaded(target.user_id)
    lines_by_game = await _career_lines(target.user_id)
    is_self = bool(viewer_id and viewer_id == target.user_id)
    career_stats, _ = aggregate_career_stats_and_history(
        target.user_id,
        GAME_SUMMARIES,
        lines_by_game,
        viewer_id=viewer_id,
        is_self=is_self,
        page=1,
        page_size=1,
    )
    return career_stats
