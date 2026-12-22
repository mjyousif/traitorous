"""Serialization and row-decoding codec for normalized Supabase persistence."""

import logging
import re
import uuid
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from domain.board import PowerId, UnitType, validate_power_id
from domain.game_rules import GameRules
from domain.game_state import (
    BoardPreview,
    GameParticipant,
    GameState,
    MultiplayerGameSummary,
    PreviewUnit,
)
from domain.ids import DEFAULT_MAP_ID, DELETED_ACCOUNT_ID, DELETED_ACCOUNT_NAME
from engine.adjudicator.territory import displayed_owners
from engine.topology.registry import find_topology
from storage.supabase_ban_codec import build_game_bans_payload, decode_game_bans

logger = logging.getLogger("diplomacy.database")

_EMAIL_TOKEN_RE = re.compile(r'[^\s()<>"]+@[^\s()<>"]+')

# Rebuilt from the board on refresh and for every viewer, never saved.
DERIVED_STATE_FIELDS = {"unit_options", "preview"}

# Stripped from per-phase snapshots stored in public.game_phases to avoid O(N^2) bloat.
PHASE_EXCLUDED_FIELDS = {
    "unit_options",
    "preview",
    "issues",
    "timer",
    "finalized_powers",
    "turn_history",
    "admin_log",
}

# Canonical application/DB match statuses. `pregame` is the waiting room before the host's Start
# (#292; not the legacy `lobby`, which old migrations still rewrite to `waiting` on every deploy).
# The legacy `lobby` and `in_progress` were dropped in Phase 2.
APP_TO_DB_STATUS = {
    "pregame": "pregame",
    "waiting": "waiting",
    "active": "active",
    "completed": "completed",
}
DB_TO_APP_STATUS = {
    "pregame": "pregame",
    "waiting": "waiting",
    "active": "active",
    "completed": "completed",
}

VALID_GAME_TYPES = {"PUBLIC", "PRIVATE", "SANDBOX", "DRAFT"}


@dataclass(slots=True)
class LoadedGame:
    """Result of loading a game row from Supabase (with lazy phase history by default)."""

    state: GameState
    summary: MultiplayerGameSummary | None
    history: list[GameState] | None
    passcode: str | None
    phase_count: int = 0
    db_id: str | None = None


def is_valid_uuid(val: str | None) -> bool:
    """Return True when `val` is a valid UUID string."""
    if not val:
        return False
    try:
        uuid.UUID(str(val))
        return True
    except (ValueError, AttributeError):
        return False


def to_db_status(app_status: str) -> str:
    return APP_TO_DB_STATUS.get(app_status, "waiting")


def to_app_status(db_status: str) -> str:
    return DB_TO_APP_STATUS.get(db_status, "waiting")


def game_type_from_summary(summary: MultiplayerGameSummary | None) -> str:
    """Derive the canonical mutually-exclusive `game_type` from summary flags."""
    if summary is None:
        return "PUBLIC"
    if summary.is_sandbox:
        return "DRAFT" if summary.is_draft else "SANDBOX"
    if summary.is_private:
        return "PRIVATE"
    return "PUBLIC"


def is_lobby_hidden(summary: MultiplayerGameSummary | None) -> bool:
    """True when a completed match has been hidden by every active participant (including any host)."""
    if summary is None or summary.status != "completed" or not summary.participants:
        return False
    if not all(p.hidden_at is not None for p in summary.participants.values()):
        return False
    if summary.creator_id:
        return any(p.user_id == summary.creator_id for p in summary.participants.values())
    return True


def flags_from_game_type(game_type: str) -> tuple[bool, bool, bool]:
    """Return `(is_private, is_sandbox, is_draft)` for a `game_type` value."""
    gt = game_type.upper()
    if gt == "DRAFT":
        return (False, True, True)
    if gt == "SANDBOX":
        return (False, True, False)
    if gt == "PRIVATE":
        return (True, False, False)
    return (False, False, False)


def parse_iso_timestamp_to_epoch(val: Any) -> float | None:
    """Convert an ISO8601 timestamp string or numeric epoch to a Unix float."""
    if val is None:
        return None
    if isinstance(val, int | float):
        return float(val)
    if isinstance(val, str):
        raw = val.strip()
        if not raw:
            return None
        try:
            dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=UTC)
            return dt.timestamp()
        except ValueError:
            return None
    return None


