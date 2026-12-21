"""`SupabaseMapStore` keeps a pack's layers and art until the pack changes (#586).

A pack's `map_packs.updated_at` is its version. The small metadata read that carries it is
re-checked every TTL; the layers and art are read again only when it has moved, so an
unchanged pack costs one Supabase read per layer per instance, not one every five minutes.
"""

import json
import os
from collections import Counter
from unittest.mock import MagicMock, patch

import httpx
from storage.supabase_map_store import SupabaseMapStore

ENV = {"SUPABASE_URL": "https://proj.supabase.co", "SUPABASE_KEY": "test_key"}


class FakeSupabase:
    """Answers PostgREST and Storage reads by URL, counting each kind of read."""

    def __init__(self) -> None:
        self.updated_at = "2026-12-01T00:00:00+00:00"
        self.geometry = {"provinces": {}, "impassableShapes": []}
        self.art = b"<svg>v1</svg>"
        self.reads: Counter[str] = Counter()
        self.client = MagicMock(spec=httpx.Client)
        self.client.get.side_effect = self._get
        self.client.post.return_value = httpx.Response(200)
        self.client.patch.return_value = httpx.Response(204)

    def _get(self, url: str, headers=None) -> httpx.Response:
        if "/storage/v1/object/" in url:
            self.reads["art"] += 1
            return httpx.Response(200, content=self.art)
        if "select=author_id,is_public,updated_at" in url:
            self.reads["meta"] += 1
            return httpx.Response(
                200, json=[{"author_id": None, "is_public": True, "updated_at": self.updated_at}]
            )
        if "select=geometry" in url:
            self.reads["geometry"] += 1
            return httpx.Response(200, json=[{"geometry": self.geometry}])
        raise AssertionError(f"unexpected read {url}")


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def _store(fake: FakeSupabase, clock: Clock) -> SupabaseMapStore:
    return SupabaseMapStore(client=fake.client, ttl_seconds=300.0, assets_base_url="")


def test_an_unchanged_pack_is_read_once_even_after_the_ttl():
    fake, clock = FakeSupabase(), Clock()
    store = _store(fake, clock)
    with patch.dict(os.environ, ENV), patch("time.monotonic", clock):
        store.get_geometry_bytes("mini_sea")
        store.get_art_asset("mini_sea", "art/background.svg")
        clock.now += 3600  # an hour later: the metadata is re-checked, the layers are not
        store.get_geometry_bytes("mini_sea")
        store.get_art_asset("mini_sea", "art/background.svg")

    assert fake.reads["geometry"] == 1
    assert fake.reads["art"] == 1
    assert fake.reads["meta"] == 2


def test_a_changed_pack_is_read_again_once_its_version_moves():
    fake, clock = FakeSupabase(), Clock()
    store = _store(fake, clock)
    with patch.dict(os.environ, ENV), patch("time.monotonic", clock):
        assert store.get_art_asset("mini_sea", "art/background.svg")[0] == b"<svg>v1</svg>"
        first = store.get_pack_version("mini_sea")

        fake.updated_at = "2026-12-02T00:00:00+00:00"
        fake.art = b"<svg>v2</svg>"
        fake.geometry = {"provinces": {"AAA": {}}, "impassableShapes": []}
        clock.now += 301

        assert store.get_art_asset("mini_sea", "art/background.svg")[0] == b"<svg>v2</svg>"
        assert "AAA" in json.loads(store.get_geometry_bytes("mini_sea"))["provinces"]
        assert store.get_pack_version("mini_sea") != first


def test_uploading_art_moves_the_pack_version():
    fake, clock = FakeSupabase(), Clock()
    store = _store(fake, clock)
    with patch.dict(os.environ, ENV), patch("time.monotonic", clock):
        store.get_art_asset("mini_sea", "art/background.svg")
        store.upload_art_asset("mini_sea", "art/background.svg", b"<svg>v2</svg>")

    fake.client.patch.assert_called_once()
    call = fake.client.patch.call_args
    assert call.args[0] == "https://proj.supabase.co/rest/v1/map_packs?id=eq.mini_sea"
    assert set(call.kwargs["json"]) == {"updated_at"}

    # The upload drops this instance's copies, so the next read sees the new art.
    fake.art = b"<svg>v2</svg>"
    with patch.dict(os.environ, ENV), patch("time.monotonic", clock):
        assert store.get_art_asset("mini_sea", "art/background.svg")[0] == b"<svg>v2</svg>"
    assert fake.reads["meta"] == 2


def test_a_zero_ttl_still_turns_caching_off():
    fake, clock = FakeSupabase(), Clock()
    store = SupabaseMapStore(client=fake.client, ttl_seconds=0.0, assets_base_url="")
    with patch.dict(os.environ, ENV), patch("time.monotonic", clock):
        store.get_geometry_bytes("mini_sea")
        store.get_geometry_bytes("mini_sea")
    assert fake.reads["geometry"] == 2


def test_map_store_http_client_sets_keepalive_expiry():
    from storage.supabase_http import SUPABASE_KEEPALIVE_EXPIRY_SECONDS

    store = SupabaseMapStore(ttl_seconds=300.0, assets_base_url="")
    try:
        pool = store._client._transport._pool  # type: ignore[attr-defined]
        assert SUPABASE_KEEPALIVE_EXPIRY_SECONDS >= 150.0
        assert pool._keepalive_expiry == SUPABASE_KEEPALIVE_EXPIRY_SECONDS
    finally:
        store.close()
