"""Serialization and row-decoding codec for `public.game_bans`."""

from datetime import UTC, datetime
from typing import Any

from domain.game_state import GameBan, GameParticipant, MultiplayerGameSummary
from domain.ids import DELETED_ACCOUNT_ID
from storage.identity_codec import (
    decode_actor_identity,
    decode_actor_ref,
    serialize_actor_identity,
    serialize_actor_ref,
)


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
            effective_uid, display_name = decode_actor_identity(
                item.get("user_id"),
                item.get("guest_id"),
                item.get("guest_display_name"),
            )
            raw_reason = str(item.get("reason") or "host_ban")
            reason = "surrender" if raw_reason == "surrender" else "host_ban"
            seen_users.add(effective_uid)
            bans.append(
                GameBan(
                    user_id=effective_uid,
                    display_name=display_name,
                    reason=reason,
                    banned_by=decode_actor_ref(
                        item.get("banned_by"), item.get("banned_by_guest_id")
                    ),
                    banned_at=str(item.get("banned_at") or datetime.now(UTC).isoformat()),
                    lifted_by=decode_actor_ref(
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


def serialize_ban_for_rpc(ban: GameBan) -> dict[str, Any]:
    """Serialize one `GameBan` for `public.sync_game_bans`, stripping PII."""
    user_id, guest_id, guest_display_name = serialize_actor_identity(ban.user_id, ban.display_name)
    banned_by_uuid, banned_by_guest = serialize_actor_ref(ban.banned_by)
    lifted_by_uuid, lifted_by_guest = serialize_actor_ref(ban.lifted_by)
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
