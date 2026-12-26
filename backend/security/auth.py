# backend/auth.py
"""
Cryptographic Supabase JWT Authorization & Identity Extraction
Validates tokens signed by Supabase Auth (both ES256 asymmetric and HS256 symmetric)
for multiplayer admin operations and player action authentication.
"""

import logging
import os
import time

import jwt
from domain.ids import DELETED_ACCOUNT_ID
from domain.requests import AuthUser
from fastapi import Depends, HTTPException, status
from fastapi.concurrency import run_in_threadpool
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from runtime_mode import hosted_reason
from storage import supabase
from storage.supabase import SupabaseUnavailable, get_supabase_url
from storage.supabase_codec import is_valid_uuid

logger = logging.getLogger("diplomacy.auth")

security = HTTPBearer(auto_error=False)

JWT_SECRET = os.getenv("SUPABASE_JWT_SECRET")
JWT_PUBLIC_KEY = os.getenv("SUPABASE_JWT_PUBLIC_KEY")

_JWKS_CLIENTS = {}


def get_jwt_secret() -> str | None:
    """Retrieve the Supabase JWT secret from the environment with module fallback."""
    return os.getenv("SUPABASE_JWT_SECRET") or JWT_SECRET


def get_jwt_public_key() -> str | None:
    """Retrieve the Supabase JWT public key (for ES256/asymmetric) from the environment."""
    return os.getenv("SUPABASE_JWT_PUBLIC_KEY") or JWT_PUBLIC_KEY


_DEV_AUTH_REFUSAL_LOGGED = False


def is_insecure_dev_auth_allowed() -> bool:
    """Whether unsigned dev tokens may be trusted.

    Only an explicit `ALLOW_INSECURE_DEV_AUTH=true` turns it on: `ENVIRONMENT=development` or
    `test` no longer does. Even with the flag it stays off on Cloud Run and under
    `ENVIRONMENT=production`, so a flag that leaks into a deployment is inert (and said so once).
    """
    global _DEV_AUTH_REFUSAL_LOGGED
    if os.getenv("ALLOW_INSECURE_DEV_AUTH", "").lower() != "true":
        return False
    reason = hosted_reason()
    if reason:
        if not _DEV_AUTH_REFUSAL_LOGGED:
            _DEV_AUTH_REFUSAL_LOGGED = True
            logger.error(
                "ALLOW_INSECURE_DEV_AUTH=true is ignored because %s. Unsigned tokens stay rejected.",
                reason,
            )
        return False
    return True


def decode_unverified_dev_token(token: str) -> AuthUser:
    """Read the claims of a token nobody has verified, for the local dev sign-in only.

    Callers have already checked `is_insecure_dev_auth_allowed()`. Even then the token must name
    its own expiry (`exp`) and be unexpired, so a token pasted into a bug report or a log stops
    working, and a typo'd demo token cannot live forever. Raises 401 otherwise.
    """
    try:
        claims = jwt.decode(
            token,
            options={"verify_signature": False, "require": ["exp"], "verify_exp": True},
        )
    except jwt.ExpiredSignatureError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication token has expired.",
        )
    except jwt.PyJWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token payload: a development token needs an expiry ('exp').",
        )
    sub = claims.get("sub")
    if sub is None:
        user_id = "dev_user"
    elif not isinstance(sub, str) or not sub:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token payload: subject ('sub') must be a non-empty string.",
        )
    else:
        user_id = sub
    return AuthUser(
        user_id=user_id,
        is_authenticated=True,
    )


def get_jwks_client(supabase_url: str) -> jwt.PyJWKClient | None:
    """Return a cached PyJWKClient for the given Supabase URL."""
    if not supabase_url:
        return None
    if supabase_url not in _JWKS_CLIENTS:
        jwks_url = f"{supabase_url}/auth/v1/.well-known/jwks.json"
        _JWKS_CLIENTS[supabase_url] = jwt.PyJWKClient(jwks_url, cache_keys=True, timeout=5)
    return _JWKS_CLIENTS[supabase_url]


# Accounts deleted while this process runs (#591). A deleted user's token stays validly signed
# until it expires, so it is refused here rather than seating a player who no longer exists.
DELETED_ACCOUNT_IDS: set[str] = set()

# Short-lived cache of accounts confirmed to still exist in Supabase Auth after a cold start
# (#858). Bounded by TTL so deleted accounts cannot regain access after a restart or scale-to-zero.
ACTIVE_ACCOUNT_TTL_SECONDS = 300.0
_ACTIVE_ACCOUNT_CHECKED_AT: dict[str, float] = {}


def mark_account_deleted(user_id: str) -> None:
    """Record `user_id` as deleted in memory and evict any cached active-existence entry."""
    DELETED_ACCOUNT_IDS.add(user_id)
    _ACTIVE_ACCOUNT_CHECKED_AT.pop(user_id, None)