def epoch_to_iso_timestamp(val: float | None) -> str | None:
    """Convert a Unix epoch float to an ISO8601 UTC timestamp string."""
    if val is None:
        return None
    return datetime.fromtimestamp(float(val), tz=UTC).isoformat()


def build_board_preview_from_raw(
    raw: Any,
    map_id: str = DEFAULT_MAP_ID,
    inactive_powers: Iterable[PowerId] = (),
) -> BoardPreview | None:
    """Build a BoardPreview from Postgres `board_preview(g)` output (or None when absent)."""
    if raw is None:
        return None
    if not isinstance(raw, dict):
        raise ValueError("board_preview must be a JSON object")

    raw_ownership = raw.get("ownership") or {}
    raw_units = raw.get("units") or []
    if not isinstance(raw_ownership, dict) or not isinstance(raw_units, list):
        raise ValueError("board_preview ownership/units have invalid types")

    ownership: dict[str, PowerId] = {
        str(prov): validate_power_id(str(pwr)) for prov, pwr in raw_ownership.items()
    }
    units: list[PreviewUnit] = []
    for u in raw_units:
        if not isinstance(u, dict):
            raise ValueError("board_preview unit entry must be an object")
        if u.get("is_dislodged"):
            continue
        units.append(
            PreviewUnit(
                power=validate_power_id(str(u["power"])),
                unit_type=UnitType(u["unit_type"]),
                province=str(u["province"]),
                coast=u.get("coast"),
            )
        )
    topo = find_topology(map_id)
    if topo is None:
        return None
    shown = displayed_owners(ownership, topology=topo, inactive_powers=inactive_powers)
    return BoardPreview(ownership=shown, units=units)


def _decode_normalized_participants(
    raw_parts: Any,
) -> tuple[dict[str, GameParticipant], list[PowerId], list[PowerId], list[GameParticipant]]:
    """Decode embedded `game_participants` rows into active seats, status lists, and surrendered history."""
    if raw_parts is None:
        return {}, [], [], []
    if not isinstance(raw_parts, list):
        raise ValueError("game_participants must be a list")

    participants: dict[str, GameParticipant] = {}
    finalized: list[PowerId] = []
    surrendered: list[PowerId] = []
    surrendered_participants: list[GameParticipant] = []
    for item in raw_parts:
        if not isinstance(item, dict):
            raise ValueError("participant row must be an object")
        is_left = item.get("left_at") is not None
        is_surrendered = bool(item.get("surrendered", False))
        if is_left and not is_surrendered:
            continue
        pwr = validate_power_id(str(item["power"]))
        uid_val = item.get("user_id")
        gid_val = item.get("guest_id")
        if uid_val and is_valid_uuid(str(uid_val)):
            effective_uid = str(uid_val)
            display_name = "Envoy"
        elif not uid_val and not gid_val:
            # Both ids are null only once the seat's account was deleted (`on delete set null`).
            effective_uid = DELETED_ACCOUNT_ID
            display_name = DELETED_ACCOUNT_NAME
        else:
            effective_uid = str(gid_val or "guest")
            raw_guest_name = item.get("guest_display_name")
            clean_name = raw_guest_name.strip() if isinstance(raw_guest_name, str) else ""
            display_name = clean_name if clean_name and "@" not in clean_name else "Envoy"
        part = GameParticipant(
            user_id=effective_uid,
            display_name=display_name,
            power=pwr,
            joined_at=str(item.get("joined_at") or datetime.now(UTC).isoformat()),
            surrendered=is_surrendered,
            surrendered_at=item.get("surrendered_at"),
            ban_lifted_at=item.get("ban_lifted_at"),
            game_over_seen_at=item.get("game_over_seen_at"),
            hidden_at=item.get("hidden_at"),
        )
        if is_surrendered:
            surrendered_participants.append(part)
            # Legacy surrendered-and-staying rows (`left_at is null` + `surrendered = true`)
            # load as surrendered-and-out so their seats are claimable.
            if not is_left and pwr not in surrendered:
                surrendered.append(pwr)
            continue
        participants[pwr] = part
        if item.get("is_finalized"):
            finalized.append(pwr)
    return participants, finalized, surrendered, surrendered_participants


