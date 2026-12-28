"""Centralized UUID-based profile name resolution and public name sanitization."""

import time
from collections.abc import Iterable, Mapping
from dataclasses import dataclass

from domain.game_state import AdminActionLogEntry, GameParticipant, MultiplayerGameSummary
from domain.ids import DEFAULT_DISPLAY_NAME
from storage import supabase
from storage.identity_codec import is_valid_uuid, sanitize_public_name

PROFILE_NAMES: dict[str, str] = {}
PROFILE_META: dict[str, dict[str, str | None]] = {}
PROFILE_FETCHED_AT: dict[str, float] = {}
PROFILE_TTL_SECONDS = 300.0

UNKNOWN_HOST_NAME = "Unknown host"


@dataclass(slots=True)
class ProfileRecord:
    """Resolved public user identity for search and profile views (never holds emails)."""

    user_id: str
    display_name: str
    avatar_url: str | None = None
    created_at: str | None = None


def participant_name_for_id(
    summary: MultiplayerGameSummary | None,
    user_id: str | None,
) -> str | None:
    """Return a sanitized inline `display_name` for a non-UUID participant matching `user_id`."""
    if not summary or not user_id:
        return None
    for part in summary.participants.values():
        if part.user_id == user_id:
            clean = sanitize_public_name(part.display_name)
            if clean:
                return clean
    return None


def resolve_display_name(
    user_id: str | None,
    *,
    fallback: str | None = None,
    default: str = DEFAULT_DISPLAY_NAME,
) -> str:
    """Resolve a user's public display name from PROFILE_NAMES by UUID, defaulting to `default`.

    For registered UUID users, `public.profiles` (`PROFILE_NAMES`) is the single source of truth;
    inline/request fallbacks are ignored so stale or spoofed names are never trusted.
    """
    if is_valid_uuid(user_id):
        return sanitize_public_name(PROFILE_NAMES.get(user_id or "")) or default
    return (
        sanitize_public_name(PROFILE_NAMES.get(user_id or ""))
        or sanitize_public_name(fallback)
        or default
    )


def resolve_participant_name(
    part: GameParticipant | None,
    *,
    default: str = DEFAULT_DISPLAY_NAME,
) -> str:
    """Resolve a match participant's public display name."""
    if part is None:
        return default
    return resolve_display_name(part.user_id, fallback=part.display_name, default=default)


def resolve_host_name(summary: MultiplayerGameSummary) -> str:
    """Resolve the match host's public display name, never exposing an email."""
    if summary.creator_id:
        if is_valid_uuid(summary.creator_id):
            return resolve_display_name(summary.creator_id, default=DEFAULT_DISPLAY_NAME)
        return (
            sanitize_public_name(PROFILE_NAMES.get(summary.creator_id))
            or participant_name_for_id(summary, summary.creator_id)
            or sanitize_public_name(summary.created_by)
            or DEFAULT_DISPLAY_NAME
        )
    return sanitize_public_name(summary.created_by) or UNKNOWN_HOST_NAME


def resolve_actor_name(
    entry: AdminActionLogEntry,
    summary: MultiplayerGameSummary | None = None,
) -> str:
    """Resolve an admin action log actor's public display name from `actor_id` / `PROFILE_NAMES`."""
    if entry.actor_id:
        if is_valid_uuid(entry.actor_id):
            return resolve_display_name(entry.actor_id, default=DEFAULT_DISPLAY_NAME)
        return resolve_display_name(
            entry.actor_id,
            fallback=participant_name_for_id(summary, entry.actor_id) or entry.actor,
            default=DEFAULT_DISPLAY_NAME,
        )
    return sanitize_public_name(entry.actor) or DEFAULT_DISPLAY_NAME


def mark_profile_fresh(user_id: str | None) -> None:
    """Record that `user_id`'s profile name was just fetched or updated."""
    if is_valid_uuid(user_id) and user_id:
        PROFILE_FETCHED_AT[user_id] = time.monotonic()


def _is_profile_fresh(user_id: str) -> bool:
    fetched = PROFILE_FETCHED_AT.get(user_id)
    if fetched is None:
        return True
    return (time.monotonic() - fetched) < PROFILE_TTL_SECONDS


def cache_profile_row(
    user_id: str,
    row: Mapping[str, str | None],
    *,
    overwrite_name: bool = True,
) -> None:
    """Populate `PROFILE_NAMES` and `PROFILE_META` from a loaded `public.profiles` row."""
    if not user_id or not is_valid_uuid(user_id):
        return
    clean = sanitize_public_name(row.get("display_name"))
    if clean:
        if overwrite_name:
            PROFILE_NAMES[user_id] = clean
        else:
            PROFILE_NAMES.setdefault(user_id, clean)
    meta = dict(PROFILE_META.get(user_id, {}))
    for field in ("full_name", "avatar_url", "created_at"):
        if field in row:
            meta[field] = row.get(field)
    if meta:
        PROFILE_META[user_id] = meta
    mark_profile_fresh(user_id)


