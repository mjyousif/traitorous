"""Supabase calls for the in-app notification bell (#683): `public.notifications`.

Each row is one notice for one account about one match (see the migration's header). The backend
writes them when a turn resolves and players read and mark their own through `/api/notifications`.
A match keeps at most one `orders_due` notice per account: writing a newer turn's deletes the
match's older ones, so a fast match never fills the feed.

Every call answers None (or False) when Supabase did not take it, and is logged by status code
only; a notice that cannot be written never stops a turn.

Without Supabase (local development) notices live in this process's memory, for any signed-in id
(demo sign-ins included), so the bell can be tried out.
"""

import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any
from urllib.parse import quote

import httpx
from domain.notifications import MAX_UNREAD_COUNT, NotificationKind
from storage.notifications import postgrest_request
from storage.supabase_codec import is_valid_uuid
from storage.supabase_http import get_supabase_url, is_persistence_enabled

RETENTION_DAYS = 30
_COLUMNS = "id,user_id,game_code,kind,turn_label,payload,created_at,read_at"

# Rows as PostgREST would return them, used only without Supabase.
_LOCAL_ROWS: list[dict[str, Any]] = []


@dataclass(frozen=True)
class NoticeDraft:
    """A notice about to be written for one account."""

    user_id: str
    payload: dict[str, Any] = field(default_factory=dict)


def _now() -> datetime:
    return datetime.now(UTC)


def _account_ids(user_ids: list[str]) -> list[str]:
    """The ids that can hold notices: accounts (uuids) with Supabase, any signed-in id without."""
    if is_persistence_enabled():
        return sorted({u for u in user_ids if is_valid_uuid(u)})
    return sorted({u for u in user_ids if u and not u.startswith("guest_")})


def holds_notices(user_id: str) -> bool:
    """Whether this id can be sent notices (an account, not a guest)."""
    return bool(_account_ids([user_id]))


def _q(value: str) -> str:
    return quote(value, safe="")


def _base() -> str:
    return f"{get_supabase_url()}/rest/v1/notifications"


# --- Writing ---------------------------------------------------------------------------------


async def record_notices(
    game_code: str,
    kind: NotificationKind,
    turn: str,
    drafts: list[NoticeDraft],
    client: httpx.AsyncClient | None = None,
) -> set[str] | None:
    """Write one notice per draft and retire the match's stale `orders_due` notices.

    Stale means: for `orders_due`, any of the match's `orders_due` notices about another turn
    (every account's: the turn has passed for all of them); for `game_over`, all of them. Writing
    the same turn again (a retried resolution) keeps the existing row and its read state.

    Returns the accounts whose notice was written, or None when Supabase did not take it.
    """
    allowed = set(_account_ids([d.user_id for d in drafts]))
    wanted = {d.user_id: d for d in drafts if d.user_id in allowed}
    if not is_persistence_enabled():
        _retire_local(game_code, kind, turn)
        written = set()
        held = {(r["user_id"], r["game_code"], r["kind"], r["turn_label"]) for r in _LOCAL_ROWS}
        for uid, draft in wanted.items():
            if (uid, game_code, kind.value, turn) in held:
                continue
            _LOCAL_ROWS.append(
                {
                    "id": str(uuid.uuid4()),
                    "user_id": uid,
                    "game_code": game_code,
                    "kind": kind.value,
                    "turn_label": turn,
                    "payload": dict(draft.payload),
                    "created_at": _now().isoformat(),
                    "read_at": None,
                }
            )
            written.add(uid)
        return written

    stale = f"{_base()}?game_code=eq.{_q(game_code)}&kind=eq.orders_due"
    if kind == NotificationKind.ORDERS_DUE:
        stale += f"&turn_label=neq.{_q(turn)}"
    if (
        await postgrest_request("notifications_retire", "delete", stale, (200, 204), client=client)
        is None
    ):
        return None
    if not wanted:
        return set()
    rows = await postgrest_request(
        "notifications_insert",
        "post",
        f"{_base()}?on_conflict=user_id,game_code,kind,turn_label&select=user_id",
        (200, 201),
        prefer="resolution=ignore-duplicates,return=representation",
        json_payload=[
            {
                "user_id": uid,
                "game_code": game_code,
                "kind": kind.value,
                "turn_label": turn,
                "payload": draft.payload,
            }
            for uid, draft in sorted(wanted.items())
        ],
        client=client,
    )
    if not isinstance(rows, list):
        return None
    return {str(r["user_id"]) for r in rows if isinstance(r, dict) and r.get("user_id")}


