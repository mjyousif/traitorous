"""Account management: the public username, the portrait, and deleting the account."""

import re

from domain.ids import DEFAULT_DISPLAY_NAME
from domain.requests import (
    DeleteAccountResponse,
    LoginRequest,
    LoginResponse,
    MagicLinkRequest,
    MagicLinkResponse,
    PasswordResetRequest,
    PasswordResetResponse,
    UpdateFullNameRequest,
    UpdateFullNameResponse,
    UpdatePortraitRequest,
    UpdatePortraitResponse,
    UpdateProfileRequest,
    UpdateProfileResponse,
)
from fastapi import APIRouter, Depends, HTTPException, Request
from security.auth import AuthUser
from security.auth_rate_limit import (
    LOGIN_IP_LIMITER,
    LOGIN_LIMITER,
    MAGIC_LINK_LIMITER,
    PASSWORD_RESET_LIMITER,
    AuthRateLimited,
)
from security.creator import is_creator
from security.deps import require_authenticated_user
from security.passcode import client_address
from security.redirect import bind_request_redirect_origin, validate_redirect_to
from services.account_deletion import delete_account
from storage import supabase
from storage.lobby import is_public_listing
from storage.profiles import PROFILE_META, PROFILE_NAMES, mark_profile_fresh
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

USERNAME_TAKEN_DETAIL = "That username is already taken. Please choose another."

MIN_USERNAME_LEN = 2
MAX_USERNAME_LEN = 24
MAX_FULL_NAME_LEN = 80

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


