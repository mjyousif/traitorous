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
    MapArtLayers,
    MapLayerRefs,
    MapManifest,
    MapViewBox,
    NodeLayer,
    OpeningsLayer,
    StyleLayer,
)
from storage.map_store import (
    _ALLOWED_ART_MIME_TYPES,
    InvalidMapAssetError,
    LocalFileMapStore,
    MapNotFoundError,
    _validate_map_id,
)
from storage.supabase_http import get_headers, get_supabase_url
from telemetry import record_supabase_query

_DEFAULT_CACHE_TTL_SECONDS = 300.0
_MANIFEST_SELECT = (
    "id,schema_version,version,name,view_box,victory_centers,"
    "start_season,start_year,art_manifest,has_openings"
)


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


def _sanitize_art_rel_path(asset_path: str) -> tuple[str, str]:
    rel = asset_path.lstrip("/")
    if rel.startswith("art/"):
        rel = rel[4:]
    if not rel or "\\" in rel or ".." in rel.split("/"):
        raise InvalidMapAssetError(f"Invalid art asset path '{asset_path}'.")
    dot_idx = rel.rfind(".")
    suffix = rel[dot_idx:].lower() if dot_idx != -1 else ""
    mime = _ALLOWED_ART_MIME_TYPES.get(suffix)
    if not mime:
        raise InvalidMapAssetError(f"Unsupported art asset extension '{suffix}'.")
    return rel, mime


def _manifest_from_row(row: dict[str, Any]) -> MapManifest:
    art_raw = row.get("art_manifest") or {}
    art = MapArtLayers.model_validate(art_raw if isinstance(art_raw, dict) else {})
    layers = MapLayerRefs(
        nodes="nodes.json",
        geometry="geometry.json",
        style="style.json",
        openings="openings.json" if row.get("has_openings") else None,
        art=art,
    )
    return MapManifest(
        schema_version=int(row.get("schema_version") or 1),
        id=str(row["id"]),
        version=str(row.get("version") or "1.0.0"),
        name=str(row["name"]),
        view_box=MapViewBox.model_validate(row["view_box"]),
        victory_centers=int(row.get("victory_centers") or 18),
        start_season=str(row.get("start_season") or "Spring"),
        start_year=int(row.get("start_year") or 1901),
        layers=layers,
    )


class SupabaseMapStore:
    """Reads Map Packs from `public.map_packs` JSONB + `map-assets` Object Storage."""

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
            return
        self._manifest_cache.pop(map_id, None)
        self._nodes_cache.pop(map_id, None)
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

    def list_manifests(self) -> list[MapManifest]:
        if self._manifests_list_cache and self._is_fresh(self._manifests_list_cache[0]):
            return list(self._manifests_list_cache[1])

        by_id: dict[str, MapManifest] = {}
        try:
            rows = self._rest_get(
                "map_packs_list",
                f"map_packs?select={_MANIFEST_SELECT}&is_public=eq.true&order=id.asc",
            )
            now = time.monotonic()
            for row in rows:
                manifest = _manifest_from_row(row)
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

    def get_manifest(self, map_id: str) -> MapManifest:
        safe_id = _validate_map_id(map_id)
        cached = self._manifest_cache.get(safe_id)
        if cached and self._is_fresh(cached[0]):
            return cached[1]
        try:
            rows = self._rest_get(
                "map_packs_manifest",
                f"map_packs?id=eq.{quote(safe_id, safe='')}&select={_MANIFEST_SELECT}",
            )
            if rows:
                manifest = _manifest_from_row(rows[0])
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
        rel, mime = _sanitize_art_rel_path(asset_path)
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
    ) -> None:
        """Validate and upsert a full 4-layer Map Pack into `public.map_packs`."""
        _validate_map_id(manifest.id)
        sc_count = sum(1 for p in nodes.provinces.values() if p.is_supply_center)
        has_openings = bool(openings and openings.openings)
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
            "nodes": nodes.model_dump(by_alias=True),
            "geometry": geometry.model_dump(by_alias=True, exclude_none=True),
            "style": style.model_dump(by_alias=True, exclude_none=True),
            "openings": (openings or OpeningsLayer()).model_dump(by_alias=True, exclude_none=True),
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
        url = f"{get_supabase_url()}/rest/v1/map_packs?on_conflict=id"
        headers = {**get_headers(), "Prefer": "resolution=merge-duplicates,return=minimal"}
        resp = self._client.post(url, headers=headers, json=row)
        if resp.status_code not in (200, 201, 204):
            raise RuntimeError(f"map_packs upsert HTTP {resp.status_code}: {resp.text}")
        self.invalidate_cache(manifest.id)

    def upload_art_asset(self, map_id: str, asset_path: str, content: bytes) -> None:
        """Upload one art or flag file to Supabase Storage `map-assets` bucket."""
        safe_id = _validate_map_id(map_id)
        rel, mime = _sanitize_art_rel_path(asset_path)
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
