"""The in-app notification bell's feed (#683): list, count and mark read.

Every route needs a signed-in account and acts only on the caller's own notices: who they are
comes only from the token, never from a parameter. A guest has none (401). Notices are written by
`services.notifications.feed` when a turn resolves.
"""

import asyncio
from typing import Any

from domain.notifications import (
    NOTIFICATION_PAGE_SIZE,
    MarkNotificationsReadRequest,
    Notification,
    NotificationCountResponse,
    NotificationFeedResponse,
    NotificationKind,
)
from fastapi import APIRouter, Depends, HTTPException, Query
from security.auth import AuthUser, get_current_user
from storage.notification_feed import holds_notices, list_notices, mark_read, unread_summary

router = APIRouter(tags=["Notifications"])


def _account_id(current_user: AuthUser | None) -> str:
    if (
        not current_user
        or not current_user.is_authenticated
        or not current_user.user_id
        or not holds_notices(current_user.user_id)
    ):
        raise HTTPException(status_code=401, detail="Sign in to see your notifications.")
    return current_user.user_id


def _to_notice(row: dict[str, Any]) -> Notification | None:
    try:
        payload = row.get("payload") if isinstance(row.get("payload"), dict) else {}
        deadline = payload.get("deadline")
        winner = payload.get("winner_name")
        raw_draw = payload.get("draw_powers")
        draw_powers = (
            [p for p in raw_draw if isinstance(p, str)] if isinstance(raw_draw, list) else None
        ) or None
        return Notification(
            id=str(row["id"]),
            game_id=str(row["game_code"]),
            kind=NotificationKind(row["kind"]),
            turn=str(row["turn_label"]),
            game_name=str(payload.get("game_name") or ""),
            power_name=str(payload.get("power_name") or ""),
            deadline=float(deadline) if isinstance(deadline, int | float) else None,
            winner_name=str(winner) if isinstance(winner, str) else None,
            draw_powers=draw_powers,
            created_at=str(row["created_at"]),
            read=row.get("read_at") is not None,
        )
    except (KeyError, TypeError, ValueError):
        return None  # A row this server cannot read is left out, not an error for the feed


async def _count(user_id: str) -> NotificationCountResponse:
    summary = await unread_summary(user_id)
    if summary is None:
        raise HTTPException(status_code=503, detail="Notifications are unavailable right now.")
    count, game_ids = summary
    return NotificationCountResponse(unread_count=count, unread_game_ids=game_ids)


@router.get(
    "/api/notifications",
    response_model=NotificationFeedResponse,
    summary="The caller's notifications, newest first",
)
async def get_notifications(
    offset: int = Query(default=0, ge=0, le=10_000),
    current_user: AuthUser | None = Depends(get_current_user),
):
    user_id = _account_id(current_user)
    rows, summary = await asyncio.gather(
        list_notices(user_id, NOTIFICATION_PAGE_SIZE + 1, offset),
        unread_summary(user_id),
    )
    if rows is None or summary is None:
        raise HTTPException(status_code=503, detail="Notifications are unavailable right now.")
    notices = [n for n in (_to_notice(r) for r in rows[:NOTIFICATION_PAGE_SIZE]) if n]
    count, game_ids = summary
    return NotificationFeedResponse(
        unread_count=count,
        unread_game_ids=game_ids,
        notifications=notices,
        has_more=len(rows) > NOTIFICATION_PAGE_SIZE,
    )


@router.get(
    "/api/notifications/unread",
    response_model=NotificationCountResponse,
    summary="How many of the caller's notifications are unread",
)
async def get_unread_notifications(current_user: AuthUser | None = Depends(get_current_user)):
    return await _count(_account_id(current_user))


@router.post(
    "/api/notifications/read",
    response_model=NotificationCountResponse,
    summary="Mark the caller's notifications read: by id, one match's, or all",
)
async def mark_notifications_read(
    req: MarkNotificationsReadRequest,
    current_user: AuthUser | None = Depends(get_current_user),
):
    user_id = _account_id(current_user)
    ok = await mark_read(
        user_id,
        ids=req.ids or None,
        game_code=req.game_id,
    )
    if not ok:
        raise HTTPException(status_code=503, detail="Could not update your notifications.")
    return await _count(user_id)
