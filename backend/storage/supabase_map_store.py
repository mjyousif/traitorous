"""Supabase Postgres JSONB + Object Storage (Supabase Storage / GCS) MapStore."""

import json
import os
import time
from datetime import datetime, timezone
from typing import Any
from urllib.parse import quote

import httpx
from domain.map_pack import (
    GeometryLayer,
    MapManifest,
    NodeLayer,
    OpeningsLayer,
    StyleLayer,
)
from domain.studio import MapPackMeta, StudioMapSummary
from storage.map_store import (
    InvalidMapAssetError,
    LocalFileMapStore,
    MapNotFoundError,
    _validate_map_id,
    sanitize_art_rel_path,
)
from storage.map_store_codec import (
    MANIFEST_SELECT,
    STUDIO_SUMMARY_SELECT,
    manifest_from_row,
    meta_from_row,
    summary_from_pack,
    summary_from_row,
)
from storage.supabase_http import get_headers, get_supabase_url
from telemetry import record_supabase_query

_DEFAULT_CACHE_TTL_SECONDS = 300.0


def _cache_ttl_seconds() -> float:
    raw = os.getenv("MAP_CACHE_TTL_SECONDS", "").strip()
    if not raw:
        return _DEFAULT_CACHE_TTL_SECONDS
    try:
        return max(0.0, float(raw))
    except ValueError:
        return _DEFAULT_CACHE_TTL_SECONDS


def _elapsed_ms(start: float) -> float:
    return (time.perf_counter() - start) * 1000.0


