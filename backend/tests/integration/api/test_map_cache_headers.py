"""`/api/maps/*` caching: the manifest revalidates, versioned layer and art URLs are immutable.

A map pack change must show on the next page load, and an unchanged pack must cost the
browser no layer or art bodies (#586). Every resource of a pack carries the pack's version
as `?v=`; only a request naming the current version may be cached for good.
"""

import shutil
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import pytest
from engine.topology.registry import clear_topology_cache
from fastapi.testclient import TestClient
from main import app
from storage import map_store as map_store_mod
from storage.map_store import LocalFileMapStore
from tests.integration.security.helpers import alice_headers

client = TestClient(app)
REPO_MAPS = Path(__file__).resolve().parents[4] / "maps"
IMMUTABLE = "public, max-age=31536000, immutable"
REVALIDATE = "public, no-cache"


@pytest.fixture()
def copied_store(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """A store over a copy of the bundled maps, so a test may change a pack on disk."""
    maps_dir = tmp_path / "maps"
    shutil.copytree(REPO_MAPS / "europe_1901", maps_dir / "europe_1901")
    store = LocalFileMapStore(maps_dir=maps_dir, custom_dir=tmp_path / "custom_maps")
    import api.maps as maps_api

    monkeypatch.setattr(map_store_mod, "get_map_store", lambda: store)
    monkeypatch.setattr(maps_api, "get_map_store", lambda: store)
    clear_topology_cache()
    yield store, maps_dir / "europe_1901"
    clear_topology_cache()


def _version_of(url: str) -> str | None:
    values = parse_qs(urlsplit(url).query).get("v")
    return values[0] if values else None


def _manifest_urls(manifest: dict) -> list[str]:
    layers = manifest["layers"]
    urls = [layers["nodes"], layers["geometry"], layers["style"], layers["openings"]]
    arts = [layers["art"]] + [skin["art"] for skin in manifest.get("skins", [])]
    urls += [ref["asset"] for art in arts for ref in art.values() if ref]
    return urls


def test_manifest_revalidates_and_names_one_version_for_every_resource(copied_store):
    res = client.get("/api/maps/europe_1901")
    assert res.status_code == 200
    assert res.headers["cache-control"] == REVALIDATE
    assert res.headers["etag"]

    urls = _manifest_urls(res.json())
    versions = {_version_of(url) for url in urls}
    assert len(versions) == 1 and None not in versions, urls

    again = client.get("/api/maps/europe_1901", headers={"If-None-Match": res.headers["etag"]})
    assert again.status_code == 304


def test_current_version_is_immutable_and_anything_else_revalidates(copied_store):
    manifest = client.get("/api/maps/europe_1901").json()
    version = _version_of(manifest["layers"]["geometry"])

    for url in _manifest_urls(manifest):
        res = client.get(url)
        assert res.status_code == 200, url
        assert res.headers["cache-control"] == IMMUTABLE, url

    # A flag is drawn from `style.json`, so the client adds the pack version itself.
    flag = client.get(f"/api/maps/europe_1901/art/flags/france.svg?v={version}")
    assert flag.headers["cache-control"] == IMMUTABLE

    unversioned = client.get("/api/maps/europe_1901/geometry")
    assert unversioned.headers["cache-control"] == REVALIDATE
    stale = client.get("/api/maps/europe_1901/geometry?v=not-the-version")
    assert stale.status_code == 200
    assert stale.headers["cache-control"] == REVALIDATE
    assert stale.content == unversioned.content

    revalidated = client.get(
        "/api/maps/europe_1901/geometry", headers={"If-None-Match": unversioned.headers["etag"]}
    )
    assert revalidated.status_code == 304


def test_changing_a_pack_changes_its_version_and_manifest(copied_store):
    _, pack_dir = copied_store
    before = client.get("/api/maps/europe_1901")
    old_version = _version_of(before.json()["layers"]["geometry"])

    art = pack_dir / "art" / "background.svg"
    art.write_text(art.read_text(encoding="utf-8") + "\n<!-- redrawn -->\n", encoding="utf-8")

    after = client.get("/api/maps/europe_1901", headers={"If-None-Match": before.headers["etag"]})
    assert after.status_code == 200
    new_version = _version_of(after.json()["layers"]["geometry"])
    assert new_version != old_version

    # The old URL still answers, but may no longer be cached for good.
    old_art = client.get(f"/api/maps/europe_1901/art/background.svg?v={old_version}")
    assert old_art.headers["cache-control"] == REVALIDATE
    assert b"redrawn" in old_art.content


def test_a_draft_map_is_never_cached(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("ENABLE_MAP_STUDIO", "true")
    store = LocalFileMapStore(maps_dir=REPO_MAPS, custom_dir=tmp_path / "custom_maps")
    import api.maps as maps_api
    import api.studio as studio_api

    monkeypatch.setattr(map_store_mod, "get_map_store", lambda: store)
    monkeypatch.setattr(maps_api, "get_map_store", lambda: store)
    monkeypatch.setattr(studio_api, "get_map_store", lambda: store)
    from tests.integration.api.test_studio_maps import _sample_studio_bundle

    bundle = _sample_studio_bundle("draft_cache")
    assert client.post("/api/studio/maps", json=bundle, headers=alice_headers()).status_code == 201

    manifest = client.get("/api/maps/draft_cache", headers=alice_headers())
    assert manifest.headers["cache-control"] == "private, no-store"
    layer = client.get(manifest.json()["layers"]["geometry"], headers=alice_headers())
    assert layer.status_code == 200
    assert layer.headers["cache-control"] == "private, no-store"
