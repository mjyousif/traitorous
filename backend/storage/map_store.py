"""Storage abstraction for loading and saving 4-layer Map Packs."""

import hashlib
import json
import os
import re
import shutil
from datetime import UTC, datetime
from functools import lru_cache
from pathlib import Path
from typing import Protocol

from domain.ids import DEFAULT_MAP_ID as DEFAULT_MAP_ID
from domain.map_pack import GeometryLayer, MapManifest, NodeLayer, OpeningsLayer, StyleLayer
from domain.map_skins import check_skins
from domain.studio import MapPackMeta, StudioMapSummary
from storage.map_store_codec import summary_from_pack

MAP_ID_PATTERN = re.compile(r"^[a-z0-9_-]{1,64}$")
ALLOWED_ART_MIME_TYPES: dict[str, str] = {
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".webp": "image/webp",
}
_MAP_ID_PATTERN = MAP_ID_PATTERN
_ALLOWED_ART_MIME_TYPES = ALLOWED_ART_MIME_TYPES


class MapNotFoundError(FileNotFoundError):
    """Raised when a requested map pack or asset does not exist."""


class InvalidMapAssetError(ValueError):
    """Raised when a map ID or asset path violates path/extension safety rules."""


class MapStore(Protocol):
    """Storage-agnostic interface for reading and managing map packs and assets."""

    def list_manifests(self) -> list[MapManifest]: ...

    def get_manifest(self, map_id: str) -> MapManifest: ...

    def get_nodes(self, map_id: str) -> NodeLayer: ...

    def get_geometry_bytes(self, map_id: str) -> bytes: ...

    def get_style_bytes(self, map_id: str) -> bytes: ...

    def get_openings_bytes(self, map_id: str) -> bytes: ...

    def get_art_asset(self, map_id: str, asset_path: str) -> tuple[bytes, str]: ...

    def is_bundled(self, map_id: str) -> bool: ...

    def get_pack_meta(self, map_id: str) -> MapPackMeta: ...

    def get_pack_version(self, map_id: str) -> str:
        """A short URL-safe token that changes whenever any layer or art file of the pack does.

        Every `/api/maps/<id>/*` URL carries it as `?v=`, and only the current one may be
        cached for good, so a changed pack shows on the next page load (#586).
        """
        ...

    def list_studio_packs(
        self, author_id: str | None = None
    ) -> tuple[list[StudioMapSummary], list[StudioMapSummary]]: ...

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
    ) -> MapPackMeta: ...

    def upload_art_asset(self, map_id: str, asset_path: str, content: bytes) -> None: ...

    def set_map_pack_public(self, map_id: str, is_public: bool) -> MapPackMeta: ...

    def delete_map_pack(self, map_id: str) -> None: ...

    def invalidate_cache(self, map_id: str | None = None) -> None: ...


def _default_maps_dir() -> Path:
    env_dir = os.getenv("MAPS_DIR")
    if env_dir:
        return Path(env_dir).resolve()
    backend_dir = Path(__file__).resolve().parents[1]
    for candidate in (backend_dir / "maps", backend_dir.parent / "maps"):
        if candidate.is_dir():
            return candidate.resolve()
    return (backend_dir.parent / "maps").resolve()


def _default_custom_maps_dir() -> Path:
    env_dir = os.getenv("CUSTOM_MAPS_DIR")
    if env_dir:
        return Path(env_dir).resolve()
    backend_dir = Path(__file__).resolve().parents[1]
    return (backend_dir / ".local_maps").resolve()


def _validate_map_id(map_id: str) -> str:
    if not MAP_ID_PATTERN.match(map_id):
        raise InvalidMapAssetError(f"Invalid map id '{map_id}'.")
    return map_id


def sanitize_art_rel_path(asset_path: str) -> tuple[str, str]:
    rel = asset_path.strip().lstrip("/")
    if rel.startswith("art/"):
        rel = rel[4:]
    segments = rel.split("/")
    if not rel or "\\" in rel or "//" in rel or any(seg in ("", ".", "..") for seg in segments):
        raise InvalidMapAssetError(f"Invalid art asset path '{asset_path}'.")
    dot_idx = rel.rfind(".")
    suffix = rel[dot_idx:].lower() if dot_idx != -1 else ""
    mime = ALLOWED_ART_MIME_TYPES.get(suffix)
    if not mime:
        raise InvalidMapAssetError(f"Unsupported art asset extension '{suffix}'.")
    return rel, mime


