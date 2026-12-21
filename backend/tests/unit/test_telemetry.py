"""Unit and integration tests for structured telemetry and Terraform monitoring config."""

import asyncio
import json
import logging
import os
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import httpx
import pytest
from domain.press import PressMessage
from engine.adjudicator.resolver import adjudicate_turn
from fastapi.testclient import TestClient
from main import app
from scenarios.presets import build_scenario
from storage.press import load_press_from_db, save_press_to_db
from storage.supabase import SupabaseUnavailable, load_game_from_db, save_game_to_db
from telemetry import TelemetryMiddleware, emit_telemetry

client = TestClient(app)


def _telemetry_events(
    caplog: pytest.LogCaptureFixture, event_type: str | None = None
) -> list[dict]:
    events = []
    for rec in caplog.records:
        if rec.name != "diplomacy.telemetry":
            continue
        payload = json.loads(rec.getMessage())
        if event_type is None or payload.get("event_type") == event_type:
            events.append(payload)
    return events


def test_api_middleware_normalizes_parameterized_routes(
    caplog: pytest.LogCaptureFixture, sandbox_id: str
):
    with caplog.at_level(logging.INFO, logger="diplomacy.telemetry"):
        res_game = client.get(f"/api/game?game_id={sandbox_id}")
        assert res_game.status_code == 200

        res_by_id = client.get("/api/games/mp_test123")
        assert res_by_id.status_code in (200, 404)

    events = _telemetry_events(caplog, "api_request")
    assert len(events) == 2

    first = events[0]
    assert first["endpoint"] == "/api/game"
    assert first["method"] == "GET"
    assert first["route_key"] == "GET /api/game"
    assert first["status_code"] == 200
    assert first["status_class"] == "2xx"
    assert first["severity"] == "INFO"
    assert first["latency_ms"] >= 0

    second = events[1]
    assert second["endpoint"] == "/api/games/{game_id}"
    assert second["route_key"] == "GET /api/games/{game_id}"


def test_api_middleware_collapses_unmatched_routes_and_errors(caplog: pytest.LogCaptureFixture):
    with caplog.at_level(logging.INFO, logger="diplomacy.telemetry"):
        res = client.get("/api/does-not-exist")
        assert res.status_code == 404

    events = _telemetry_events(caplog, "api_request")
    assert len(events) == 1
    ev = events[0]
    assert ev["endpoint"] == "/api/_unmatched"
    assert ev["route_key"] == "GET /api/_unmatched"
    assert ev["status_code"] == 404
    assert ev["status_class"] == "4xx"
    assert ev["severity"] == "WARNING"


def test_api_middleware_handles_unhandled_exceptions(caplog: pytest.LogCaptureFixture):
    scope = {
        "type": "http",
        "method": "POST",
        "path": "/api/order",
        "headers": [],
        "route": SimpleNamespace(path="/api/order"),
    }

    async def boom_app(_scope, _receive, _send):
        raise RuntimeError("boom")

    async def noop_receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    async def noop_send(_message):
        return None

    middleware = TelemetryMiddleware(boom_app)
    with caplog.at_level(logging.INFO, logger="diplomacy.telemetry"):
        with pytest.raises(RuntimeError, match="boom"):
            asyncio.run(middleware(scope, noop_receive, noop_send))

    events = _telemetry_events(caplog, "api_request")
    assert len(events) == 1
    assert events[0]["route_key"] == "POST /api/order"
    assert events[0]["status_code"] == 500
    assert events[0]["status_class"] == "5xx"
    assert events[0]["severity"] == "ERROR"


def test_non_api_paths_do_not_emit_api_telemetry(caplog: pytest.LogCaptureFixture):
    with caplog.at_level(logging.INFO, logger="diplomacy.telemetry"):
        res_docs = client.get("/docs")
        assert res_docs.status_code == 200
        client.get("/non-api-path")

    assert _telemetry_events(caplog, "api_request") == []


def test_gcp_stdout_emission_controlled_by_env(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
):
    monkeypatch.delenv("K_SERVICE", raising=False)
    monkeypatch.delenv("ENABLE_GCP_TELEMETRY", raising=False)

    emit_telemetry("INFO", "api_request", "local", route_key="GET /api/game", latency_ms=1.5)
    assert capsys.readouterr().out == ""

    monkeypatch.setenv("K_SERVICE", "traitorous")
    emit_telemetry("INFO", "api_request", "cloud", route_key="GET /api/game", latency_ms=2.25)
    out_k = capsys.readouterr().out.strip()
    assert json.loads(out_k)["route_key"] == "GET /api/game"

    monkeypatch.delenv("K_SERVICE", raising=False)
    monkeypatch.setenv("ENABLE_GCP_TELEMETRY", "1")
    emit_telemetry("WARNING", "supabase_query", "flag", operation="save_game", outcome="error")
    out_flag = capsys.readouterr().out.strip()
    parsed = json.loads(out_flag)
    assert parsed["severity"] == "WARNING"
    assert parsed["operation"] == "save_game"


