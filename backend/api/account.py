"""Account management: the public username, the portrait, exporting the account's data, and
deleting the account."""

import re

from domain.account_export import AccountExport
from domain.requests import (
    DeleteAccountResponse,
    LoginRequest,
    LoginResponse,
    MagicLinkRequest,
    MagicLinkResponse,
    PasswordResetRequest,
    PasswordResetResponse,
    UpdatePortraitRequest,
    UpdatePortraitResponse,
    UpdateProfileRequest,
    UpdateProfileResponse,
)
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse
from security.auth import AuthUser, get_current_user
from security.auth_rate_limit import (
    ACCOUNT_EXPORT_LIMITER,
    LOGIN_LIMITER,
    MAGIC_LINK_LIMITER,
    PASSWORD_RESET_LIMITER,
    AuthRateLimited,
)
from security.creator import is_creator
from security.passcode import client_address
from services.account_deletion import delete_account
from services.account_export import build_account_export
from storage import supabase
from storage.lobby import is_public_listing
from storage.profiles import PROFILE_META, PROFILE_NAMES
from storage.store import (
    GAME_SUMMARIES,
    GAMES,
    PRIVATE_SANDBOXES,
    persist_game,
)
from storage.supabase_codec import is_valid_uuid
from ws.connection_manager import broadcast_game_update, broadcast_lobby_update

router = APIRouter(tags=["Account"])

# Supabase allows one auth email per address about once a minute; asking sooner is a 429, not an outage.
EMAIL_COOLDOWN_DETAIL = (
    "A sign-in email was sent to this account moments ago. "
    "Check your inbox (and spam), or wait a minute before asking for another."
)

MIN_USERNAME_LEN = 2
MAX_USERNAME_LEN = 24

# Leader portraits are bundled static files in frontend/public/portraits/<id>.jpg.
PORTRAIT_ID_RE = re.compile(r"^[a-z0-9_]{1,40}$")
PORTRAIT_URL_PREFIX = "/portraits/"


def normalize_display_name(raw: str) -> str:
    """Trim and collapse whitespace; enforce 2..24 character bounds and disallow '@'."""
    clean = " ".join((raw or "").split())
    if "@" in clean:
        raise HTTPException(
            status_code=422,
            detail="Username cannot contain '@'.",
        )
    if len(clean) < MIN_USERNAME_LEN or len(clean) > MAX_USERNAME_LEN:
        raise HTTPException(
            status_code=422,
            detail=f"Username must be between {MIN_USERNAME_LEN} and {MAX_USERNAME_LEN} characters.",
        )
    return clean


def _normalize_email_or_username(raw: str) -> str:
    clean = " ".join((raw or "").split())
    if not clean or ("@" in clean and len(clean) < 3):
        raise HTTPException(
            status_code=422, detail="Please enter a valid email address or username."
        )
    return clean


@router.post(
    "/api/account/magic-link",
    response_model=MagicLinkResponse,
    summary="Send a magic sign-in link by email or username without revealing the email",
)
async def send_account_magic_link(req: MagicLinkRequest, request: Request):
    client_ip = client_address(request)
    try:
        MAGIC_LINK_LIMITER.check(client_ip)
    except AuthRateLimited as ex:
        raise HTTPException(
            status_code=429,
            detail="Too many sign-in link requests. Please wait a few minutes and try again.",
        ) from ex

    clean_identifier = _normalize_email_or_username(req.identifier)
    MAGIC_LINK_LIMITER.record(client_ip)
    try:
        await supabase.send_magic_link_for_identifier(clean_identifier, req.redirect_to)
    except supabase.SupabaseRateLimited as ex:
        raise HTTPException(status_code=429, detail=EMAIL_COOLDOWN_DETAIL) from ex
    except supabase.SupabaseUnavailable as ex:
        raise HTTPException(status_code=503, detail="Authentication service unavailable.") from ex
    return MagicLinkResponse(sent=True)


@router.post(
    "/api/account/password-reset",
    response_model=PasswordResetResponse,
    summary="Send a password recovery link by email or username without revealing the email",
)
async def send_account_password_reset(req: PasswordResetRequest, request: Request):
    client_ip = client_address(request)
    try:
        PASSWORD_RESET_LIMITER.check(client_ip)
    except AuthRateLimited as ex:
        raise HTTPException(
            status_code=429,
            detail="Too many password reset requests. Please wait a few minutes and try again.",
        ) from ex

    clean_identifier = _normalize_email_or_username(req.identifier)
    PASSWORD_RESET_LIMITER.record(client_ip)
    try:
        await supabase.send_password_reset_for_identifier(clean_identifier, req.redirect_to)
    except supabase.SupabaseRateLimited as ex:
        raise HTTPException(status_code=429, detail=EMAIL_COOLDOWN_DETAIL) from ex
    except supabase.SupabaseUnavailable as ex:
        raise HTTPException(status_code=503, detail="Authentication service unavailable.") from ex
    return PasswordResetResponse(sent=True)


