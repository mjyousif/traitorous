"""Centralized UUID-based profile name resolution and public name sanitization."""

from collections.abc import Mapping
from dataclasses import dataclass

from domain.game_state import AdminActionLogEntry, GameParticipant, MultiplayerGameSummary
from domain.ids import DEFAULT_GAME_ID
from storage import supabase
from storage.supabase_codec import is_valid_uuid

PROFILE_NAMES: dict[str, str] = {}
PROFILE_META: dict[str, dict[str, str | None]] = {}

DEFAULT_DISPLAY_NAME = "Envoy"
UNKNOWN_HOST_NAME = "Unknown host"


@dataclass(slots=True)
class ProfileRecord:
    """Resolved public user identity for search and profile views (never holds emails)."""

    user_id: str
    display_name: str
    avatar_url: str | None = None
    created_at: str | None = None


def sanitize_public_name(raw: str | None) -> str | None:
    """Collapse whitespace and reject empty strings, UUIDs, or email addresses (never slice `@`)."""
    clean = " ".join((raw or "").split())
    if not clean or "@" in clean or is_valid_uuid(clean):
        return None
    return clean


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


async def ensure_profile_loaded(user_id: str | None) -> None:
    """Populate `PROFILE_NAMES[user_id]` on demand from `public.profiles` for a registered UUID."""
    if (
        not is_valid_uuid(user_id)
        or user_id in PROFILE_NAMES
        or not supabase.is_persistence_enabled()
    ):
        return
    name = await supabase.load_profile_name_from_db(user_id)  # type: ignore[arg-type]
    clean = sanitize_public_name(name)
    if clean and user_id:
        PROFILE_NAMES[user_id] = clean


async def ensure_profile_meta_loaded(user_id: str | None) -> None:
    """Populate `PROFILE_META[user_id]` (and name if missing) on demand from `public.profiles`."""
    if (
        not is_valid_uuid(user_id)
        or user_id in PROFILE_META
        or not supabase.is_persistence_enabled()
    ):
        return
    row = await supabase.load_profile_row_from_db(user_id)  # type: ignore[arg-type]
    if not row or not user_id:
        return
    PROFILE_META[user_id] = {
        "avatar_url": row.get("avatar_url"),
        "created_at": row.get("created_at"),
    }
    clean = sanitize_public_name(row.get("display_name"))
    if clean:
        PROFILE_NAMES.setdefault(user_id, clean)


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

    for gid, summary in list(summaries.items()):
        if gid == DEFAULT_GAME_ID or summary.is_sandbox or summary.is_draft:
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