class SupabaseMapStore:
    """Reads and manages Map Packs in `public.map_packs` JSONB + `map-assets` Storage."""

    def __init__(
        self,
        *,
        fallback: LocalFileMapStore | None = None,
        client: httpx.Client | None = None,
        ttl_seconds: float | None = None,
        assets_base_url: str | None = None,
    ) -> None:
        self._fallback = fallback
        self._client = client or httpx.Client(
            timeout=10.0,
            limits=httpx.Limits(max_keepalive_connections=8, max_connections=16),
        )
        self._owns_client = client is None
        self._ttl = _cache_ttl_seconds() if ttl_seconds is None else max(0.0, ttl_seconds)
        self._assets_base_url = (
            (
                assets_base_url
                if assets_base_url is not None
                else os.getenv("MAP_ASSETS_BASE_URL", "")
            )
            .strip()
            .rstrip("/")
        )
        self._manifests_list_cache: tuple[float, list[MapManifest]] | None = None
        self._manifest_cache: dict[str, tuple[float, MapManifest]] = {}
        self._nodes_cache: dict[str, tuple[float, NodeLayer]] = {}
        self._bytes_cache: dict[tuple[str, str], tuple[float, bytes]] = {}
        self._art_cache: dict[tuple[str, str], tuple[float, bytes, str]] = {}
        self._meta_cache: dict[str, tuple[float, MapPackMeta]] = {}

    def close(self) -> None:
        if self._owns_client:
            self._client.close()

    def invalidate_cache(self, map_id: str | None = None) -> None:
        self._manifests_list_cache = None
        if map_id is None:
            self._manifest_cache.clear()
            self._nodes_cache.clear()
            self._bytes_cache.clear()
            self._art_cache.clear()
            self._meta_cache.clear()
            return
        self._manifest_cache.pop(map_id, None)
        self._nodes_cache.pop(map_id, None)
        self._meta_cache.pop(map_id, None)
        for key in [k for k in self._bytes_cache if k[0] == map_id]:
            del self._bytes_cache[key]
        for key in [k for k in self._art_cache if k[0] == map_id]:
            del self._art_cache[key]

    def _is_fresh(self, ts: float) -> bool:
        return self._ttl > 0 and (time.monotonic() - ts) < self._ttl

    def _rest_get(self, operation: str, path_and_query: str) -> list[dict[str, Any]]:
        url = f"{get_supabase_url()}/rest/v1/{path_and_query}"
        start, status_code = time.perf_counter(), 0
        try:
            resp = self._client.get(url, headers=get_headers())
            status_code = resp.status_code
            if status_code != 200:
                record_supabase_query(operation, "error", status_code, _elapsed_ms(start))
                raise RuntimeError(f"PostgREST HTTP {status_code}: {resp.text}")
            rows = resp.json()
            if not isinstance(rows, list):
                record_supabase_query(operation, "error", status_code, _elapsed_ms(start))
                raise RuntimeError(f"Unexpected PostgREST payload: {rows!r}")
            record_supabase_query(operation, "ok", status_code, _elapsed_ms(start))
            return rows
        except Exception:
            if status_code == 0:
                record_supabase_query(operation, "error", 0, _elapsed_ms(start))
            raise

    def is_bundled(self, map_id: str) -> bool:
        safe_id = _validate_map_id(map_id)
        return bool(self._fallback is not None and self._fallback.is_bundled(safe_id))

    def get_pack_meta(self, map_id: str) -> MapPackMeta:
        safe_id = _validate_map_id(map_id)
        cached = self._meta_cache.get(safe_id)
        if cached and self._is_fresh(cached[0]):
            return cached[1]
        bundled = self.is_bundled(safe_id)
        try:
            rows = self._rest_get(
                "map_packs_meta",
                f"map_packs?id=eq.{quote(safe_id, safe='')}&select=author_id,is_public,updated_at",
            )
            if rows:
                meta = meta_from_row(rows[0], is_bundled=bundled)
                self._meta_cache[safe_id] = (time.monotonic(), meta)
                return meta
        except Exception:
            if self._fallback is None:
                raise
        if self._fallback is not None:
            return self._fallback.get_pack_meta(safe_id)
        raise MapNotFoundError(f"Map pack '{map_id}' not found.")

    def list_manifests(self) -> list[MapManifest]:
        if self._manifests_list_cache and self._is_fresh(self._manifests_list_cache[0]):
            return list(self._manifests_list_cache[1])

        by_id: dict[str, MapManifest] = {}
        try:
            rows = self._rest_get(
                "map_packs_list",
                f"map_packs?select={MANIFEST_SELECT}&is_public=eq.true&order=id.asc",
            )
            now = time.monotonic()
            for row in rows:
                manifest = manifest_from_row(row)
                by_id[manifest.id] = manifest
                self._manifest_cache[manifest.id] = (now, manifest)
        except Exception:
            if self._fallback is None:
                raise

        if self._fallback is not None:
            for local_manifest in self._fallback.list_manifests():
                by_id.setdefault(local_manifest.id, local_manifest)

        manifests = [by_id[k] for k in sorted(by_id)]
        self._manifests_list_cache = (time.monotonic(), manifests)
        return list(manifests)

    def list_studio_packs(
        self, author_id: str | None = None
    ) -> tuple[list[StudioMapSummary], list[StudioMapSummary]]:
        my_by_id: dict[str, StudioMapSummary] = {}
        tpl_by_id: dict[str, StudioMapSummary] = {}
        try:
            public_rows = self._rest_get(
                "map_packs_studio_public",
                f"map_packs?select={STUDIO_SUMMARY_SELECT}&is_public=eq.true&order=id.asc",
            )
            for row in public_rows:
                mid = str(row["id"])
                bundled = self.is_bundled(mid)
                summary = summary_from_row(row, is_bundled=bundled)
                if not bundled and author_id and summary.author_id == author_id:
                    my_by_id[mid] = summary
                else:
                    tpl_by_id[mid] = summary

            if author_id:
                own_rows = self._rest_get(
                    "map_packs_studio_mine",
                    f"map_packs?select={STUDIO_SUMMARY_SELECT}&author_id=eq.{quote(author_id, safe='')}&order=updated_at.desc",
                )
                for row in own_rows:
                    mid = str(row["id"])
                    bundled = self.is_bundled(mid)
                    summary = summary_from_row(row, is_bundled=bundled)
                    if not bundled:
                        my_by_id[mid] = summary
                        tpl_by_id.pop(mid, None)
        except Exception:
            if self._fallback is None:
                raise

        if self._fallback is not None:
            fb_mine, fb_tpls = self._fallback.list_studio_packs(author_id)
            for s in fb_mine:
                my_by_id.setdefault(s.id, s)
            for s in fb_tpls:
                if s.id not in my_by_id:
                    tpl_by_id.setdefault(s.id, s)

        return (
            sorted(my_by_id.values(), key=lambda s: s.updated_at or "", reverse=True),
            sorted(tpl_by_id.values(), key=lambda s: s.id),
        )

    def get_manifest(self, map_id: str) -> MapManifest:
        safe_id = _validate_map_id(map_id)
        cached = self._manifest_cache.get(safe_id)
        if cached and self._is_fresh(cached[0]):
            return cached[1]
        try:
            rows = self._rest_get(
                "map_packs_manifest",
                f"map_packs?id=eq.{quote(safe_id, safe='')}&select={MANIFEST_SELECT}",
            )
            if rows:
                manifest = manifest_from_row(rows[0])
                self._manifest_cache[safe_id] = (time.monotonic(), manifest)
                return manifest
        except Exception:
            if self._fallback is None:
                raise
        if self._fallback is not None:
            return self._fallback.get_manifest(safe_id)
        raise MapNotFoundError(f"Map pack '{map_id}' not found.")

    def get_nodes(self, map_id: str) -> NodeLayer:
        safe_id = _validate_map_id(map_id)
        cached = self._nodes_cache.get(safe_id)
        if cached and self._is_fresh(cached[0]):
            return cached[1]
        try:
            rows = self._rest_get(
                "map_packs_nodes",
                f"map_packs?id=eq.{quote(safe_id, safe='')}&select=nodes",
            )
            if rows and rows[0].get("nodes") is not None:
                nodes = NodeLayer.model_validate(rows[0]["nodes"])
                self._nodes_cache[safe_id] = (time.monotonic(), nodes)
                return nodes
        except Exception:
            if self._fallback is None:
                raise
        if self._fallback is not None:
            return self._fallback.get_nodes(safe_id)
        raise MapNotFoundError(f"Map pack '{map_id}' nodes not found.")

    def _get_json_layer_bytes(self, map_id: str, column: str, operation: str) -> bytes:
        safe_id = _validate_map_id(map_id)
        cache_key = (safe_id, column)
        cached = self._bytes_cache.get(cache_key)
        if cached and self._is_fresh(cached[0]):
            return cached[1]
        try:
            rows = self._rest_get(
                operation,
                f"map_packs?id=eq.{quote(safe_id, safe='')}&select={column}",
            )
            if rows and rows[0].get(column) is not None:
                payload = json.dumps(rows[0][column], separators=(",", ":")).encode("utf-8")
                self._bytes_cache[cache_key] = (time.monotonic(), payload)
                return payload
        except Exception:
            if self._fallback is None:
                raise
        if self._fallback is not None:
            if column == "geometry":
                return self._fallback.get_geometry_bytes(safe_id)
            if column == "style":
                return self._fallback.get_style_bytes(safe_id)
            if column == "openings":
                return self._fallback.get_openings_bytes(safe_id)
        raise MapNotFoundError(f"Map pack '{map_id}' layer '{column}' not found.")

    def get_geometry_bytes(self, map_id: str) -> bytes:
        return self._get_json_layer_bytes(map_id, "geometry", "map_packs_geometry")

    def get_style_bytes(self, map_id: str) -> bytes:
        return self._get_json_layer_bytes(map_id, "style", "map_packs_style")

    def get_openings_bytes(self, map_id: str) -> bytes:
        return self._get_json_layer_bytes(map_id, "openings", "map_packs_openings")

    def get_art_asset(self, map_id: str, asset_path: str) -> tuple[bytes, str]:
        safe_id = _validate_map_id(map_id)
        rel, mime = sanitize_art_rel_path(asset_path)
        cache_key = (safe_id, rel)
        cached = self._art_cache.get(cache_key)
        if cached and self._is_fresh(cached[0]):
            return cached[1], cached[2]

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
                self._art_cache[cache_key] = (time.monotonic(), data, mime)
                return data, mime
            record_supabase_query("map_assets_get", "error", status_code, _elapsed_ms(start))
        except Exception:
            record_supabase_query("map_assets_get", "error", 0, _elapsed_ms(start))
            if self._fallback is None:
                raise

        if self._fallback is not None:
            return self._fallback.get_art_asset(safe_id, rel)
        raise MapNotFoundError(f"Art asset '{asset_path}' for map '{map_id}' not found.")

    def upsert_map_pack(
        self,
        manifest: MapManifest,
        nodes: NodeLayer,
        geometry: GeometryLayer,
        style: StyleLayer,
        openings: OpeningsLayer | None = None,
        *,
        author_id: str | None = None,
        is_public: bool = True,
    ) -> str:
        """Validate and upsert a full 4-layer Map Pack into `public.map_packs`."""
        _validate_map_id(manifest.id)
        sc_count = sum(1 for p in nodes.provinces.values() if p.is_supply_center)
        has_openings = bool(openings and openings.openings)
        updated_at = datetime.now(timezone.utc).isoformat()
        row = {
            "id": manifest.id,
            "schema_version": manifest.schema_version,
            "version": manifest.version,
            "name": manifest.name,
            "author_id": author_id,
            "is_public": is_public,
            "view_box": manifest.view_box.model_dump(by_alias=True),
            "victory_centers": manifest.victory_centers,
            "start_season": manifest.start_season,
            "start_year": manifest.start_year,
            "power_count": len(nodes.powers),
            "sc_count": sc_count,
            "art_manifest": manifest.layers.art.model_dump(by_alias=True, exclude_none=True),
            "has_openings": has_openings,
            # The map's looks: production draws them from here, so the row must carry them.
            "skins": [skin.model_dump(by_alias=True, exclude_none=True) for skin in manifest.skins],
            "default_skin": manifest.default_skin,
            "nodes": nodes.model_dump(by_alias=True),
            "geometry": geometry.model_dump(by_alias=True, exclude_none=True),
            "style": style.model_dump(by_alias=True, exclude_none=True),
            "openings": (openings or OpeningsLayer()).model_dump(by_alias=True, exclude_none=True),
            "updated_at": updated_at,
        }
        url = f"{get_supabase_url()}/rest/v1/map_packs?on_conflict=id"
        headers = {**get_headers(), "Prefer": "resolution=merge-duplicates,return=minimal"}
        resp = self._client.post(url, headers=headers, json=row)
        if resp.status_code not in (200, 201, 204):
            raise RuntimeError(f"map_packs upsert HTTP {resp.status_code}: {resp.text}")
        self.invalidate_cache(manifest.id)
        return updated_at

    def save_map_pack(
        self,
        manifest: MapManifest,
        nodes: NodeLayer,
        geometry: GeometryLayer,
        style: StyleLayer,
        openings: OpeningsLayer | None = None,
        *,
        author_id: str | None = None,
        is_public: bool = False,
    ) -> MapPackMeta:
        if self.is_bundled(manifest.id):
            raise InvalidMapAssetError(f"Bundled map '{manifest.id}' cannot be modified.")
        updated_at = self.upsert_map_pack(
            manifest,
            nodes,
            geometry,
            style,
            openings,
            author_id=author_id,
            is_public=is_public,
        )
        return MapPackMeta(
            author_id=author_id, is_public=is_public, is_bundled=False, updated_at=updated_at
        )

    def set_map_pack_public(self, map_id: str, is_public: bool) -> MapPackMeta:
        safe_id = _validate_map_id(map_id)
        if self.is_bundled(safe_id):
            raise InvalidMapAssetError(f"Bundled map '{safe_id}' visibility cannot be changed.")
        updated_at = datetime.now(timezone.utc).isoformat()
        url = f"{get_supabase_url()}/rest/v1/map_packs?id=eq.{quote(safe_id, safe='')}"
        headers = {**get_headers(), "Prefer": "return=representation"}
        resp = self._client.patch(
            url,
            headers=headers,
            json={"is_public": is_public, "updated_at": updated_at},
        )
        if resp.status_code not in (200, 204):
            raise RuntimeError(f"map_packs patch HTTP {resp.status_code}: {resp.text}")
        self.invalidate_cache(safe_id)
        rows = resp.json() if resp.content else []
        if isinstance(rows, list) and rows:
            return meta_from_row(rows[0], is_bundled=False)
        return self.get_pack_meta(safe_id)

    def delete_map_pack(self, map_id: str) -> None:
        safe_id = _validate_map_id(map_id)
        if self.is_bundled(safe_id):
            raise InvalidMapAssetError(f"Bundled map '{safe_id}' cannot be deleted.")
        url = f"{get_supabase_url()}/rest/v1/map_packs?id=eq.{quote(safe_id, safe='')}"
        resp = self._client.delete(url, headers=get_headers())
        if resp.status_code not in (200, 204):
            raise RuntimeError(f"map_packs delete HTTP {resp.status_code}: {resp.text}")
        self.invalidate_cache(safe_id)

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
        self._art_cache.pop((safe_id, rel), None)


__all__ = ["SupabaseMapStore", "summary_from_pack"]