class LocalFileMapStore:
    """Loads bundled maps from `maps/` and stores user-authored maps in `custom_dir/`."""

    def __init__(self, maps_dir: Path | None = None, custom_dir: Path | None = None) -> None:
        self._maps_dir = (maps_dir or _default_maps_dir()).resolve()
        if custom_dir is not None:
            self._custom_dir = custom_dir.resolve()
        elif maps_dir is not None:
            self._custom_dir = (self._maps_dir / ".studio_custom").resolve()
        else:
            self._custom_dir = _default_custom_maps_dir()
        self._manifest_cache: dict[str, MapManifest] = {}
        self._nodes_cache: dict[str, NodeLayer] = {}

    def invalidate_cache(self, map_id: str | None = None) -> None:
        if map_id is None:
            self._manifest_cache.clear()
            self._nodes_cache.clear()
            return
        self._manifest_cache.pop(map_id, None)
        self._nodes_cache.pop(map_id, None)

    def _bundled_dir(self, safe_id: str) -> Path | None:
        d = (self._maps_dir / safe_id).resolve()
        if d.is_relative_to(self._maps_dir) and (d / "manifest.json").is_file():
            return d
        return None

    def _custom_dir_for(self, safe_id: str) -> Path | None:
        d = (self._custom_dir / safe_id).resolve()
        if d.is_relative_to(self._custom_dir) and (d / "manifest.json").is_file():
            return d
        return None

    def is_bundled(self, map_id: str) -> bool:
        safe_id = _validate_map_id(map_id)
        return self._bundled_dir(safe_id) is not None

    def _map_dir(self, map_id: str) -> Path:
        safe_id = _validate_map_id(map_id)
        found = self._custom_dir_for(safe_id) or self._bundled_dir(safe_id)
        if found is None:
            raise MapNotFoundError(f"Map pack '{map_id}' not found.")
        return found

    def _read_layer_file(self, map_dir: Path, rel_path: str) -> Path:
        target = (map_dir / rel_path).resolve()
        if not target.is_relative_to(map_dir):
            raise InvalidMapAssetError(f"Invalid layer path '{rel_path}'.")
        if not target.is_file():
            raise MapNotFoundError(f"Layer file '{rel_path}' not found.")
        return target

    def get_pack_meta(self, map_id: str) -> MapPackMeta:
        safe_id = _validate_map_id(map_id)
        if self._bundled_dir(safe_id) is not None:
            return MapPackMeta(author_id=None, is_public=True, is_bundled=True, updated_at=None)
        cdir = self._custom_dir_for(safe_id)
        if cdir is None:
            raise MapNotFoundError(f"Map pack '{map_id}' not found.")
        meta_file = cdir / ".meta.json"
        if meta_file.is_file():
            return MapPackMeta.model_validate_json(meta_file.read_text(encoding="utf-8"))
        return MapPackMeta(author_id=None, is_public=True, is_bundled=False, updated_at=None)

    def get_pack_version(self, map_id: str) -> str:
        # Every file's path, size and modification time: a save or upload touches one of them.
        map_dir = self._map_dir(map_id)
        digest = hashlib.sha256()
        for path in sorted(p for p in map_dir.rglob("*") if p.is_file()):
            stat = path.stat()
            rel = path.relative_to(map_dir).as_posix()
            digest.update(f"{rel}:{stat.st_size}:{stat.st_mtime_ns};".encode())
        return digest.hexdigest()[:16]

    def _all_map_ids(self) -> list[str]:
        ids: set[str] = set()
        for root in (self._maps_dir, self._custom_dir):
            if not root.is_dir():
                continue
            for entry in root.iterdir():
                if (
                    entry.is_dir()
                    and _MAP_ID_PATTERN.match(entry.name)
                    and (entry / "manifest.json").is_file()
                ):
                    ids.add(entry.name)
        return sorted(ids)

    def list_manifests(self) -> list[MapManifest]:
        manifests: list[MapManifest] = []
        for mid in self._all_map_ids():
            if self.get_pack_meta(mid).is_public:
                manifests.append(self.get_manifest(mid))
        return manifests

    def list_studio_packs(
        self, author_id: str | None = None
    ) -> tuple[list[StudioMapSummary], list[StudioMapSummary]]:
        my_maps: list[StudioMapSummary] = []
        templates: list[StudioMapSummary] = []
        for mid in self._all_map_ids():
            meta = self.get_pack_meta(mid)
            manifest = self.get_manifest(mid)
            nodes = self.get_nodes(mid)
            summary = summary_from_pack(manifest, nodes, meta)
            if not meta.is_bundled and author_id and meta.author_id == author_id:
                my_maps.append(summary)
            elif meta.is_public:
                templates.append(summary)
        return my_maps, templates

    def get_manifest(self, map_id: str) -> MapManifest:
        cached = self._manifest_cache.get(map_id)
        if cached is not None:
            return cached
        map_dir = self._map_dir(map_id)
        raw = (map_dir / "manifest.json").read_text(encoding="utf-8")
        manifest = MapManifest.model_validate_json(raw)
        if manifest.skins:
            style_file = self._read_layer_file(map_dir, manifest.layers.style)
            style = StyleLayer.model_validate_json(style_file.read_text(encoding="utf-8"))
            try:
                check_skins(manifest, style)
            except ValueError as ex:
                raise InvalidMapAssetError(str(ex)) from ex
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
        rel, mime = sanitize_art_rel_path(asset_path)
        target = (art_root / rel).resolve()
        if not target.is_relative_to(art_root):
            raise InvalidMapAssetError(f"Art path escapes art directory: '{asset_path}'.")
        if not target.is_file():
            raise MapNotFoundError(f"Art asset '{asset_path}' not found.")
        return target.read_bytes(), mime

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
        safe_id = _validate_map_id(manifest.id)
        if self._bundled_dir(safe_id) is not None:
            raise InvalidMapAssetError(f"Bundled map '{safe_id}' cannot be modified.")
        target_dir = (self._custom_dir / safe_id).resolve()
        if not target_dir.is_relative_to(self._custom_dir):
            raise InvalidMapAssetError(f"Invalid map id '{manifest.id}'.")
        target_dir.mkdir(parents=True, exist_ok=True)

        normalized_layers = manifest.layers.model_copy(
            update={
                "nodes": "nodes.json",
                "geometry": "geometry.json",
                "style": "style.json",
                "openings": "openings.json" if openings and openings.openings else None,
            }
        )
        normalized_manifest = manifest.model_copy(update={"layers": normalized_layers})
        meta = MapPackMeta(
            author_id=author_id,
            is_public=is_public,
            is_bundled=False,
            updated_at=datetime.now(UTC).isoformat(),
        )
        (target_dir / "manifest.json").write_text(
            normalized_manifest.model_dump_json(by_alias=True, exclude_none=True, indent=2),
            encoding="utf-8",
        )
        (target_dir / "nodes.json").write_text(
            nodes.model_dump_json(by_alias=True, indent=2),
            encoding="utf-8",
        )
        (target_dir / "geometry.json").write_text(
            geometry.model_dump_json(by_alias=True, exclude_none=True, indent=2),
            encoding="utf-8",
        )
        (target_dir / "style.json").write_text(
            style.model_dump_json(by_alias=True, exclude_none=True, indent=2),
            encoding="utf-8",
        )
        if openings and openings.openings:
            (target_dir / "openings.json").write_text(
                openings.model_dump_json(by_alias=True, exclude_none=True, indent=2),
                encoding="utf-8",
            )
        (target_dir / ".meta.json").write_text(
            meta.model_dump_json(by_alias=True, indent=2),
            encoding="utf-8",
        )
        self.invalidate_cache(safe_id)
        return meta

    def _require_custom_dir(self, map_id: str, bundled_detail: str) -> tuple[str, Path]:
        safe_id = _validate_map_id(map_id)
        if self._bundled_dir(safe_id) is not None:
            raise InvalidMapAssetError(bundled_detail.format(safe_id=safe_id))
        cdir = self._custom_dir_for(safe_id)
        if cdir is None:
            raise MapNotFoundError(f"Map pack '{map_id}' not found.")
        return safe_id, cdir

    def upload_art_asset(self, map_id: str, asset_path: str, content: bytes) -> None:
        _, cdir = self._require_custom_dir(map_id, "Bundled map '{safe_id}' cannot be modified.")
        rel, _ = sanitize_art_rel_path(asset_path)
        art_root = (cdir / "art").resolve()
        target = (art_root / rel).resolve()
        if not target.is_relative_to(art_root):
            raise InvalidMapAssetError(f"Art path escapes art directory: '{asset_path}'.")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(content)

    def set_map_pack_public(self, map_id: str, is_public: bool) -> MapPackMeta:
        safe_id, cdir = self._require_custom_dir(
            map_id, "Bundled map '{safe_id}' visibility cannot be changed."
        )
        current = self.get_pack_meta(safe_id)
        updated = current.model_copy(
            update={"is_public": is_public, "updated_at": datetime.now(UTC).isoformat()}
        )
        (cdir / ".meta.json").write_text(
            updated.model_dump_json(by_alias=True, indent=2),
            encoding="utf-8",
        )
        self.invalidate_cache(safe_id)
        return updated

    def delete_map_pack(self, map_id: str) -> None:
        safe_id, cdir = self._require_custom_dir(
            map_id, "Bundled map '{safe_id}' cannot be deleted."
        )
        shutil.rmtree(cdir)
        self.invalidate_cache(safe_id)


@lru_cache(maxsize=1)
def get_map_store() -> MapStore:
    """Return the singleton MapStore selected by `MAP_STORE_BACKEND` (`auto`, `local`, `supabase`)."""
    from storage.ephemeral_maps import EphemeralOverlayMapStore

    backend = os.getenv("MAP_STORE_BACKEND", "auto").strip().lower()
    local = LocalFileMapStore()
    if backend == "local":
        return EphemeralOverlayMapStore(local)

    from storage.supabase_http import is_persistence_enabled

    if backend == "supabase" or (backend == "auto" and is_persistence_enabled()):
        from storage.supabase_map_store import SupabaseMapStore

        return EphemeralOverlayMapStore(SupabaseMapStore(fallback=local))
    return EphemeralOverlayMapStore(local)