def _retire_local(game_code: str, kind: NotificationKind, turn: str) -> None:
    _LOCAL_ROWS[:] = [
        r
        for r in _LOCAL_ROWS
        if not (
            r["game_code"] == game_code
            and r["kind"] == NotificationKind.ORDERS_DUE.value
            and (kind == NotificationKind.GAME_OVER or r["turn_label"] != turn)
        )
    ]


async def mark_read(
    user_id: str,
    *,
    ids: list[str] | None = None,
    game_code: str | None = None,
    kind: NotificationKind | None = None,
    client: httpx.AsyncClient | None = None,
) -> bool:
    """Mark the account's own unread notices read: those in `ids`, those of `game_code` (only
    of `kind` if given), or, with neither, all of them. False when Supabase did not take it."""
    if not _account_ids([user_id]):
        return False
    if ids is not None:
        ids = [i for i in ids if is_valid_uuid(i)]
        if not ids:
            return True
    if not is_persistence_enabled():
        stamp = _now().isoformat()
        for r in _LOCAL_ROWS:
            if r["user_id"] != user_id or r["read_at"] is not None:
                continue
            if ids is not None and r["id"] not in ids:
                continue
            if game_code is not None and r["game_code"] != game_code:
                continue
            if kind is not None and r["kind"] != kind.value:
                continue
            r["read_at"] = stamp
        return True
    url = f"{_base()}?user_id=eq.{_q(user_id)}&read_at=is.null"
    if ids is not None:
        url += f"&id=in.({','.join(_q(i) for i in ids)})"
    if game_code is not None:
        url += f"&game_code=eq.{_q(game_code)}"
    if kind is not None:
        url += f"&kind=eq.{kind.value}"
    result = await postgrest_request(
        "notifications_mark_read",
        "patch",
        url,
        (200, 204),
        prefer="return=minimal",
        json_payload={"read_at": _now().isoformat()},
        client=client,
    )
    return result is not None


# --- Reading ---------------------------------------------------------------------------------


def _fresh_local(user_id: str) -> list[dict[str, Any]]:
    cutoff = (_now() - timedelta(days=RETENTION_DAYS)).isoformat()
    _LOCAL_ROWS[:] = [r for r in _LOCAL_ROWS if r["created_at"] >= cutoff]
    rows = [r for r in _LOCAL_ROWS if r["user_id"] == user_id]
    return sorted(rows, key=lambda r: r["created_at"], reverse=True)


async def list_notices(
    user_id: str, limit: int, offset: int = 0, client: httpx.AsyncClient | None = None
) -> list[dict[str, Any]] | None:
    """The account's notices, newest first, as stored rows. None when Supabase did not answer."""
    if not _account_ids([user_id]):
        return []
    if not is_persistence_enabled():
        return [dict(r) for r in _fresh_local(user_id)[offset : offset + limit]]
    cutoff = (_now() - timedelta(days=RETENTION_DAYS)).isoformat()
    rows = await postgrest_request(
        "notifications_list",
        "get",
        f"{_base()}?user_id=eq.{_q(user_id)}&created_at=gte.{_q(cutoff)}"
        f"&select={_COLUMNS}&order=created_at.desc,id.desc&limit={limit}&offset={offset}",
        (200,),
        client=client,
    )
    return rows if isinstance(rows, list) else None


async def unread_summary(
    user_id: str, client: httpx.AsyncClient | None = None
) -> tuple[int, list[str]] | None:
    """How many of the account's notices are unread (at most `MAX_UNREAD_COUNT`), and the
    matches they are about. None when Supabase did not answer."""
    if not _account_ids([user_id]):
        return 0, []
    if not is_persistence_enabled():
        rows: Any = [r for r in _fresh_local(user_id) if r["read_at"] is None]
    else:
        cutoff = (_now() - timedelta(days=RETENTION_DAYS)).isoformat()
        rows = await postgrest_request(
            "notifications_unread",
            "get",
            f"{_base()}?user_id=eq.{_q(user_id)}&read_at=is.null&created_at=gte.{_q(cutoff)}"
            f"&select=game_code&order=created_at.desc&limit={MAX_UNREAD_COUNT}",
            (200,),
            client=client,
        )
        if not isinstance(rows, list):
            return None
    rows = rows[:MAX_UNREAD_COUNT]
    games = list(dict.fromkeys(str(r["game_code"]) for r in rows if isinstance(r, dict)))
    return len(rows), games


def forget_local_notices() -> None:
    """Drop every in-memory notice (tests)."""
    _LOCAL_ROWS.clear()
