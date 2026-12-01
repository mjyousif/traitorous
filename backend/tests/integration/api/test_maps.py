"""Integration tests for `/api/maps/*` endpoints."""

from fastapi.testclient import TestClient
from main import app


def test_list_and_fetch_europe_1901_map_pack():
    client = TestClient(app)

    res = client.get("/api/maps")
    assert res.status_code == 200
    manifests = res.json()
    assert any(m["id"] == "europe_1901" for m in manifests)

    manifest_res = client.get("/api/maps/europe_1901")
    assert manifest_res.status_code == 200
    manifest = manifest_res.json()
    assert manifest["layers"]["nodes"] == "/api/maps/europe_1901/nodes"
    assert manifest["layers"]["geometry"] == "/api/maps/europe_1901/geometry"
    assert manifest["layers"]["style"] == "/api/maps/europe_1901/style"
    assert manifest["layers"]["openings"] == "/api/maps/europe_1901/openings"
    assert (
        manifest["layers"]["art"]["background"]["asset"]
        == "/api/maps/europe_1901/art/background.svg"
    )

    nodes_res = client.get(manifest["layers"]["nodes"])
    assert nodes_res.status_code == 200
    nodes = nodes_res.json()
    assert len(nodes["provinces"]) == 76
    assert len(nodes["startingUnits"]) == 22

    geom_res = client.get(manifest["layers"]["geometry"])
    assert geom_res.status_code == 200
    assert "max-age=" in geom_res.headers.get("cache-control", "")
    assert "TUN" in geom_res.json()["provinces"]

    style_res = client.get(manifest["layers"]["style"])
    assert style_res.status_code == 200
    assert "max-age=" in style_res.headers.get("cache-control", "")
    assert style_res.json()["powers"]["ENGLAND"]["fillOpacity"] == 0.65

    openings_res = client.get(manifest["layers"]["openings"])
    assert openings_res.status_code == 200
    assert len(openings_res.json()["openings"]) == 53

    bg_res = client.get(manifest["layers"]["art"]["background"]["asset"])
    assert bg_res.status_code == 200
    assert bg_res.headers["content-type"].startswith("image/svg+xml")

    flag_res = client.get("/api/maps/europe_1901/art/flags/france.svg")
    assert flag_res.status_code == 200
    assert flag_res.headers["content-type"].startswith("image/svg+xml")
    assert "<svg" in flag_res.text


def test_maps_api_error_responses():
    client = TestClient(app)

    assert client.get("/api/maps/missing_map").status_code == 404
    assert client.get("/api/maps/bad$id").status_code == 400
    assert client.get("/api/maps/europe_1901/art/flags/missing.svg").status_code == 404
    assert client.get("/api/maps/europe_1901/art/flags/bad.exe").status_code == 400