@router.post(
    "/api/account/login",
    response_model=LoginResponse,
    summary="Sign in with email or username and password",
)
async def login_with_identifier(req: LoginRequest, request: Request):
    client_ip = client_address(request)
    try:
        LOGIN_LIMITER.check(client_ip)
    except AuthRateLimited as ex:
        raise HTTPException(
            status_code=429,
            detail="Too many failed login attempts. Please wait a few minutes and try again.",
        ) from ex

    clean_identifier = " ".join((req.identifier or "").split())
    if not clean_identifier or not req.password:
        raise HTTPException(status_code=422, detail="Identifier and password are required.")

    try:
        tokens = await supabase.sign_in_with_identifier(clean_identifier, req.password)
    except supabase.SupabaseUnavailable as ex:
        raise HTTPException(status_code=503, detail="Authentication service unavailable.") from ex

    if not tokens:
        LOGIN_LIMITER.record(client_ip)
        raise HTTPException(status_code=401, detail="Invalid credentials.")

    LOGIN_LIMITER.clear(client_ip)
    return LoginResponse(access_token=tokens[0], refresh_token=tokens[1])


@router.patch(
    "/api/account/profile",
    response_model=UpdateProfileResponse,
    summary="Update Account Display Name",
)
async def update_account_profile(
    req: UpdateProfileRequest,
    current_user: AuthUser | None = Depends(get_current_user),
):
    if not current_user or not current_user.is_authenticated:
        raise HTTPException(status_code=401, detail="Authentication required.")

    clean_name = normalize_display_name(req.display_name)
    PROFILE_NAMES[current_user.user_id] = clean_name
    await supabase.upsert_profile_display_name(current_user.user_id, clean_name)

    updated_games = 0
    public_lobby_touched = False

    for gid, summary in list(GAME_SUMMARIES.items()):
        participant_changed = False
        for part in summary.participants.values():
            if part.user_id == current_user.user_id and part.display_name != clean_name:
                part.display_name = clean_name
                participant_changed = True
        creator_match = is_creator(summary, current_user.user_id)
        game = GAMES.get(gid)
        admin_actor_match = bool(
            game and any(e.actor_id == current_user.user_id for e in game.admin_log)
        )
        if not (participant_changed or creator_match or admin_actor_match):
            continue

        if participant_changed or creator_match:
            updated_games += 1
        if is_public_listing(summary):
            public_lobby_touched = True

        if game is not None:
            if participant_changed and not is_valid_uuid(current_user.user_id):
                await persist_game(gid)
            if gid not in PRIVATE_SANDBOXES and not summary.is_draft:
                await broadcast_game_update(gid, game, summary)

    if public_lobby_touched:
        await broadcast_lobby_update()

    return UpdateProfileResponse(
        status="ok",
        display_name=clean_name,
        updated_games=updated_games,
    )


@router.put(
    "/api/account/portrait",
    response_model=UpdatePortraitResponse,
    summary="Choose (or clear) a WWI leader profile portrait",
)
async def update_account_portrait(
    req: UpdatePortraitRequest,
    current_user: AuthUser | None = Depends(get_current_user),
):
    if not current_user or not current_user.is_authenticated:
        raise HTTPException(status_code=401, detail="Authentication required.")

    avatar_url: str | None = None
    if req.portrait_id is not None:
        if not PORTRAIT_ID_RE.match(req.portrait_id):
            raise HTTPException(status_code=422, detail="Unknown portrait.")
        avatar_url = f"{PORTRAIT_URL_PREFIX}{req.portrait_id}.jpg"

    meta = PROFILE_META.setdefault(current_user.user_id, {})
    meta["avatar_url"] = avatar_url
    await supabase.update_profile_avatar(current_user.user_id, avatar_url)
    return UpdatePortraitResponse(status="ok", avatar_url=avatar_url)


@router.get(
    "/api/account/export",
    response_model=AccountExport,
    summary="Download the caller's own data as JSON",
)
async def export_own_account(current_user: AuthUser | None = Depends(get_current_user)):
    """Everything of the signed-in caller's account they could already see in the app (#693).

    Whose data comes only from the token. One export per account every few minutes; a failed read
    answers 503 rather than a partial file.
    """
    if not current_user or not current_user.is_authenticated:
        raise HTTPException(status_code=401, detail="Authentication required.")
    user_id = current_user.user_id
    try:
        ACCOUNT_EXPORT_LIMITER.check(user_id)
    except AuthRateLimited as ex:
        raise HTTPException(
            status_code=429,
            detail="Your data was exported moments ago. Wait a few minutes before asking again.",
        ) from ex
    ACCOUNT_EXPORT_LIMITER.record(user_id)
    try:
        export = await build_account_export(user_id)
    except Exception:
        # A failed export does not use up the player's turn.
        ACCOUNT_EXPORT_LIMITER.clear(user_id)
        raise
    return JSONResponse(
        content=export.model_dump(mode="json"),
        headers={
            "Content-Disposition": 'attachment; filename="traitorous-my-data.json"',
            "Cache-Control": "no-store",
        },
    )


@router.delete(
    "/api/account",
    response_model=DeleteAccountResponse,
    summary="Delete the caller's account",
)
async def delete_own_account(current_user: AuthUser | None = Depends(get_current_user)):
    """Delete the signed-in caller's account. Who is deleted comes only from the token.

    Live matches carry on with the caller's powers in civil disorder, finished games keep the seat
    under a name that points at no account, and sandboxes the caller owns are deleted.
    """
    if not current_user or not current_user.is_authenticated:
        raise HTTPException(status_code=401, detail="Authentication required.")
    tally = await delete_account(current_user.user_id)
    return DeleteAccountResponse(
        status="deleted",
        vacated_games=tally.vacated_games,
        detached_games=tally.detached_games,
        deleted_games=tally.deleted_games,
    )
