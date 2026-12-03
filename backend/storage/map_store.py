"""Storage abstraction for loading 4-layer Map Packs (local disk and Supabase/Object Storage)."""

import json
import os
import re
from functools import lru_cache
from pathlib import Path
from typing import Protocol

from domain.ids import DEFAULT_MAP_ID as DEFAULT_MAP_ID
from domain.map_pack import MapManifest, NodeLayer

_MAP_ID_PATTERN = re.compile(r"^[a-z0-9_-]+$")
_ALLOWED_ART_MIME_TYPES: dict[str, str] = {
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".webp": "image/webp",
}


class MapNotFoundError(FileNotFoundError):
    """Raised when a requested map pack or asset does not exist."""


class InvalidMapAssetError(ValueError):
    """Raised when a map ID or asset path violates path/extension safety rules."""


class MapStore(Protocol):
    """Storage-agnostic interface for reading map manifests, layers, and art assets."""

    def list_manifests(self) -> list[MapManifest]: ...

    def get_manifest(self, map_id: str) -> MapManifest: ...

    def get_nodes(self, map_id: str) -> NodeLayer: ...

    def get_geometry_bytes(self, map_id: str) -> bytes: ...

    def get_style_bytes(self, map_id: str) -> bytes: ...

    def get_openings_bytes(self, map_id: str) -> bytes: ...

    def get_art_asset(self, map_id: str, asset_path: str) -> tuple[bytes, str]: ...


def _default_maps_dir() -> Path:
    env_dir = os.getenv("MAPS_DIR")
    if env_dir:
        return Path(env_dir).resolve()
    backend_dir = Path(__file__).resolve().parents[1]
    for candidate in (backend_dir / "maps", backend_dir.parent / "maps"):
        if candidate.is_dir():
            return candidate.resolve()
    return (backend_dir.parent / "maps").resolve()


def _validate_map_id(map_id: str) -> str:
    if not _MAP_ID_PATTERN.match(map_id):
        raise InvalidMapAssetError(f"Invalid map id '{map_id}'.")
    return map_id


class LocalFileMapStore:
    """Loads map packs from `<maps_dir>/<map_id>/` with in-memory caching for metadata."""

    def __init__(self, maps_dir: Path | None = None) -> None:
        self._maps_dir = (maps_dir or _default_maps_dir()).resolve()
        self._manifest_cache: dict[str, MapManifest] = {}
        self._nodes_cache: dict[str, NodeLayer] = {}

    def _map_dir(self, map_id: str) -> Path:
        safe_id = _validate_map_id(map_id)
        map_dir = (self._maps_dir / safe_id).resolve()
        if not map_dir.is_relative_to(self._maps_dir) or not (map_dir / "manifest.json").is_file():
            raise MapNotFoundError(f"Map pack '{map_id}' not found.")
        return map_dir

    def _read_layer_file(self, map_dir: Path, rel_path: str) -> Path:
        target = (map_dir / rel_path).resolve()
        if not target.is_relative_to(map_dir):
            raise InvalidMapAssetError(f"Invalid layer path '{rel_path}'.")
        if not target.is_file():
            raise MapNotFoundError(f"Layer file '{rel_path}' not found.")
        return target

    def list_manifests(self) -> list[MapManifest]:
        if not self._maps_dir.is_dir():
            return []
        manifests: list[MapManifest] = []
        for entry in sorted(self._maps_dir.iterdir()):
            if (
                entry.is_dir()
                and _MAP_ID_PATTERN.match(entry.name)
                and (entry / "manifest.json").is_file()
            ):
                manifests.append(self.get_manifest(entry.name))
        return manifests

    def get_manifest(self, map_id: str) -> MapManifest:
        cached = self._manifest_cache.get(map_id)
        if cached is not None:
            return cached
        map_dir = self._map_dir(map_id)
        raw = (map_dir / "manifest.json").read_text(encoding="utf-8")
        manifest = MapManifest.model_validate_json(raw)
        self._manifest_cache[map_id] = manifest
        return manifest

    def get_nodes(self, map_id: str) -> NodeLayer:
        cached = self._nodes_cache.get(map_id)
        if cached is not None:
            return cached
        manifest = self.get_manifest(map_id)
        map_dir = self._map_dir(map_id)
        nodes_file = self._read_layer_file(map_dir, manifest.layers.nodes)
        nodes = NodeLayer.model_validate_json(nodes_file.read_text(encoding="utf-8"))
        self._nodes_cache[map_id] = nodes
        return nodes

    def get_geometry_bytes(self, map_id: str) -> bytes:
        manifest = self.get_manifest(map_id)
        map_dir = self._map_dir(map_id)
        return self._read_layer_file(map_dir, manifest.layers.geometry).read_bytes()

    def get_style_bytes(self, map_id: str) -> bytes:
        manifest = self.get_manifest(map_id)
        map_dir = self._map_dir(map_id)
        return self._read_layer_file(map_dir, manifest.layers.style).read_bytes()

    def get_openings_bytes(self, map_id: str) -> bytes:
        manifest = self.get_manifest(map_id)
        if not manifest.layers.openings:
            return json.dumps({"openings": []}).encode("utf-8")
        map_dir = self._map_dir(map_id)
        return self._read_layer_file(map_dir, manifest.layers.openings).read_bytes()

    def get_art_asset(self, map_id: str, asset_path: str) -> tuple[bytes, str]:
        map_dir = self._map_dir(map_id)
        art_root = (map_dir / "art").resolve()
        rel = asset_path.lstrip("/")
        if rel.startswith("art/"):
            rel = rel[4:]
        if not rel or "\\" in rel:
            raise InvalidMapAssetError(f"Invalid art asset path '{asset_path}'.")
        target = (art_root / rel).resolve()
        if not target.is_relative_to(art_root):
            raise InvalidMapAssetError(f"Art path escapes art directory: '{asset_path}'.")
        suffix = target.suffix.lower()
        mime = _ALLOWED_ART_MIME_TYPES.get(suffix)
        if not mime:
            raise InvalidMapAssetError(f"Unsupported art asset extension '{suffix}'.")
        if not target.is_file():
            raise MapNotFoundError(f"Art asset '{asset_path}' not found.")
        return target.read_bytes(), mime


@lru_cache(maxsize=1)
def get_map_store() -> MapStore:
    """Return the singleton MapStore selected by `MAP_STORE_BACKEND` (`auto`, `local`, `supabase`)."""
    backend = os.getenv("MAP_STORE_BACKEND", "auto").strip().lower()
    local = LocalFileMapStore()
    if backend == "local":
        return local

    from storage.supabase_http import is_persistence_enabled

    if backend == "supabase" or (backend == "auto" and is_persistence_enabled()):
        from storage.supabase_map_store import SupabaseMapStore

        return SupabaseMapStore(fallback=local)
    return local
