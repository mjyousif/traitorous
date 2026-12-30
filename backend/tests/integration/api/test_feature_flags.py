"""Integration tests for runtime feature flags (`GET /api/features` & Studio publish gate)."""

import json
from pathlib import Path

import features
import pytest
from fastapi.testclient import TestClient
from main import app
from tests.integration.security.helpers import alice_headers

client = TestClient(app)


_AGENT = {
    "name": "Traitorous Copyright Agent",
    "address": "PO Box 1, Springfield, IL 62701, USA",
    "phone": "+1 555 0100",
    "email": "copyright@example.com",
    "designation": "DMCA-1234567",
}


@pytest.fixture(autouse=True)
def agent_file(monkeypatch: pytest.MonkeyPatch, tmp_path: Path):
    """Point the DMCA agent at a temp file, unregistered (all null) to start with."""
    path = tmp_path / "copyright_agent.json"
    path.write_text(json.dumps({key: None for key in _AGENT}), encoding="utf-8")
    monkeypatch.setattr(features, "COPYRIGHT_AGENT_PATH", path)
    monkeypatch.delenv("ENABLE_AERO_THEME", raising=False)
    return path


_PUBLISH_ENDPOINTS = [
    ("POST", "/api/studio/maps/custom_test/publish"),
    ("POST", "/api/studio/maps/custom_test/unpublish"),
]


def test_features_defaults_to_public_studio_and_gated_publish(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv("ENABLE_MAP_STUDIO", raising=False)
    res = client.get("/api/features")
    assert res.status_code == 200
    assert res.json() == {
        "map_studio": True,
        "map_studio_publish": False,
        "aero_theme": False,
        "copyright_agent": None,
    }
    assert res.headers.get("cache-control") == "no-store"


@pytest.mark.parametrize("raw_value", [None, "", "false", "0", "no", "off", "maybe"])
@pytest.mark.parametrize("method,path", _PUBLISH_ENDPOINTS)
def test_studio_publish_endpoints_return_403_when_flag_disabled(
    monkeypatch: pytest.MonkeyPatch,
    raw_value: str | None,
    method: str,
    path: str,
):
    if raw_value is None:
        monkeypatch.delenv("ENABLE_MAP_STUDIO", raising=False)
    else:
        monkeypatch.setenv("ENABLE_MAP_STUDIO", raw_value)

    feat_res = client.get("/api/features")
    assert feat_res.status_code == 200
    assert feat_res.json() == {
        "map_studio": True,
        "map_studio_publish": False,
        "aero_theme": False,
        "copyright_agent": None,
    }

    res = client.request(method, path, headers=alice_headers())
    assert res.status_code == 403


def test_studio_authoring_remains_public_when_publish_flag_disabled(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.delenv("ENABLE_MAP_STUDIO", raising=False)
    res = client.get("/api/studio/maps", headers=alice_headers())
    assert res.status_code == 200
    assert "templates" in res.json()


@pytest.mark.parametrize("raw_value", ["1", "true", "TRUE", "yes", "on", " True "])
def test_studio_flag_truthy_values_enable_publish(monkeypatch: pytest.MonkeyPatch, raw_value: str):
    monkeypatch.setenv("ENABLE_MAP_STUDIO", raw_value)

    feat_res = client.get("/api/features")
    assert feat_res.status_code == 200
    assert feat_res.json() == {
        "map_studio": True,
        "map_studio_publish": True,
        "aero_theme": False,
        "copyright_agent": None,
    }

    # Publish passes the feature flag gate and reaches the store lookup (404 for unknown id).
    pub_res = client.post("/api/studio/maps/does_not_exist/publish", headers=alice_headers())
    assert pub_res.status_code == 404


@pytest.mark.parametrize(
    "raw_value,enabled",
    [("true", True), (" ON ", True), ("1", True), ("", False), ("false", False), ("maybe", False)],
)
def test_aero_theme_flag_is_read_on_its_own(
    monkeypatch: pytest.MonkeyPatch, raw_value: str, enabled: bool
):
    monkeypatch.delenv("ENABLE_MAP_STUDIO", raising=False)
    monkeypatch.setenv("ENABLE_AERO_THEME", raw_value)
    body = client.get("/api/features").json()
    assert body["aero_theme"] is enabled
    assert body["map_studio"] is True
    assert body["map_studio_publish"] is False


def test_public_maps_remain_available_when_studio_disabled(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("ENABLE_MAP_STUDIO", "false")
    res = client.get("/api/maps")
    assert res.status_code == 200
    map_ids = {m["id"] for m in res.json()}
    assert {"europe_1901", "ancient_greece"}.issubset(map_ids)


def test_repo_agent_file_is_valid_json_with_every_field():
    raw = json.loads(Path(features.__file__).with_name("copyright_agent.json").read_text("utf-8"))
    assert set(_AGENT) <= set(raw)


def test_incomplete_or_missing_dmca_agent_counts_as_none(
    monkeypatch: pytest.MonkeyPatch, agent_file: Path, tmp_path: Path
):
    for override in (
        {"address": None},
        {"phone": "   "},
        {"email": "not-an-email"},
        {"designation": "1234567"},
        {"designation": "DMCA-12"},
        {"name": 7},
    ):
        agent_file.write_text(json.dumps({**_AGENT, **override}), encoding="utf-8")
        assert client.get("/api/features").json()["copyright_agent"] is None, override
    monkeypatch.setattr(features, "COPYRIGHT_AGENT_PATH", tmp_path / "missing.json")
    assert client.get("/api/features").json()["copyright_agent"] is None


def test_registered_dmca_agent_is_published_and_does_not_enable_studio_publish(
    monkeypatch: pytest.MonkeyPatch, agent_file: Path
):
    monkeypatch.delenv("ENABLE_MAP_STUDIO", raising=False)
    agent_file.write_text(
        json.dumps({**_AGENT, "email": " copyright@example.com "}), encoding="utf-8"
    )
    assert client.get("/api/features").json() == {
        "map_studio": True,
        "map_studio_publish": False,
        "aero_theme": False,
        "copyright_agent": _AGENT,
    }