async def ensure_profile_loaded(user_id: str | None) -> None:
    """Populate `PROFILE_NAMES[user_id]` on demand from `public.profiles` for a registered UUID."""
    if (
        not user_id
        or not is_valid_uuid(user_id)
        or (user_id in PROFILE_NAMES and _is_profile_fresh(user_id))
        or not supabase.is_persistence_enabled()
    ):
        return
    try:
        name = await supabase.load_profile_name_from_db(user_id)
    except supabase.SupabaseUnavailable:
        if user_id in PROFILE_NAMES:
            mark_profile_fresh(user_id)
        return
    clean = sanitize_public_name(name)
    if clean:
        PROFILE_NAMES[user_id] = clean
    mark_profile_fresh(user_id)


async def ensure_profile_meta_loaded(user_id: str | None) -> None:
    """Populate `PROFILE_META[user_id]` (and name if missing) on demand from `public.profiles`."""
    if not user_id or not is_valid_uuid(user_id) or not supabase.is_persistence_enabled():
        return
    cached = PROFILE_META.get(user_id)
    has_cached = cached is not None and "created_at" in cached
    if has_cached and _is_profile_fresh(user_id):
        return
    try:
        row = await supabase.load_profile_row_from_db(user_id)
    except supabase.SupabaseUnavailable:
        if has_cached:
            return
        raise
    if not row:
        return
    cache_profile_row(user_id, row, overwrite_name=True)


def collect_summary_user_ids(summaries: Iterable[MultiplayerGameSummary | None]) -> set[str]:
    """Collect all valid registered user UUIDs referenced as host or participant in summaries."""
    uids: set[str] = set()
    for summary in summaries:
        if summary is None:
            continue
        if is_valid_uuid(summary.creator_id) and summary.creator_id:
            uids.add(summary.creator_id)
        for part in summary.participants.values():
            if is_valid_uuid(part.user_id) and part.user_id:
                uids.add(part.user_id)
        for part in summary.surrendered_participants:
            if is_valid_uuid(part.user_id) and part.user_id:
                uids.add(part.user_id)
        for ban in summary.bans:
            for uid in (ban.user_id, ban.banned_by, ban.lifted_by):
                if is_valid_uuid(uid) and uid:
                    uids.add(uid)
    return uids


async def ensure_profiles_loaded(
    user_ids: Iterable[str],
    *,
    ttl: float = PROFILE_TTL_SECONDS,
) -> None:
    """Batch-fetch missing or TTL-expired profile names by UUID via `id=in.(...)`."""
    if not supabase.is_persistence_enabled():
        return
    now = time.monotonic()
    to_fetch: list[str] = []
    seen: set[str] = set()
    for uid in user_ids:
        if not uid or uid in seen or not is_valid_uuid(uid):
            continue
        seen.add(uid)
        fetched_at = PROFILE_FETCHED_AT.get(uid)
        if fetched_at is not None:
            if (now - fetched_at) >= ttl:
                to_fetch.append(uid)
        elif uid not in PROFILE_NAMES:
            to_fetch.append(uid)

    if not to_fetch:
        return

    fetched = await supabase.load_profile_names_by_ids_from_db(to_fetch)
    if fetched is None:
        return

    refreshed_at = time.monotonic()
    for uid in to_fetch:
        clean = sanitize_public_name(fetched.get(uid))
        if clean:
            PROFILE_NAMES[uid] = clean
        PROFILE_FETCHED_AT[uid] = refreshed_at


def collect_known_users(
    summaries: Mapping[str, MultiplayerGameSummary],
) -> dict[str, ProfileRecord]:
    """Build a sanitized map of `user_id -> ProfileRecord` from profiles and match participants."""
    users: dict[str, ProfileRecord] = {}

    for uid, raw_name in list(PROFILE_NAMES.items()):
        if not uid or uid == "guest" or "@" in uid:
            continue
        clean = sanitize_public_name(raw_name) or DEFAULT_DISPLAY_NAME
        meta = PROFILE_META.get(uid, {})
        users[uid] = ProfileRecord(
            user_id=uid,
            display_name=clean,
            avatar_url=meta.get("avatar_url"),
            created_at=meta.get("created_at"),
        )

    for summary in list(summaries.values()):
        if summary.is_sandbox or summary.is_draft:
            continue
        for part in summary.participants.values():
            uid = (part.user_id or "").strip()
            if not uid or uid == "guest" or "@" in uid:
                continue
            meta = PROFILE_META.get(uid, {})
            db_created = meta.get("created_at")
            existing = users.get(uid)
            if existing is None:
                users[uid] = ProfileRecord(
                    user_id=uid,
                    display_name=resolve_participant_name(part),
                    avatar_url=meta.get("avatar_url"),
                    created_at=db_created or part.joined_at or None,
                )
            elif not db_created and part.joined_at:
                if existing.created_at is None or part.joined_at < existing.created_at:
                    existing.created_at = part.joined_at

    return users


def resolve_username_slug(
    user_id: str,
    display_name: str,
    known_users: Mapping[str, ProfileRecord],
) -> str:
    """Use `display_name` as the URL slug when unique among known users, else fall back to `user_id`."""
    lowered = display_name.lower()
    matches = sum(1 for rec in known_users.values() if rec.display_name.lower() == lowered)
    return display_name if matches == 1 else user_id
