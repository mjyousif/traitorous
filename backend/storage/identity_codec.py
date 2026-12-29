"""Engine-free identity, UUID, public display name, and actor serialization codecs."""

from __future__ import annotations

import uuid
from typing import Any

from domain.ids import DEFAULT_DISPLAY_NAME, DELETED_ACCOUNT_ID, DELETED_ACCOUNT_NAME


def is_valid_uuid(val: str | None) -> bool:
    """Return True when `val` is a valid UUID string."""
    if not val:
        return False
    try:
        uuid.UUID(str(val))
        return True
    except (ValueError, TypeError, AttributeError):
        return False


def sanitize_public_name(raw: str | None) -> str | None:
    """Collapse whitespace and reject empty strings, UUIDs, or email addresses (never slice `@`)."""
    clean = " ".join((raw or "").split())
    if not clean or "@" in clean or is_valid_uuid(clean):
        return None
    return clean


def decode_actor_ref(user_val: Any, guest_val: Any) -> str | None:
    """Decode a nullable `(user_id, guest_id)` pair into a single actor identifier."""
    if user_val and is_valid_uuid(str(user_val)):
        return str(user_val)
    if guest_val:
        return str(guest_val)
    return None


def decode_actor_identity(
    user_val: Any,
    guest_val: Any,
    guest_display_name: Any = None,
) -> tuple[str, str]:
    """Decode `(user_id, guest_id, guest_display_name)` into `(effective_uid, display_name)`.

    Registered UUIDs resolve to `"Envoy"` here (hydrated later from `public.profiles`);
    rows with neither a valid UUID nor a `guest_id` represent a deleted account (`on delete set null`).
    """
    if user_val and is_valid_uuid(str(user_val)):
        return str(user_val), DEFAULT_DISPLAY_NAME
    if guest_val:
        clean = sanitize_public_name(
            guest_display_name if isinstance(guest_display_name, str) else None
        )
        return str(guest_val), clean or DEFAULT_DISPLAY_NAME
    return DELETED_ACCOUNT_ID, DELETED_ACCOUNT_NAME


def serialize_actor_ref(raw_uid: str | None) -> tuple[str | None, str | None]:
    """Split a raw actor ID into `(uuid_or_none, guest_id_or_none)`, stripping emails."""
    clean = (raw_uid or "").strip()
    if not clean or clean == DELETED_ACCOUNT_ID:
        return None, None
    if is_valid_uuid(clean):
        return clean, None
    return None, "guest" if "@" in clean else clean


def serialize_actor_identity(
    raw_uid: str | None,
    display_name: str | None,
) -> tuple[str | None, str | None, str | None]:
    """Split `(raw_uid, display_name)` into `(user_id, guest_id, guest_display_name)` for RPCs.

    Strips emails and UUID display names so PII never enters persisted columns.
    """
    clean_uid = (raw_uid or "").strip()
    if clean_uid == DELETED_ACCOUNT_ID:
        return None, None, None
    if is_valid_uuid(clean_uid):
        return clean_uid, None, None
    guest_id = "guest" if (not clean_uid or "@" in clean_uid) else clean_uid
    guest_name = sanitize_public_name(display_name)
    return None, guest_id, guest_name
