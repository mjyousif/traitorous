"""Shared HS256 JWT minting and auth-header helpers for backend tests."""

import time
from typing import Any

import jwt

TEST_JWT_SECRET = "test-secret-at-least-32-chars-long-12345"


def make_jwt(
    user_id: str,
    email: str | None = None,
    *,
    secret: str = TEST_JWT_SECRET,
    exp_offset: int | None = 3600,
    aud: str | None = "authenticated",
    **extra_claims: Any,
) -> str:
    payload: dict[str, Any] = {"sub": user_id, **extra_claims}
    if email is not None:
        payload["email"] = email
    if exp_offset is not None:
        payload["exp"] = int(time.time()) + exp_offset
    if aud:
        payload["aud"] = aud
    return jwt.encode(payload, secret, algorithm="HS256")


def auth_headers(
    user_id: str,
    email: str | None = None,
    *,
    secret: str = TEST_JWT_SECRET,
    exp_offset: int | None = 3600,
    aud: str | None = "authenticated",
    **extra_claims: Any,
) -> dict[str, str]:
    token = make_jwt(user_id, email, secret=secret, exp_offset=exp_offset, aud=aud, **extra_claims)
    return {"Authorization": f"Bearer {token}"}
