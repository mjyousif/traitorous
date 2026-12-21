"""Serialization and row-decoding codec for `public.game_bans`."""

import uuid
from datetime import UTC, datetime
from typing import Any

from domain.game_state import GameBan, GameParticipant, MultiplayerGameSummary
from domain.ids import DELETED_ACCOUNT_ID, DELETED_ACCOUNT_NAME


def _is_valid_uuid(value: str | None) -> bool:
    if not value:
        return False
    try:
        uuid.UUID(str(value))
        return True
    except (ValueError, TypeError, AttributeError):
        return False


def _decode_actor_ref(user_val: Any, guest_val: Any) -> str | None:
    if user_val and _is_valid_uuid(str(user_val)):
        return str(user_val)
    if guest_val:
        return str(guest_val)
    return None


def decode_game_bans(
    raw_bans: Any,
    surrendered_participants: list[GameParticipant],
) -> list[GameBan]:
    """Decode `public.game_bans` rows into `GameBan` records (or synthesize from surrendered rows)."""
    bans: list[GameBan] = []
    seen_users: set[str] = set()
    if raw_bans is not None:
        if not isinstance(raw_bans, list):
            raise ValueError("game_bans must be a list")
        for item in raw_bans:
            if not isinstance(item, dict):
                raise ValueError("game_bans row must be an object")
            uid_val = item.get("user_id")
            gid_val = item.get("guest_id")
            if uid_val and _is_valid_uuid(str(uid_val)):
                effective_uid = str(uid_val)
                display_name = "Envoy"
            elif gid_val:
                effective_uid = str(gid_val)
                raw_name = item.get("guest_display_name")
                clean_name = raw_name.strip() if isinstance(raw_name, str) else ""
                display_name = clean_name if clean_name and "@" not in clean_name else "Envoy"
            else:
                effective_uid = DELETED_ACCOUNT_ID
                display_name = DELETED_ACCOUNT_NAME
            raw_reason = str(item.get("reason") or "host_ban")
            reason = "surrender" if raw_reason == "surrender" else "host_ban"
            seen_users.add(effective_uid)
            bans.append(
                GameBan(
                    user_id=effective_uid,
                    display_name=display_name,
                    reason=reason,
                    banned_by=_decode_actor_ref(
                        item.get("banned_by"), item.get("banned_by_guest_id")
                    ),
                    banned_at=str(item.get("banned_at") or datetime.now(UTC).isoformat()),
                    lifted_by=_decode_actor_ref(
                        item.get("lifted_by"), item.get("lifted_by_guest_id")
                    ),
                    lifted_at=item.get("lifted_at"),
                )
            )
    for sp in surrendered_participants:
        if sp.user_id not in seen_users:
            seen_users.add(sp.user_id)
            bans.append(
                GameBan(
                    user_id=sp.user_id,
                    display_name=sp.display_name,
                    reason="surrender",
                    banned_by=sp.user_id,
                    banned_at=str(sp.surrendered_at or sp.joined_at),
                    lifted_at=sp.ban_lifted_at,
                )
            )
    return bans


def _serialize_actor_ref(raw_uid: str | None) -> tuple[str | None, str | None]:
    clean = (raw_uid or "").strip()
    if not clean or clean == DELETED_ACCOUNT_ID:
        return None, None
    if _is_valid_uuid(clean):
        return clean, None
    return None, "guest" if "@" in clean else clean


def serialize_ban_for_rpc(ban: GameBan) -> dict[str, Any]:
    """Serialize one `GameBan` for `public.sync_game_bans`, stripping PII."""
    raw_uid = (ban.user_id or "").strip()
    user_id: str | None = None
    guest_id: str | None = None
    guest_display_name: str | None = None
    if raw_uid == DELETED_ACCOUNT_ID:
        pass
    elif _is_valid_uuid(raw_uid):
        user_id = raw_uid
    else:
        guest_id = "guest" if (not raw_uid or "@" in raw_uid) else raw_uid
        raw_name = (ban.display_name or "").strip()
        guest_display_name = raw_name if raw_name and "@" not in raw_name else None

    banned_by_uuid, banned_by_guest = _serialize_actor_ref(ban.banned_by)
    lifted_by_uuid, lifted_by_guest = _serialize_actor_ref(ban.lifted_by)
    return {
        "user_id": user_id,
        "guest_id": guest_id,
        "guest_display_name": guest_display_name,
        "reason": ban.reason,
        "banned_by": banned_by_uuid,
        "banned_by_guest_id": banned_by_guest,
        "banned_at": ban.banned_at,
        "lifted_by": lifted_by_uuid,
        "lifted_by_guest_id": lifted_by_guest,
        "lifted_at": ban.lifted_at,
    }


def build_game_bans_payload(summary: MultiplayerGameSummary) -> list[dict[str, Any]]:
    """Build `p_bans` for `public.sync_game_bans`."""
    return [
        serialize_ban_for_rpc(ban)
        for ban in summary.bans
        if ban.user_id and ban.user_id != DELETED_ACCOUNT_ID
    ]