def test_engine_adjudicate_emits_telemetry(caplog: pytest.LogCaptureFixture):
    state = build_scenario("standard_1901", "FRANCE", "telemetry_test")
    with caplog.at_level(logging.INFO, logger="diplomacy.telemetry"):
        caplog.clear()
        adjudicate_turn(
            state.units,
            state.orders,
            state.ownership,
            season=state.season,
            year=state.year,
            phase=state.phase,
        )

    events = _telemetry_events(caplog, "engine_adjudicate")
    assert len(events) == 1
    ev = events[0]
    assert ev["phase"] == "Movement"
    assert ev["unit_count"] == len(state.units)
    assert ev["order_count"] == len(state.orders)
    assert ev["latency_ms"] >= 0


def test_supabase_and_press_queries_emit_telemetry(caplog: pytest.LogCaptureFixture):
    from storage.press import clear_press_tracking
    from storage.supabase import GAME_DB_IDS

    game = build_scenario("standard_1901", "FRANCE", "tele_game_1")
    env = {"SUPABASE_URL": "https://proj.supabase.co", "SUPABASE_KEY": "test_key"}
    db_uuid = "11111111-1111-1111-1111-111111111111"
    thread_uuid = "22222222-2222-2222-2222-222222222222"
    row = {
        "id": db_uuid,
        "room_code": "tele_game_1",
        "name": "Telemetry Match",
        "game_type": "PUBLIC",
        "status": "active",
        "phase": "Movement",
        "season": "Spring",
        "year": 1901,
        "game_state": game.model_dump(mode="json"),
        "game_participants": [],
    }
    press_msg_2 = PressMessage(
        id="p2",
        seq=2,
        sender="FRANCE",
        recipients=[],
        body="Deux",
        sent_at="2026-11-05T00:01:00Z",
        season="Spring",
        year=1901,
        phase="Movement",
    )
    press_msg_3 = PressMessage(
        id="p3",
        seq=3,
        sender="FRANCE",
        recipients=[],
        body="Trois",
        sent_at="2026-11-05T00:02:00Z",
        season="Spring",
        year=1901,
        phase="Movement",
    )
    press_row_1 = {
        "id": "33333333-3333-3333-3333-333333333333",
        "seq": 1,
        "sender_power": "FRANCE",
        "is_anonymous": False,
        "year": 1901,
        "season": "Spring",
        "phase": "Movement",
        "body": "Bonjour",
        "sent_at": "2026-11-05T00:00:00Z",
        "meta": {},
        "press_threads": {"thread_type": "public", "press_thread_members": []},
    }

    async def run_checks():
        mock_client = AsyncMock(spec=httpx.AsyncClient)

        mock_client.post.return_value = httpx.Response(status_code=201, json=[{"id": db_uuid}])
        assert await save_game_to_db("tele_game_1", game, client=mock_client) is True

        mock_client.get.return_value = httpx.Response(status_code=200, json=[row])
        assert await load_game_from_db("tele_game_1", client=mock_client) is not None

        mock_client.get.return_value = httpx.Response(status_code=200, json=[])
        assert await load_game_from_db("tele_game_1", client=mock_client) is None

        mock_client.get.return_value = httpx.Response(status_code=503, text="down")
        with pytest.raises(SupabaseUnavailable):
            await load_game_from_db("tele_game_1", client=mock_client)

        mock_client.get.return_value = httpx.Response(status_code=200, json=[press_row_1])
        assert len(await load_press_from_db("tele_game_1", client=mock_client)) == 1

        mock_client.post.side_effect = [
            httpx.Response(status_code=201, json=[{"id": thread_uuid, "thread_key": "public"}]),
            httpx.Response(status_code=201),
            httpx.Response(status_code=500, text="err"),
        ]
        assert await save_press_to_db("tele_game_1", [press_msg_2], client=mock_client) is True
        assert await save_press_to_db("tele_game_1", [press_msg_3], client=mock_client) is False

    GAME_DB_IDS.pop("tele_game_1", None)
    clear_press_tracking("tele_game_1")
    try:
        with patch.dict(os.environ, env):
            with caplog.at_level(logging.INFO, logger="diplomacy.telemetry"):
                asyncio.run(run_checks())
    finally:
        GAME_DB_IDS.pop("tele_game_1", None)
        clear_press_tracking("tele_game_1")

    events = _telemetry_events(caplog, "supabase_query")
    observed = [(e["operation"], e["outcome"], e["status_code"]) for e in events]
    assert observed == [
        ("save_game", "ok", 201),
        ("load_game", "ok", 200),
        ("load_game", "not_found", 200),
        ("load_game", "error", 503),
        ("load_press", "ok", 200),
        ("save_press", "ok", 201),
        ("save_press", "error", 500),
    ]
    assert all(e["latency_ms"] >= 0 for e in events)
    assert events[3]["severity"] == "WARNING"
    assert events[6]["severity"] == "WARNING"