def unmark_account_deleted(user_id: str) -> None:
    """Revert an optimistic in-memory deletion mark when Auth deletion fails."""
    DELETED_ACCOUNT_IDS.discard(user_id)


def clear_account_auth_caches() -> None:
    """Clear in-memory account revocation and existence caches (used in tests)."""
    DELETED_ACCOUNT_IDS.clear()
    _ACTIVE_ACCOUNT_CHECKED_AT.clear()


async def _ensure_account_not_deleted(user_id: str) -> None:
    if user_id in DELETED_ACCOUNT_IDS or user_id == DELETED_ACCOUNT_ID:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="This account has been deleted.",
        )
    if not supabase.is_persistence_enabled() or not is_valid_uuid(user_id):
        return
    now = time.monotonic()
    checked_at = _ACTIVE_ACCOUNT_CHECKED_AT.get(user_id)
    if checked_at is not None and now - checked_at < ACTIVE_ACCOUNT_TTL_SECONDS:
        return
    try:
        exists = await supabase.auth_user_exists(user_id)
    except SupabaseUnavailable as exc:
        logger.warning("Could not verify account existence for %s: %s", user_id, exc)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Authentication service is temporarily unavailable. Try again.",
        ) from exc
    if not exists:
        mark_account_deleted(user_id)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="This account has been deleted.",
        )
    _ACTIVE_ACCOUNT_CHECKED_AT[user_id] = now


async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(security),
) -> AuthUser | None:
    """Extract and cryptographically verify the Supabase JWT Bearer token (supports ES256 and HS256).

    A token whose account has been deleted is refused with 401. When persistence is enabled, a
    cold-start cache miss checks Supabase Auth so revocation survives restarts and scale-to-zero.
    """
    if not credentials:
        return None
    user = await run_in_threadpool(_verify_token, credentials.credentials)
    await _ensure_account_not_deleted(user.user_id)
    return user


def _verify_token(token: str) -> AuthUser:
    """The caller a bearer token names, once its signature, expiry and audience check out."""
    if is_insecure_dev_auth_allowed():
        return decode_unverified_dev_token(token)

    jwt_secret = get_jwt_secret()
    jwt_pub_key = get_jwt_public_key()
    sb_url = get_supabase_url()

    if not jwt_secret and not jwt_pub_key and not sb_url:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Supabase authentication provider is not configured on this server.",
        )

    # Determine algorithm from token header
    try:
        header = jwt.get_unverified_header(token)
    except jwt.PyJWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Malformed token header.",
        )

    alg = header.get("alg")
    if not isinstance(alg, str):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Malformed token header.",
        )

    if alg.lower() == "none":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Insecure 'none' algorithm token rejected in production.",
        )

    decode_options = {"require": ["sub", "exp"]}

    try:
        if alg == "ES256":
            # Asymmetric ECC verification
            if jwt_pub_key:
                payload = jwt.decode(
                    token,
                    jwt_pub_key,
                    algorithms=["ES256"],
                    audience="authenticated",
                    options=decode_options,
                )
            elif sb_url:
                jwks_client = get_jwks_client(sb_url)
                if not jwks_client:
                    raise HTTPException(
                        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                        detail="Supabase URL not configured for JWKS validation.",
                    )
                signing_key = jwks_client.get_signing_key_from_jwt(token)
                payload = jwt.decode(
                    token,
                    signing_key.key,
                    algorithms=["ES256"],
                    audience="authenticated",
                    options=decode_options,
                )
            else:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Token signed with ES256, but no public key or Supabase URL configured.",
                )
        elif alg == "HS256":
            # Symmetric HS256 verification
            if not jwt_secret:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Token signed with HS256, but no symmetric JWT secret configured on server.",
                )
            payload = jwt.decode(
                token,
                jwt_secret,
                algorithms=["HS256"],
                audience="authenticated",
                options=decode_options,
            )
        else:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=f"Unsupported signing algorithm: {alg}",
            )

        user_id = payload.get("sub")
        if not isinstance(user_id, str) or not user_id:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid token payload: missing subject ('sub').",
            )

        return AuthUser(user_id=user_id, is_authenticated=True)
    except jwt.PyJWKClientConnectionError as exc:
        logger.warning("Could not fetch JWKS signing keys: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Authentication service is temporarily unavailable. Try again.",
        ) from exc
    except jwt.ExpiredSignatureError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication token has expired.",
        )
    except jwt.PyJWTError as exc:
        # The library's reason (bad signature, wrong key, malformed segment) helps whoever is
        # forging tokens more than a player, so it is logged and not returned.
        logger.info("Rejected an authentication token: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication token.",
        )