def build_summary_from_row(row: dict[str, Any]) -> MultiplayerGameSummary | None:
    """Build a MultiplayerGameSummary from a normalized `multiplayer_games` row.

    Returns None when stored summary/participant/preview data cannot be validated so a broken
    private game is withheld rather than exposed as public/unprotected.
    """
    room_code = row.get("room_code", "")
    try:
        raw_gt = row.get("game_type")
        if raw_gt is None:
            raise ValueError("Missing game_type")
        gt = str(raw_gt).upper()
        if gt not in VALID_GAME_TYPES:
            raise ValueError(f"Unknown game_type {gt!r}")
        is_private, is_sandbox, is_draft = flags_from_game_type(gt)

        raw_status = str(row.get("status") or "waiting")
        if raw_status not in DB_TO_APP_STATUS:
            raise ValueError(f"Unknown status {raw_status!r}")

        map_id = str(row.get("map_id") or DEFAULT_MAP_ID).strip() or DEFAULT_MAP_ID
        participants, finalized, surrendered, surrendered_participants = (
            _decode_normalized_participants(row.get("game_participants"))
        )
        # A row saved before the column existed reads `{}`: a classic game.
        rules = GameRules.model_validate(row.get("rules") or {})
        board = build_board_preview_from_raw(
            row.get("board_preview"), map_id=map_id, inactive_powers=rules.inactive_powers
        )
        raw_winner = row.get("winner")
        parsed_winner = validate_power_id(str(raw_winner)) if raw_winner else None
        draw_powers = [validate_power_id(str(p)) for p in (row.get("draw_powers") or [])]
        app_status = to_app_status(raw_status)
        raw_required = row.get("required_powers")
        if raw_required is not None:
            required_powers = [validate_power_id(str(p)) for p in raw_required]
        elif is_sandbox or app_status in ("pregame", "completed") or parsed_winner or draw_powers:
            required_powers = []
        else:
            surrendered_set = set(surrendered)
            required_powers = [p for p in participants if p not in surrendered_set]
        creator_id = (
            str(row["host_user_id"])
            if row.get("host_user_id")
            else (str(row["creator_guest_id"]) if row.get("creator_guest_id") else None)
        )
        has_pw = (
            bool(row["has_passcode"])
            if "has_passcode" in row and row.get("has_passcode") is not None
            else bool(row.get("passcode"))
        )
        bans = decode_game_bans(row.get("game_bans"), surrendered_participants)
        return MultiplayerGameSummary(
            game_id=room_code,
            name=row.get("name") or f"Match {room_code}",
            map_id=map_id,
            status=app_status,
            winner=parsed_winner,
            draw_powers=draw_powers,
            completed_at=row.get("completed_at"),
            season=row.get("season", "Spring"),
            year=int(row.get("year", 1901)),
            phase=row.get("phase", "Movement"),
            created_by="",
            creator_id=creator_id,
            created_at=row.get("created_at") or datetime.now(UTC).isoformat(),
            last_moved_at=row.get("last_moved_at"),
            participants=participants,
            surrendered_participants=surrendered_participants,
            finalized_powers=finalized,
            required_powers=required_powers,
            surrendered_powers=surrendered,
            is_sandbox=is_sandbox,
            is_draft=is_draft,
            is_private=is_private,
            has_passcode=has_pw,
            board=board,
            deadline=parse_iso_timestamp_to_epoch(row.get("deadline")),
            rules=rules,
            bans=bans,
        )
    except Exception as ex:
        logger.warning(
            "Stored summary of '%s' is unreadable, so the game is withheld: %s",
            room_code,
            ex,
        )
        return None


def serialize_participant_for_rpc(part: GameParticipant, *, is_finalized: bool) -> dict[str, Any]:
    """Serialize one seat for `public.sync_game_participants`, stripping PII."""
    raw_uid = (part.user_id or "").strip()
    user_id: str | None = None
    guest_id: str | None = None
    guest_display_name: str | None = None
    if raw_uid == DELETED_ACCOUNT_ID:
        # A deleted account's seat names nobody: both ids stay null, as the foreign key left them.
        pass
    elif is_valid_uuid(raw_uid):
        user_id = raw_uid
    else:
        user_id = None
        guest_id = "guest" if (not raw_uid or "@" in raw_uid) else raw_uid
        raw_name = (part.display_name or "").strip()
        guest_display_name = raw_name if raw_name and "@" not in raw_name else None

    return {
        "power": part.power,
        "user_id": user_id,
        "guest_id": guest_id,
        "guest_display_name": guest_display_name,
        "joined_at": part.joined_at,
        "surrendered": bool(part.surrendered),
        "surrendered_at": part.surrendered_at,
        "ban_lifted_at": part.ban_lifted_at,
        "game_over_seen_at": part.game_over_seen_at,
        "hidden_at": part.hidden_at,
        "is_finalized": bool(is_finalized),
    }


