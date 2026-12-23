"""Integration tests for POST /api/client-errors: redaction, size caps, and rate limiting."""

import json
import logging

import pytest
from fastapi.testclient import TestClient
from main import app
from security.client_errors import (
    MAX_CLIENT_ERROR_BODY_BYTES,
    MAX_CLIENT_ERRORS_PER_WINDOW,
    MAX_MESSAGE_LENGTH,
    MAX_STACK_LENGTH,
    reset_client_error_limits,
)

client = TestClient(app)


@pytest.fixture(autouse=True)
def _reset_limits():
    reset_client_error_limits()
    yield
    reset_client_error_limits()


def _client_error_events(caplog: pytest.LogCaptureFixture) -> list[dict]:
    events = []
    for rec in caplog.records:
        if rec.name != "diplomacy.telemetry":
            continue
        payload = json.loads(rec.getMessage())
        if payload.get("event_type") == "client_error":
            events.append(payload)
    return events


def test_client_error_emits_structured_telemetry_and_redacts_sensitive_values(
    caplog: pytest.LogCaptureFixture,
):
    payload = {
        "message": (
            "Failed loading mp_abc12345 for user 123e4567-e89b-12d3-a456-426614174000 "
            "at https://traitoro.us/game/mp_abc12345?passcode=secret#hash "
            "for alice@example.com with token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.sig"
        ),
        "component_stack": (
            "\n    at GameMap (https://traitoro.us/assets/index.js?v=123)\n"
            "    at GameWorkspace (mp_abc12345)"
        ),
        "app_version": "abc1234",
        "route": "/game/mp_abc12345?passcode=secret",
        "source": "error_boundary",
        # Extra fields must be ignored and never logged.
        "game_id": "mp_abc12345",
        "user_id": "123e4567-e89b-12d3-a456-426614174000",
        "orders": ["A PAR - BUR"],
        "press_text": "Attack Germany",
    }

    with caplog.at_level(logging.INFO, logger="diplomacy.telemetry"):
        res = client.post("/api/client-errors", json=payload)

    assert res.status_code == 202
    assert res.json() == {"status": "accepted"}

    events = _client_error_events(caplog)
    assert len(events) == 1
    ev = events[0]
    assert ev["severity"] == "ERROR"
    assert ev["event_type"] == "client_error"
    assert ev["source"] == "error_boundary"
    assert ev["route"] == "/game/:game_id"
    assert ev["app_version"] == "abc1234"

    assert "game_id" not in ev
    assert "user_id" not in ev
    assert "orders" not in ev
    assert "press_text" not in ev

    serialized = json.dumps(ev)
    for forbidden in (
        "mp_abc12345",
        "123e4567-e89b-12d3-a456-426614174000",
        "passcode=secret",
        "alice@example.com",
        "eyJhbGciOiJIUzI1NiJ9",
        "A PAR - BUR",
        "Attack Germany",
    ):
        assert forbidden not in serialized

    assert "[game_id]" in ev["error_message"]
    assert "[id]" in ev["error_message"]
    assert "[email]" in ev["error_message"]
    assert "[token]" in ev["error_message"]


def test_client_error_caps_message_and_component_stack_lengths(
    caplog: pytest.LogCaptureFixture,
):
    payload = {
        "message": "E" * 900,
        "component_stack": "at Component\n" * 300,
        "app_version": "v1.0.0",
        "route": "/users/somebody",
        "source": "window_error",
    }

    with caplog.at_level(logging.INFO, logger="diplomacy.telemetry"):
        res = client.post("/api/client-errors", json=payload)

    assert res.status_code == 202
    events = _client_error_events(caplog)
    assert len(events) == 1
    ev = events[0]
    assert ev["route"] == "/users/:username"
    assert len(ev["error_message"]) <= MAX_MESSAGE_LENGTH
    assert ev["error_message"].endswith("...")
    assert len(ev["component_stack"]) <= MAX_STACK_LENGTH
    assert ev["component_stack"].endswith("...")


def test_client_error_rejects_oversized_body_and_field_limits():
    oversized_body = json.dumps(
        {
            "message": "boom",
            "component_stack": "x" * (MAX_CLIENT_ERROR_BODY_BYTES + 100),
            "route": "/",
        }
    )
    res_big = client.post(
        "/api/client-errors",
        content=oversized_body,
        headers={"Content-Type": "application/json"},
    )
    assert res_big.status_code == 413

    res_long_msg = client.post(
        "/api/client-errors",
        json={"message": "m" * 1001, "route": "/"},
    )
    assert res_long_msg.status_code == 422

    res_empty_msg = client.post(
        "/api/client-errors",
        json={"message": "", "route": "/"},
    )
    assert res_empty_msg.status_code == 422


def test_client_error_rate_limits_per_address():
    headers = {"X-Forwarded-For": "203.0.113.42"}
    for _ in range(MAX_CLIENT_ERRORS_PER_WINDOW):
        res = client.post(
            "/api/client-errors",
            json={"message": "render crash", "route": "/"},
            headers=headers,
        )
        assert res.status_code == 202

    blocked = client.post(
        "/api/client-errors",
        json={"message": "render crash", "route": "/"},
        headers=headers,
    )
    assert blocked.status_code == 429

    # A different client address still has its own quota.
    other = client.post(
        "/api/client-errors",
        json={"message": "render crash", "route": "/"},
        headers={"X-Forwarded-For": "203.0.113.99"},
    )
    assert other.status_code == 202


def test_client_error_invalid_json_returns_422_without_raw_input():
    for raw in (b"{", b"\xff\xfe"):
        res = client.post(
            "/api/client-errors",
            content=raw,
            headers={"Content-Type": "application/json"},
        )
        assert res.status_code == 422, f"Expected 422 for {raw!r}, got {res.status_code}"
        detail = res.json()["detail"]
        assert isinstance(detail, list) and detail
        assert all("input" not in err and "ctx" not in err and "url" not in err for err in detail)
