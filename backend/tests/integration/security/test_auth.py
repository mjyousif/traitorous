"""Tokens and hardening: forged, tampered and expired JWTs, the local demo sign-in, headers, room codes and capacity."""

import jwt
import pytest
from fastapi.testclient import TestClient
from main import app
from storage.store import MAX_ACTIVE_GAMES
from storage.supabase import is_valid_room_code
from tests.integration.security.helpers import demo_sign_in_headers, load_quickstart, make_jwt

client = TestClient(app)


def test_jwt_alg_none_rejected(monkeypatch):
    monkeypatch.setenv("ENVIRONMENT", "production")
    monkeypatch.setenv("ALLOW_INSECURE_DEV_AUTH", "false")

    token = jwt.encode({"sub": "attacker", "email": "attacker@test.com"}, "", algorithm="none")
    res = client.get(
        "/api/admin/status?game_id=auth_probe",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert res.status_code == 401


def _demo_status():
    return client.get("/api/admin/status?game_id=auth_probe", headers=demo_sign_in_headers())


def _clean_environment(monkeypatch):
    for name in ("ENVIRONMENT", "ALLOW_INSECURE_DEV_AUTH", "K_SERVICE", "K_REVISION"):
        monkeypatch.delenv(name, raising=False)


def test_local_launcher_backend_accepts_demo_sign_in(monkeypatch):
    _clean_environment(monkeypatch)
    assert _demo_status().status_code == 401

    launcher_env = load_quickstart().backend_env()
    assert launcher_env["ALLOW_INSECURE_DEV_AUTH"] == "true"
    monkeypatch.setenv("ALLOW_INSECURE_DEV_AUTH", launcher_env["ALLOW_INSECURE_DEV_AUTH"])
    # auth_probe does not exist, so 404 (not 401) proves the demo token was accepted.
    assert _demo_status().status_code == 404


def test_environment_alone_no_longer_turns_on_dev_auth(monkeypatch):
    _clean_environment(monkeypatch)
    for environment in ("development", "test"):
        monkeypatch.setenv("ENVIRONMENT", environment)
        assert _demo_status().status_code == 401, environment


def test_dev_auth_is_refused_on_cloud_run_and_in_production_even_with_the_flag(monkeypatch):
    _clean_environment(monkeypatch)
    monkeypatch.setenv("ALLOW_INSECURE_DEV_AUTH", "true")
    # auth_probe does not exist, so 404 (not 401) proves the demo token was accepted.
    assert _demo_status().status_code == 404

    monkeypatch.setenv("K_SERVICE", "diplomacy-1901")
    assert _demo_status().status_code == 401
    monkeypatch.delenv("K_SERVICE")

    monkeypatch.setenv("ENVIRONMENT", "production")
    assert _demo_status().status_code == 401


def test_launcher_keeps_a_flag_set_in_the_shell(monkeypatch):
    monkeypatch.setenv("ALLOW_INSECURE_DEV_AUTH", "false")
    assert load_quickstart().backend_env()["ALLOW_INSECURE_DEV_AUTH"] == "false"


def test_dev_sign_in_must_expire_over_http(monkeypatch):
    import base64
    import json

    _clean_environment(monkeypatch)
    monkeypatch.setenv("ALLOW_INSECURE_DEV_AUTH", "true")

    def unsigned(claims: dict) -> dict:
        def part(value: dict) -> str:
            return base64.b64encode(json.dumps(value).encode()).decode()

        return {"Authorization": f"Bearer {part({'alg': 'none'})}.{part(claims)}."}

    for claims in ({"sub": "demo"}, {"sub": "demo", "exp": 1}):
        res = client.get("/api/admin/status?game_id=auth_probe", headers=unsigned(claims))
        assert res.status_code == 401, claims


def test_local_launcher_keeps_environment_set_in_the_shell(monkeypatch):
    monkeypatch.setenv("ENVIRONMENT", "production")
    assert load_quickstart().backend_env()["ENVIRONMENT"] == "production"


def test_jwt_tampered_signature_rejected():
    fake_token = make_jwt(
        "attacker", "attacker@test.com", secret="wrong-secret-key-at-least-32-characters-123"
    )
    res = client.get(
        "/api/admin/status?game_id=auth_probe",
        headers={"Authorization": f"Bearer {fake_token}"},
    )
    assert res.status_code == 401


def test_jwt_expired_token_rejected():
    expired_token = make_jwt("user", "user@test.com", exp_offset=-60)
    res = client.get(
        "/api/admin/status?game_id=auth_probe",
        headers={"Authorization": f"Bearer {expired_token}"},
    )
    assert res.status_code == 401


def test_game_capacity_limit_enforced(monkeypatch):
    from fastapi import HTTPException
    from storage.store import check_game_capacity

    # Simulate room capacity reached
    fake_games = {f"game_{i}": None for i in range(MAX_ACTIVE_GAMES + 1)}
    monkeypatch.setattr("storage.store.GAMES", fake_games)

    with pytest.raises(HTTPException) as exc_info:
        check_game_capacity()
    assert exc_info.value.status_code == 429
    assert "Server game capacity reached" in exc_info.value.detail


def test_room_code_sanitization():
    assert is_valid_room_code("mp_abc123") is True
    assert is_valid_room_code("my-custom-room_42") is True
    assert is_valid_room_code("../escape/path") is False
    assert is_valid_room_code("game' OR '1'='1") is False
    assert is_valid_room_code("game; DROP TABLE users;") is False
    assert is_valid_room_code("") is False
    assert is_valid_room_code("a" * 65) is False


def test_security_headers_present(sandbox_id):
    """Verify that HTTP responses include standard defensive security headers."""
    res = client.get("/api/games")
    assert res.status_code == 200
    assert res.headers.get("x-content-type-options") == "nosniff"
    assert res.headers.get("x-frame-options") == "DENY"
    assert res.headers.get("referrer-policy") == "strict-origin-when-cross-origin"
    assert res.headers.get("permissions-policy") == "geolocation=(), camera=(), microphone=()"

    # Also check game endpoint response
    res_game = client.get(f"/api/game?game_id={sandbox_id}")
    assert res_game.status_code == 200
    assert res_game.headers.get("x-content-type-options") == "nosniff"
    assert res_game.headers.get("x-frame-options") == "DENY"


def test_unauthenticated_create_game_does_not_leak_state(monkeypatch):
    """Unauthenticated POST /api/games on hosted deployments returns 401 without mutating state (#854)."""
    from storage.phases import GAME_HISTORY, GAME_HISTORY_LOADED, GAME_PHASE_COUNTS
    from storage.store import GAME_PASSCODES, GAME_SUMMARIES, GAMES, SANDBOX_CHECKPOINTS

    monkeypatch.setenv("ENVIRONMENT", "production")
    monkeypatch.setenv("ALLOW_INSECURE_DEV_AUTH", "false")

    games_before = set(GAMES.keys())
    summaries_before = set(GAME_SUMMARIES.keys())
    checkpoints_before = set(SANDBOX_CHECKPOINTS.keys())
    passcodes_before = set(GAME_PASSCODES.keys())
    history_before = set(GAME_HISTORY.keys())
    phase_counts_before = set(GAME_PHASE_COUNTS.keys())
    history_loaded_before = set(GAME_HISTORY_LOADED)

    res = client.post(
        "/api/games",
        json={"name": "Unauthorized Leak Test", "is_private": True, "passcode": "secret"},
    )
    assert res.status_code == 401

    assert set(GAMES.keys()) == games_before
    assert set(GAME_SUMMARIES.keys()) == summaries_before
    assert set(SANDBOX_CHECKPOINTS.keys()) == checkpoints_before
    assert set(GAME_PASSCODES.keys()) == passcodes_before
    assert set(GAME_HISTORY.keys()) == history_before
    assert set(GAME_PHASE_COUNTS.keys()) == phase_counts_before
    assert set(GAME_HISTORY_LOADED) == history_loaded_before
