"""Integration tests for runtime feature flags (`GET /api/features` & `/api/studio/maps/*` gate)."""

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


_STUDIO_ENDPOINTS = [
    ("GET", "/api/studio/maps", None),
    ("GET", "/api/studio/maps/europe_1901", None),
    ("POST", "/api/studio/maps", {"not": "a valid bundle"}),
    ("PUT", "/api/studio/maps/custom_test", {}),
    ("POST", "/api/studio/maps/validate", {}),
    ("POST", "/api/studio/maps/custom_test/publish", None),
    ("POST", "/api/studio/maps/custom_test/unpublish", None),
    ("DELETE", "/api/studio/maps/custom_test", None),
    ("POST", "/api/studio/maps/custom_test/assets", {}),
    ("POST", "/api/studio/maps/custom_test/playtest", None),
]


def test_features_defaults_to_disabled_and_is_uncached(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv("ENABLE_MAP_STUDIO", raising=False)
    res = client.get("/api/features")
    assert res.status_code == 200
    assert res.json() == {
        "map_studio": False,
        "map_art_uploads": False,
        "aero_theme": False,
        "copyright_agent": None,
    }
    assert res.headers.get("cache-control") == "no-store"


@pytest.mark.parametrize("raw_value", [None, "", "false", "0", "no", "off", "maybe"])
@pytest.mark.parametrize("method,path,body", _STUDIO_ENDPOINTS)
def test_studio_endpoints_return_404_when_disabled(
    monkeypatch: pytest.MonkeyPatch,
    raw_value: str | None,
    method: str,
    path: str,
    body: dict | None,
):
    if raw_value is None:
        monkeypatch.delenv("ENABLE_MAP_STUDIO", raising=False)
    else:
        monkeypatch.setenv("ENABLE_MAP_STUDIO", raw_value)

    feat_res = client.get("/api/features")
    assert feat_res.status_code == 200
    assert feat_res.json() == {
        "map_studio": False,
        "map_art_uploads": False,
        "aero_theme": False,
        "copyright_agent": None,
    }

    req_kwargs: dict = {"headers": alice_headers()}
    if body is not None:
        req_kwargs["json"] = body
    res = client.request(method, path, **req_kwargs)
    assert res.status_code == 404


@pytest.mark.parametrize("raw_value", ["1", "true", "TRUE", "yes", "on", " True "])
def test_studio_flag_truthy_values_enable_feature_and_routes(
    monkeypatch: pytest.MonkeyPatch, raw_value: str
):
    monkeypatch.setenv("ENABLE_MAP_STUDIO", raw_value)

    feat_res = client.get("/api/features")
    assert feat_res.status_code == 200
    assert feat_res.json() == {
        "map_studio": True,
        "map_art_uploads": True,
        "aero_theme": False,
        "copyright_agent": None,
    }

    studio_res = client.get("/api/studio/maps", headers=alice_headers())
    assert studio_res.status_code == 200
    assert "templates" in studio_res.json()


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
    assert body["map_studio"] is False


def test_public_maps_remain_available_when_studio_disabled(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("ENABLE_MAP_STUDIO", "false")
    res = client.get("/api/maps")
    assert res.status_code == 200
    map_ids = {m["id"] for m in res.json()}
    assert {"europe_1901", "ancient_greece"}.issubset(map_ids)


def _hosted(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("K_SERVICE", "traitorous")
    monkeypatch.setenv("ENABLE_MAP_STUDIO", "true")


_UPLOAD = {
    "assetPath": "background.svg",
    "contentType": "image/svg+xml",
    "contentBase64": "PHN2Zy8+",
}


def _upload_status() -> int:
    """Status of an art upload to a map that does not exist: 403 when uploads are off (checked
    before the map is looked up), otherwise whatever the map lookup answers."""
    res = client.post("/api/studio/maps/custom_test/assets", json=_UPLOAD, headers=alice_headers())
    return res.status_code


def test_repo_agent_file_is_valid_json_with_every_field():
    raw = json.loads(Path(features.__file__).with_name("copyright_agent.json").read_text("utf-8"))
    assert set(_AGENT) <= set(raw)


def test_hosted_studio_works_but_refuses_art_without_a_dmca_agent(monkeypatch: pytest.MonkeyPatch):
    _hosted(monkeypatch)
    assert client.get("/api/features").json() == {
        "map_studio": True,
        "map_art_uploads": False,
        "aero_theme": False,
        "copyright_agent": None,
    }
    assert client.get("/api/studio/maps", headers=alice_headers()).status_code == 200
    res = client.post("/api/studio/maps/custom_test/assets", json=_UPLOAD, headers=alice_headers())
    assert res.status_code == 403
    assert res.json()["detail"] == "Uploading map art is turned off on this server."


def test_hosted_art_stays_off_when_the_agent_file_is_missing(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
):
    _hosted(monkeypatch)
    monkeypatch.setattr(features, "COPYRIGHT_AGENT_PATH", tmp_path / "missing.json")
    assert client.get("/api/features").json()["map_art_uploads"] is False
    assert _upload_status() == 403


@pytest.mark.parametrize(
    "override",
    [
        {"address": None},
        {"phone": "   "},
        {"email": "not-an-email"},
        {"designation": "1234567"},
        {"designation": "DMCA-12"},
        {"name": 7},
    ],
)
def test_hosted_art_stays_off_with_an_incomplete_dmca_agent(
    monkeypatch: pytest.MonkeyPatch, agent_file: Path, override: dict
):
    _hosted(monkeypatch)
    agent_file.write_text(json.dumps({**_AGENT, **override}), encoding="utf-8")
    body = client.get("/api/features").json()
    assert body["map_art_uploads"] is False
    assert body["copyright_agent"] is None
    assert _upload_status() == 403


def test_hosted_art_uploads_open_once_the_dmca_agent_is_registered(
    monkeypatch: pytest.MonkeyPatch, agent_file: Path
):
    _hosted(monkeypatch)
    agent_file.write_text(
        json.dumps({**_AGENT, "email": " copyright@example.com "}), encoding="utf-8"
    )
    assert client.get("/api/features").json() == {
        "map_studio": True,
        "map_art_uploads": True,
        "aero_theme": False,
        "copyright_agent": _AGENT,
    }
    assert _upload_status() != 403


def test_dmca_agent_alone_enables_neither_studio_nor_uploads(
    monkeypatch: pytest.MonkeyPatch, agent_file: Path
):
    monkeypatch.delenv("ENABLE_MAP_STUDIO", raising=False)
    agent_file.write_text(json.dumps(_AGENT), encoding="utf-8")
    assert client.get("/api/features").json() == {
        "map_studio": False,
        "map_art_uploads": False,
        "aero_theme": False,
        "copyright_agent": _AGENT,
    }
