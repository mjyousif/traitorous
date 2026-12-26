"""Turn-email settings and the one-click unsubscribe link (#494).

The settings routes need a signed-in account; who is changed comes only from the token. The
unsubscribe routes need no sign-in: the link's token (a random uuid held in
`notification_settings`) is the only key, and all it can do is turn turn emails off. Opening the
link shows a confirm button rather than unsubscribing at once, because mail scanners open links
on their own; mail clients that offer one-click unsubscribe POST to it (RFC 8058).
"""

import html

from domain.requests import NotificationSettingsResponse, UpdateNotificationSettingsRequest
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import HTMLResponse
from security.auth import AuthUser
from security.deps import require_account_user
from services.notifications.resend import email_config
from storage.notifications import (
    UNSET,
    load_email_settings,
    save_notification_settings,
    unsubscribe_by_token,
)
from storage.supabase_codec import is_valid_uuid

router = APIRouter(tags=["Notifications"])


@router.get(
    "/api/notifications/settings",
    response_model=NotificationSettingsResponse,
    summary="The caller's notification channel settings",
)
async def get_notification_settings(current_user: AuthUser = Depends(require_account_user)):
    user_id = current_user.user_id
    settings = await load_email_settings([user_id])
    if settings is None:
        raise HTTPException(
            status_code=503, detail="Notification settings are unavailable right now."
        )
    setting = settings.get(user_id)
    return NotificationSettingsResponse(
        email_on_adjudication=setting.enabled if setting else True,
        push_on_adjudication=setting.push_enabled if setting else False,
        timezone=setting.timezone if setting else None,
        delivery_enabled=email_config() is not None,
    )


@router.put(
    "/api/notifications/settings",
    response_model=NotificationSettingsResponse,
    summary="Update the caller's notification channel settings",
)
async def update_notification_settings(
    req: UpdateNotificationSettingsRequest,
    current_user: AuthUser = Depends(require_account_user),
):
    user_id = current_user.user_id
    tz_update = req.timezone if "timezone" in req.model_fields_set else UNSET
    saved = await save_notification_settings(
        user_id,
        email_on_adjudication=req.email_on_adjudication,
        push_on_adjudication=req.push_on_adjudication,
        timezone=tz_update,
    )
    if saved is None:
        raise HTTPException(status_code=503, detail="Could not save your notification settings.")
    return NotificationSettingsResponse(
        email_on_adjudication=saved.enabled,
        push_on_adjudication=saved.push_enabled,
        timezone=saved.timezone,
        delivery_enabled=email_config() is not None,
    )


def _page(title: str, body: str, status_code: int = 200) -> HTMLResponse:
    doc = (
        '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width, initial-scale=1">'
        '<meta name="robots" content="noindex">'
        f"<title>{html.escape(title)} · Traitorous</title></head>"
        '<body style="font-family:Georgia,serif;max-width:32rem;margin:4rem auto;padding:0 1rem;'
        'line-height:1.5">'
        f"<h1>{html.escape(title)}</h1>{body}"
        '<p><a href="/settings">Account settings</a></p></body></html>'
    )
    return HTMLResponse(doc, status_code=status_code, headers={"Cache-Control": "no-store"})


def _not_found() -> HTMLResponse:
    return _page("Link not recognised", "<p>This unsubscribe link is not valid.</p>", 404)


@router.get(
    "/api/notifications/unsubscribe/{token}",
    response_class=HTMLResponse,
    summary="Confirm stopping turn emails (no sign-in)",
)
async def confirm_unsubscribe(token: str):
    if not is_valid_uuid(token):
        return _not_found()
    action = f"/api/notifications/unsubscribe/{html.escape(token)}"
    return _page(
        "Stop turn emails?",
        "<p>You will no longer get an email when a turn resolves in your matches.</p>"
        f'<form method="post" action="{action}"><button type="submit">Stop turn emails'
        "</button></form>",
    )


@router.post(
    "/api/notifications/unsubscribe/{token}",
    response_class=HTMLResponse,
    summary="Stop turn emails (no sign-in; RFC 8058 one-click)",
)
async def unsubscribe(token: str):
    result = await unsubscribe_by_token(token)
    if result is None:
        return _page(
            "Please try again",
            "<p>We could not update your setting just now. Try again in a minute.</p>",
            503,
        )
    if not result:
        return _not_found()
    return _page(
        "Turn emails stopped",
        "<p>You will no longer get turn emails. You can turn them back on in Account settings.</p>",
    )
