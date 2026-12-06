"""Map art in the `map-assets` Storage bucket: reading it for `/api/maps/*/art` and uploading it.

Mixed into `SupabaseMapStore`, whose client, caches and pack version it uses.
"""

import logging
import time
from datetime import datetime, timezone
from urllib.parse import quote

import httpx
from storage.map_pack_cache import PackCache
from storage.map_store import (
    InvalidMapAssetError,
    LocalFileMapStore,
    MapNotFoundError,
    _validate_map_id,
    sanitize_art_rel_path,
)
from storage.supabase_http import get_headers, get_supabase_url
from telemetry import record_supabase_query

logger = logging.getLogger(__name__)


def _elapsed_ms(start: float) -> float:
    return (time.perf_counter() - start) * 1000.0


class SupabaseMapAssetsMixin:
    """Art reads and uploads for `SupabaseMapStore`."""

    # Provided by `SupabaseMapStore`.
    _client: httpx.Client
    _assets_base_url: str
    _art_cache: PackCache[tuple[bytes, str]]
    _fallback: LocalFileMapStore | None

    def _pack_version(self, safe_id: str) -> str | None: ...

    def is_bundled(self, map_id: str) -> bool: ...

    def invalidate_cache(self, map_id: str | None = None) -> None: ...

    def get_art_asset(self, map_id: str, asset_path: str) -> tuple[bytes, str]:
        safe_id = _validate_map_id(map_id)
        rel, mime = sanitize_art_rel_path(asset_path)
        cache_key = (safe_id, rel)
        version = self._pack_version(safe_id)
        cached = self._art_cache.get(cache_key, version)
        if cached is not None:
            return cached

        encoded_path = "/".join(quote(seg, safe="") for seg in rel.split("/"))
        if self._assets_base_url:
            url = f"{self._assets_base_url}/{safe_id}/{encoded_path}"
            headers: dict[str, str] = {}
        else:
            url = f"{get_supabase_url()}/storage/v1/object/map-assets/{safe_id}/{encoded_path}"
            headers = {
                "apikey": get_headers()["apikey"],
                "Authorization": get_headers()["Authorization"],
            }

        start, status_code = time.perf_counter(), 0
        try:
            resp = self._client.get(url, headers=headers)
            status_code = resp.status_code
            if status_code == 200:
                record_supabase_query("map_assets_get", "ok", status_code, _elapsed_ms(start))
                data = resp.content
                self._art_cache.put(cache_key, version, (data, mime))
                return data, mime
            record_supabase_query("map_assets_get", "error", status_code, _elapsed_ms(start))
        except Exception:
            record_supabase_query("map_assets_get", "error", 0, _elapsed_ms(start))
            if self._fallback is None:
                raise

        if self._fallback is not None:
            return self._fallback.get_art_asset(safe_id, rel)
        raise MapNotFoundError(f"Art asset '{asset_path}' for map '{map_id}' not found.")

    def upload_art_asset(self, map_id: str, asset_path: str, content: bytes) -> None:
        """Upload one art or flag file to Supabase Storage `map-assets` bucket."""
        safe_id = _validate_map_id(map_id)
        if self.is_bundled(safe_id):
            raise InvalidMapAssetError(f"Bundled map '{safe_id}' cannot be modified.")
        rel, mime = sanitize_art_rel_path(asset_path)
        encoded_path = "/".join(quote(seg, safe="") for seg in rel.split("/"))
        url = f"{get_supabase_url()}/storage/v1/object/map-assets/{safe_id}/{encoded_path}"
        headers = {
            "apikey": get_headers()["apikey"],
            "Authorization": get_headers()["Authorization"],
            "Content-Type": mime,
            "x-upsert": "true",
            "Cache-Control": "public, max-age=3600",
        }
        resp = self._client.post(url, headers=headers, content=content)
        if resp.status_code not in (200, 201):
            raise RuntimeError(f"Storage upload HTTP {resp.status_code}: {resp.text}")
        self._touch_pack(safe_id)
        self.invalidate_cache(safe_id)

    def _touch_pack(self, safe_id: str) -> None:
        """Move the pack's version, so every instance and browser picks up the new art.

        Art lives in Storage, apart from the `map_packs` row, so an upload alone would leave
        the version (`updated_at`) where it was. A pack with no row yet (the seed uploads art
        before it upserts the row) matches nothing; the upsert then sets the version itself.
        """
        url = f"{get_supabase_url()}/rest/v1/map_packs?id=eq.{quote(safe_id, safe='')}"
        headers = {**get_headers(), "Prefer": "return=minimal"}
        updated_at = datetime.now(timezone.utc).isoformat()
        try:
            resp = self._client.patch(url, headers=headers, json={"updated_at": updated_at})
            if resp.status_code not in (200, 204):
                logger.warning("map_packs touch HTTP %s for %s", resp.status_code, safe_id)
        except httpx.HTTPError as ex:
            logger.warning("map_packs touch failed for %s: %s", safe_id, ex)