def normalize_full_name(raw: str | None) -> str | None:
    """Trim and collapse whitespace; return None when empty and reject > 80 characters."""
    clean = " ".join((raw or "").split())
    if not clean:
        return None
    if len(clean) > MAX_FULL_NAME_LEN:
        raise HTTPException(
            status_code=422,
            detail=f"Name must be at most {MAX_FULL_NAME_LEN} characters.",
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
    with bind_request_redirect_origin(request):
        safe_redirect = validate_redirect_to(req.redirect_to, request=request)
        MAGIC_LINK_LIMITER.record(client_ip)
        try:
            await supabase.send_magic_link_for_identifier(clean_identifier, safe_redirect)
        except supabase.SupabaseRateLimited as ex:
            raise HTTPException(status_code=429, detail=EMAIL_COOLDOWN_DETAIL) from ex
        except supabase.SupabaseUnavailable as ex:
            raise HTTPException(
                status_code=503, detail="Authentication service unavailable."
            ) from ex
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
    with bind_request_redirect_origin(request):
        safe_redirect = validate_redirect_to(req.redirect_to, request=request)
        PASSWORD_RESET_LIMITER.record(client_ip)
        try:
            await supabase.send_password_reset_for_identifier(clean_identifier, safe_redirect)
        except supabase.SupabaseRateLimited as ex:
            raise HTTPException(status_code=429, detail=EMAIL_COOLDOWN_DETAIL) from ex
        except supabase.SupabaseUnavailable as ex:
            raise HTTPException(
                status_code=503, detail="Authentication service unavailable."
            ) from ex
    return PasswordResetResponse(sent=True)


@router.post(
    "/api/account/login",
    response_model=LoginResponse,
    summary="Sign in with email or username and password",
)
async def login_with_identifier(req: LoginRequest, request: Request):
    client_ip = client_address(request)
    try:
        LOGIN_IP_LIMITER.check(client_ip)
    except AuthRateLimited as ex:
        raise HTTPException(
            status_code=429,
            detail="Too many failed login attempts. Please wait a few minutes and try again.",
        ) from ex

    clean_identifier = " ".join((req.identifier or "").split())
    if not clean_identifier or not req.password:
        raise HTTPException(status_code=422, detail="Identifier and password are required.")

    pair_key = f"{client_ip}\0{clean_identifier.lower()}"
    try:
        LOGIN_LIMITER.check(pair_key)
    except AuthRateLimited as ex:
        raise HTTPException(
            status_code=429,
            detail="Too many failed login attempts. Please wait a few minutes and try again.",
        ) from ex

    # Counted before the await: attempts sent at once must not all pass `check` first.
    ip_token = LOGIN_IP_LIMITER.record(client_ip)
    pair_token = LOGIN_LIMITER.record(pair_key)
    try:
        tokens = await supabase.sign_in_with_identifier(clean_identifier, req.password)
    except supabase.SupabaseUnavailable as ex:
        LOGIN_IP_LIMITER.release(client_ip, ip_token)
        LOGIN_LIMITER.release(pair_key, pair_token)
        raise HTTPException(status_code=503, detail="Authentication service unavailable.") from ex

    if not tokens:
        raise HTTPException(status_code=401, detail="Invalid credentials.")

    # Release only this exact valid attempt from the IP bucket; clear the (IP, identifier) pair.
    LOGIN_IP_LIMITER.release(client_ip, ip_token)
    LOGIN_LIMITER.clear(pair_key)
    return LoginResponse(access_token=tokens[0], refresh_token=tokens[1])


@router.patch(
    "/api/account/profile",
    response_model=UpdateProfileResponse,
    summary="Update Account Display Name",
)
async def update_account_profile(
    req: UpdateProfileRequest,
    current_user: AuthUser = Depends(require_authenticated_user),
):
    clean_name = normalize_display_name(req.display_name)
    if clean_name.lower() == DEFAULT_DISPLAY_NAME.lower():
        raise HTTPException(status_code=409, detail=USERNAME_TAKEN_DETAIL)
    try:
        saved = await supabase.upsert_profile_display_name(current_user.user_id, clean_name)
    except supabase.DisplayNameTaken as ex:
        raise HTTPException(status_code=409, detail=USERNAME_TAKEN_DETAIL) from ex
    if not saved and supabase.is_persistence_enabled() and is_valid_uuid(current_user.user_id):
        raise HTTPException(
            status_code=503,
            detail="Could not save profile changes. Please try again.",
        )
    PROFILE_NAMES[current_user.user_id] = clean_name
    mark_profile_fresh(current_user.user_id)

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


@router.get(
    "/api/account/name",
    response_model=UpdateFullNameResponse,
    summary="Get the caller's private full name",
)
async def get_account_full_name(current_user: AuthUser = Depends(require_authenticated_user)):
    full_name: str | None = PROFILE_META.get(current_user.user_id, {}).get("full_name")
    if (
        full_name is None
        and supabase.is_persistence_enabled()
        and is_valid_uuid(current_user.user_id)
    ):
        row = await supabase.load_profile_row_from_db(current_user.user_id)
        if row:
            full_name = row.get("full_name")
            meta = PROFILE_META.setdefault(current_user.user_id, {})
            meta["full_name"] = full_name
            meta.setdefault("avatar_url", row.get("avatar_url"))
            meta.setdefault("created_at", row.get("created_at"))
    return UpdateFullNameResponse(status="ok", full_name=full_name)


@router.put(
    "/api/account/name",
    response_model=UpdateFullNameResponse,
    summary="Update (or clear) the caller's private full name",
)
async def update_account_full_name(
    req: UpdateFullNameRequest,
    current_user: AuthUser = Depends(require_authenticated_user),
):
    clean_name = normalize_full_name(req.full_name)
    saved = await supabase.update_profile_full_name(current_user.user_id, clean_name)
    if not saved and supabase.is_persistence_enabled() and is_valid_uuid(current_user.user_id):
        raise HTTPException(
            status_code=503,
            detail="Could not save name changes. Please try again.",
        )
    meta = PROFILE_META.setdefault(current_user.user_id, {})
    meta["full_name"] = clean_name
    return UpdateFullNameResponse(status="ok", full_name=clean_name)


@router.put(
    "/api/account/portrait",
    response_model=UpdatePortraitResponse,
    summary="Choose (or clear) a WWI leader profile portrait",
)
async def update_account_portrait(
    req: UpdatePortraitRequest,
    current_user: AuthUser = Depends(require_authenticated_user),
):
    avatar_url: str | None = None
    if req.portrait_id is not None:
        if not PORTRAIT_ID_RE.match(req.portrait_id):
            raise HTTPException(status_code=422, detail="Unknown portrait.")
        avatar_url = f"{PORTRAIT_URL_PREFIX}{req.portrait_id}.jpg"

    saved = await supabase.update_profile_avatar(current_user.user_id, avatar_url)
    if not saved and supabase.is_persistence_enabled() and is_valid_uuid(current_user.user_id):
        raise HTTPException(
            status_code=503,
            detail="Could not save portrait changes. Please try again.",
        )
    meta = PROFILE_META.setdefault(current_user.user_id, {})
    meta["avatar_url"] = avatar_url
    return UpdatePortraitResponse(status="ok", avatar_url=avatar_url)


@router.delete(
    "/api/account",
    response_model=DeleteAccountResponse,
    summary="Delete the caller's account",
)
async def delete_own_account(current_user: AuthUser = Depends(require_authenticated_user)):
    """Delete the signed-in caller's account. Who is deleted comes only from the token.

    Live matches carry on with the caller's powers in civil disorder, finished games keep the seat
    under a name that points at no account, and sandboxes the caller owns are deleted.
    """
    tally = await delete_account(current_user.user_id)
    return DeleteAccountResponse(
        status="deleted",
        vacated_games=tally.vacated_games,
        detached_games=tally.detached_games,
        deleted_games=tally.deleted_games,
    )
