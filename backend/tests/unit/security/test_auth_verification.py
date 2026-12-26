"""Unit tests for JWT verification hardening (#944, #943) and dev token sub validation."""

import asyncio
import base64
import json
import time

import jwt
import pytest
from fastapi import HTTPException
from fastapi.security import HTTPAuthorizationCredentials
from security import auth

TEST_SECRET = "unit-test-jwt-secret-at-least-32-chars-long"


def _b64_json(value: dict) -> str:
    return base64.urlsafe_b64encode(json.dumps(value).encode()).decode().rstrip("=")


def _raw_token(header: dict, payload: dict, signature: str = "c2ln") -> str:
    return f"{_b64_json(header)}.{_b64_json(payload)}.{signature}"


def _hs256_token(claims: dict, secret: str = TEST_SECRET) -> str:
    return jwt.encode(claims, secret, algorithm="HS256")


@pytest.fixture
def configured_hs256(monkeypatch):
    monkeypatch.delenv("ALLOW_INSECURE_DEV_AUTH", raising=False)
    monkeypatch.delenv("ENVIRONMENT", raising=False)
    monkeypatch.delenv("SUPABASE_JWT_PUBLIC_KEY", raising=False)
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.setattr(auth, "JWT_PUBLIC_KEY", None)
    monkeypatch.setenv("SUPABASE_JWT_SECRET", TEST_SECRET)
    monkeypatch.setattr(auth, "JWT_SECRET", TEST_SECRET)
    monkeypatch.setattr(auth, "_JWKS_CLIENTS", {})
    return monkeypatch


@pytest.fixture
def configured_jwks(monkeypatch):
    monkeypatch.delenv("ALLOW_INSECURE_DEV_AUTH", raising=False)
    monkeypatch.delenv("ENVIRONMENT", raising=False)
    monkeypatch.delenv("SUPABASE_JWT_SECRET", raising=False)
    monkeypatch.delenv("SUPABASE_JWT_PUBLIC_KEY", raising=False)
    monkeypatch.setattr(auth, "JWT_SECRET", None)
    monkeypatch.setattr(auth, "JWT_PUBLIC_KEY", None)
    monkeypatch.setenv("SUPABASE_URL", "https://jwks.example.test")
    monkeypatch.setattr(auth, "_JWKS_CLIENTS", {})
    return monkeypatch


@pytest.mark.parametrize("bad_alg", [1, None, ["HS256"], {"name": "HS256"}])
def test_non_string_alg_header_returns_401(configured_hs256, bad_alg):
    token = _raw_token({"alg": bad_alg}, {"sub": "player", "aud": "authenticated"})

    with pytest.raises(HTTPException) as exc:
        auth._verify_token(token)

    assert exc.value.status_code == 401
    assert exc.value.detail == "Malformed token header."


def test_missing_alg_header_returns_401(configured_hs256):
    token = _raw_token({"typ": "JWT"}, {"sub": "player", "aud": "authenticated"})

    with pytest.raises(HTTPException) as exc:
        auth._verify_token(token)

    assert exc.value.status_code == 401
    assert exc.value.detail == "Malformed token header."


@pytest.mark.parametrize("alg", ["none", "NONE", "None"])
def test_alg_none_rejected_without_dev_auth(configured_hs256, alg):
    token = _raw_token(
        {"alg": alg},
        {"sub": "attacker", "aud": "authenticated", "exp": int(time.time()) + 60},
        signature="",
    )

    with pytest.raises(HTTPException) as exc:
        auth._verify_token(token)

    assert exc.value.status_code == 401


@pytest.mark.parametrize(
    "claims",
    [
        {"sub": "player", "exp": int(time.time()) + 60},
        {"sub": "player", "aud": "", "exp": int(time.time()) + 60},
        {"sub": "player", "aud": "other", "exp": int(time.time()) + 60},
    ],
)
def test_missing_or_invalid_aud_returns_401(configured_hs256, claims):
    with pytest.raises(HTTPException) as exc:
        auth._verify_token(_hs256_token(claims))

    assert exc.value.status_code == 401


