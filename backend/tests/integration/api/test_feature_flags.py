"""Integration tests for runtime feature flags (`GET /api/features` & `/api/studio/maps/*` gate)."""

import pytest
from fastapi.testclient import TestClient
from main import app
from tests.integration.security.helpers import alice_headers

client = TestClient(app)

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
    assert res.json() == {"map_studio": False}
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
    assert feat_res.json() == {"map_studio": False}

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
    assert feat_res.json() == {"map_studio": True}

    studio_res = client.get("/api/studio/maps", headers=alice_headers())
    assert studio_res.status_code == 200
    assert "templates" in studio_res.json()


def test_public_maps_remain_available_when_studio_disabled(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("ENABLE_MAP_STUDIO", "false")
    res = client.get("/api/maps")
    assert res.status_code == 200
    map_ids = {m["id"] for m in res.json()}
    assert {"europe_1901", "ancient_greece"}.issubset(map_ids)