def test_terraform_monitoring_and_dashboards_match_telemetry_schema():
    repo_root = Path(__file__).resolve().parents[3]
    monitoring_tf = (repo_root / "terraform" / "monitoring.tf").read_text(encoding="utf-8")
    dashboards_tf = (repo_root / "terraform" / "dashboards.tf").read_text(encoding="utf-8")

    expected_metrics = [
        "diplomacy_api_request_count",
        "diplomacy_api_request_latency_ms",
        "diplomacy_engine_adjudicate_latency_ms",
        "diplomacy_supabase_query_count",
        "diplomacy_supabase_query_latency_ms",
        "diplomacy_client_error_count",
    ]
    for metric_res in expected_metrics:
        assert f'resource "google_logging_metric" "{metric_res}"' in monitoring_tf
        assert f"google_logging_metric.{metric_res}.name" in dashboards_tf

    for field in (
        'event_type=\\"api_request\\"',
        'event_type=\\"engine_adjudicate\\"',
        'event_type=\\"supabase_query\\"',
        'event_type=\\"client_error\\"',
        "jsonPayload.latency_ms",
        "jsonPayload.route_key",
        "jsonPayload.endpoint",
        "jsonPayload.method",
        "jsonPayload.status_class",
        "jsonPayload.status_code",
        "jsonPayload.phase",
        "jsonPayload.operation",
        "jsonPayload.outcome",
        "jsonPayload.route",
        "jsonPayload.source",
    ):
        assert field in monitoring_tf

    for dash_res in ("api_endpoint_performance", "cloud_run_infrastructure", "engine_and_supabase"):
        assert f'resource "google_monitoring_dashboard" "{dash_res}"' in dashboards_tf

    # Verify HCL escaping and plural metric.labels.* syntax in legend templates
    assert "$${metric.labels.route_key}" in dashboards_tf
    assert "$${metric.label." not in dashboards_tf
    assert 'group_by = ["metric.label.\\"' not in dashboards_tf
    assert '"metric.label.route_key"' in dashboards_tf
    assert "run.googleapis.com/container/instance_count" in dashboards_tf
    assert "run.googleapis.com/container/startup_latencies" in dashboards_tf


def test_sync_gcp_monitoring_script_matches_schema():
    from scripts.sync_gcp_monitoring import build_dashboards, build_log_metrics

    metrics = build_log_metrics("traitorous")
    metric_names = {m["name"] for m in metrics}
    assert metric_names == {
        "traitorous_api_request_count",
        "traitorous_api_request_latency_ms",
        "traitorous_engine_adjudicate_latency_ms",
        "traitorous_supabase_query_count",
        "traitorous_supabase_query_latency_ms",
        "traitorous_client_error_count",
    }

    dashboards = build_dashboards("traitorous")
    assert len(dashboards) == 3
    assert [len(d["mosaicLayout"]["tiles"]) for d in dashboards] == [9, 8, 6]
    for dash in dashboards:
        for tile in dash["mosaicLayout"]["tiles"]:
            for ds in tile["widget"]["xyChart"]["dataSets"]:
                assert "${metric.label." not in ds["legendTemplate"]
                for field in ds["timeSeriesQuery"]["timeSeriesFilter"]["aggregation"][
                    "groupByFields"
                ]:
                    assert field.startswith("metric.label.")
                    assert '"' not in field
    serialized = json.dumps(dashboards)
    for name in metric_names:
        assert f"logging.googleapis.com/user/{name}" in serialized
    assert "${metric.labels.route_key}" in serialized
    assert "${metric.label." not in serialized
    assert "$${" not in serialized