@pytest.mark.parametrize(
    "claims",
    [
        {"aud": "authenticated", "exp": int(time.time()) + 60},
        {"sub": "", "aud": "authenticated", "exp": int(time.time()) + 60},
        {"sub": None, "aud": "authenticated", "exp": int(time.time()) + 60},
        {"sub": 123, "aud": "authenticated", "exp": int(time.time()) + 60},
        {"sub": ["a"], "aud": "authenticated", "exp": int(time.time()) + 60},
    ],
)
def test_missing_or_invalid_sub_returns_401(configured_hs256, claims):
    with pytest.raises(HTTPException) as exc:
        auth._verify_token(_hs256_token(claims))

    assert exc.value.status_code == 401


@pytest.mark.parametrize("bad_sub", ["", 123, ["a"], {"id": "x"}])
def test_dev_token_rejects_empty_or_non_string_sub_with_401(bad_sub):
    token = jwt.encode({"sub": bad_sub, "exp": int(time.time()) + 60}, "", algorithm="none")

    with pytest.raises(HTTPException) as exc:
        auth.decode_unverified_dev_token(token)

    assert exc.value.status_code == 401


def test_dev_token_defaults_missing_or_null_sub():
    for claims in (
        {"exp": int(time.time()) + 60},
        {"sub": None, "exp": int(time.time()) + 60},
    ):
        token = jwt.encode(claims, "", algorithm="none")
        user = auth.decode_unverified_dev_token(token)
        assert user.user_id == "dev_user"
        assert user.is_authenticated is True


def test_dev_auth_single_isolated_branch(configured_hs256):
    configured_hs256.setenv("ALLOW_INSECURE_DEV_AUTH", "true")
    token = _raw_token(
        {"alg": "HS256"},
        {"sub": "local_dev", "exp": int(time.time()) + 60},
    )

    user = auth._verify_token(token)
    assert user.user_id == "local_dev"
    assert user.is_authenticated is True


def test_valid_hs256_token_succeeds(configured_hs256):
    token = _hs256_token({"sub": "player_1", "aud": "authenticated", "exp": int(time.time()) + 60})

    user = auth._verify_token(token)
    assert user.user_id == "player_1"
    assert user.is_authenticated is True


def test_jwks_client_uses_short_timeout(configured_jwks):
    client = auth.get_jwks_client("https://jwks.example.test")

    assert client is not None
    assert client.timeout == 5


def test_jwks_connection_error_returns_503_and_logs_warning(configured_jwks, caplog):
    class DownJwksClient:
        def get_signing_key_from_jwt(self, _token):
            raise jwt.PyJWKClientConnectionError("connection refused")

    configured_jwks.setattr(auth, "get_jwks_client", lambda _url: DownJwksClient())
    token = _raw_token(
        {"alg": "ES256", "kid": "k1"},
        {"sub": "player_1", "aud": "authenticated", "exp": int(time.time()) + 60},
    )

    async def run():
        with caplog.at_level("WARNING", logger="diplomacy.auth"):
            with pytest.raises(HTTPException) as exc:
                await auth.get_current_user(
                    HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)
                )
        return exc.value

    err = asyncio.run(run())
    assert err.status_code == 503
    assert "unavailable" in err.detail.lower()
    assert any("JWKS" in r.getMessage() for r in caplog.records)


def test_get_current_user_does_not_block_event_loop_during_jwks_fetch(configured_jwks):
    class SlowJwksClient:
        def get_signing_key_from_jwt(self, _token):
            time.sleep(0.15)
            raise jwt.PyJWKClientConnectionError("timed out")

    configured_jwks.setattr(auth, "get_jwks_client", lambda _url: SlowJwksClient())
    token = _raw_token(
        {"alg": "ES256", "kid": "k1"},
        {"sub": "player_1", "aud": "authenticated", "exp": int(time.time()) + 60},
    )

    async def run():
        async def tick():
            start = time.monotonic()
            await asyncio.sleep(0.02)
            return time.monotonic() - start

        async def call():
            with pytest.raises(HTTPException) as exc:
                await auth.get_current_user(
                    HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)
                )
            return exc.value.status_code

        return await asyncio.gather(tick(), call())

    tick_elapsed, status_code = asyncio.run(run())
    assert status_code == 503
    assert tick_elapsed < 0.1


def test_missing_exp_returns_401(configured_hs256):
    token = _hs256_token({"sub": "player_1", "aud": "authenticated"})

    with pytest.raises(HTTPException) as exc:
        auth._verify_token(token)

    assert exc.value.status_code == 401