def build_sync_participants_payload(
    summary: MultiplayerGameSummary, finalized_powers: Iterable[PowerId]
) -> list[dict[str, Any]]:
    """Build `p_seats` for `public.sync_game_participants` (active seats only)."""
    finalized_set = set(finalized_powers)
    return [
        serialize_participant_for_rpc(part, is_finalized=part.power in finalized_set)
        for part in summary.participants.values()
    ]


def build_surrendered_participants_payload(
    summary: MultiplayerGameSummary,
) -> list[dict[str, Any]]:
    """Build `p_surrendered` for `public.sync_surrendered_participants`."""
    return [
        serialize_participant_for_rpc(part, is_finalized=False)
        for part in summary.surrendered_participants
    ]


def build_participant_rpc_calls(
    game_db_id: str,
    summary: MultiplayerGameSummary,
    finalized_powers: Iterable[PowerId],
    surrendered_powers: Iterable[PowerId],
    *,
    phase_index: int = 0,
) -> list[tuple[str, str, str, dict[str, Any]]]:
    """Build `(op_name, rpc_name, description, json_payload)` tuples for participant sync."""
    phase_idx = max(0, int(phase_index))
    calls: list[tuple[str, str, str, dict[str, Any]]] = [
        (
            "sync_participants",
            "sync_game_participants",
            f"participant sync for '{summary.game_id}'",
            {
                "p_game_id": game_db_id,
                "p_seats": build_sync_participants_payload(summary, finalized_powers),
                "p_surrendered_powers": list(surrendered_powers),
                "p_phase_index": phase_idx,
            },
        )
    ]
    if surrendered_payload := build_surrendered_participants_payload(summary):
        calls.append(
            (
                "sync_surrendered_participants",
                "sync_surrendered_participants",
                f"surrendered participant sync for '{summary.game_id}'",
                {
                    "p_game_id": game_db_id,
                    "p_surrendered": surrendered_payload,
                    "p_phase_index": phase_idx,
                },
            )
        )
    if bans_payload := build_game_bans_payload(summary):
        calls.append(
            (
                "sync_game_bans",
                "sync_game_bans",
                f"game bans sync for '{summary.game_id}'",
                {
                    "p_game_id": game_db_id,
                    "p_bans": bans_payload,
                },
            )
        )
    return calls


def _scrub_state_dict(data: dict[str, Any]) -> dict[str, Any]:
    admin_log = data.get("admin_log")
    if isinstance(admin_log, list):
        for entry in admin_log:
            if not isinstance(entry, dict):
                continue
            actor_str = str(entry.get("actor") or "")
            if is_valid_uuid(entry.get("actor_id")) or is_valid_uuid(actor_str) or "@" in actor_str:
                entry.pop("actor", None)
            acked = entry.get("acknowledged_by")
            if isinstance(acked, list):
                entry["acknowledged_by"] = [t for t in acked if isinstance(t, str) and "@" not in t]
    turn_history = data.get("turn_history")
    if isinstance(turn_history, list):
        data["turn_history"] = [
            _EMAIL_TOKEN_RE.sub("Envoy", line) if isinstance(line, str) and "@" in line else line
            for line in turn_history
        ]
    return data


def _serialize_state_for_db(state: GameState) -> dict[str, Any]:
    """Serialize live GameState while stripping derived fields, UUID actors, and email tokens."""
    data = state.model_dump(mode="json", exclude=DERIVED_STATE_FIELDS)
    return _scrub_state_dict(data)


def serialize_phase_snapshot(snapshot: GameState) -> dict[str, Any]:
    """Serialize a lean per-phase snapshot for `public.game_phases.snapshot`."""
    data = snapshot.model_dump(mode="json", exclude=PHASE_EXCLUDED_FIELDS)
    return _scrub_state_dict(data)


def deserialize_phase_row(row: dict[str, Any], room_code: str) -> GameState:
    """Reconstruct a historical GameState snapshot from a `public.game_phases` row."""
    snapshot = row.get("snapshot")
    if not isinstance(snapshot, dict):
        raise ValueError("game_phases.snapshot must be a JSON object")
    merged = {
        **snapshot,
        "game_id": room_code,
        "year": int(row["year"]),
        "season": str(row["season"]),
        "phase": str(row["phase"]),
        "state_revision": int(row.get("state_revision", snapshot.get("state_revision", 1))),
    }
    return GameState.model_validate(merged)
