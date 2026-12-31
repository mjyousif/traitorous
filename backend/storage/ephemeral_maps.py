"""Bounded in-memory overlay store for unsaved Map Studio playtest drafts.

Allows anyone (including signed-out visitors) to playtest an unsaved Studio draft
in a live sandbox when `ENABLE_MAP_STUDIO` is off, with zero database or disk writes.
Ephemeral packs never appear in `/api/maps` or `/api/studio/maps` listings.

Each owner (`user:<id>` or `ip:<addr>`) can hold at most `MAX_EPHEMERAL_MAPS_PER_OWNER`
entries; creating a new entry only evicts that owner's own oldest entry. When the global
cap (`MAX_EPHEMERAL_MAPS`) is full with other callers' maps, registration refuses with
`EphemeralMapCapacityError` instead of evicting someone else's active playtest.
"""

import hashlib
import time
import uuid
from collections import OrderedDict
from dataclasses import dataclass
from datetime import UTC, datetime

from domain.map_pack import GeometryLayer, MapManifest, NodeLayer, OpeningsLayer, StyleLayer
from domain.studio import MapPackMeta, StudioMapBundle, StudioMapSummary
from storage.map_store import MapNotFoundError, MapStore

EPHEMERAL_MAP_PREFIX = "playtest_"
MAX_EPHEMERAL_MAPS = 64
MAX_GUEST_EPHEMERAL_MAPS = 32
MAX_EPHEMERAL_MAPS_PER_OWNER = 2
EPHEMERAL_TTL_SECONDS = 7200.0
EPHEMERAL_MAX_LIFETIME_SECONDS = 86400.0


class EphemeralMapCapacityError(RuntimeError):
    """Raised when the global ephemeral playtest store is full."""


@dataclass
class _EphemeralEntry:
    manifest: MapManifest
    nodes: NodeLayer
    geometry_bytes: bytes
    style_bytes: bytes
    openings_bytes: bytes
    meta: MapPackMeta
    version: str
    owner_key: str
    expires_at: float
    max_expires_at: float


_EPHEMERAL_MAPS: OrderedDict[str, _EphemeralEntry] = OrderedDict()


def is_ephemeral_map_id(map_id: str) -> bool:
    """True if `map_id` refers to an in-memory Studio playtest draft."""
    return map_id.startswith(EPHEMERAL_MAP_PREFIX)


def _prune_expired(now: float) -> None:
    expired = [mid for mid, entry in _EPHEMERAL_MAPS.items() if entry.expires_at <= now]
    for mid in expired:
        _EPHEMERAL_MAPS.pop(mid, None)


def clear_ephemeral_maps() -> None:
    """Drop all ephemeral playtest maps (used by tests)."""
    _EPHEMERAL_MAPS.clear()


def active_ephemeral_map_ids() -> set[str]:
    """Return all currently live ephemeral map IDs after pruning expired entries."""
    _prune_expired(time.monotonic())
    return set(_EPHEMERAL_MAPS.keys())


def register_ephemeral_map(
    bundle: StudioMapBundle,
    author_id: str | None,
    *,
    owner_key: str | None = None,
) -> str:
    """Store a validated Studio bundle in memory and return its unguessable `playtest_*` ID."""
    now = time.monotonic()
    _prune_expired(now)
    resolved_owner = owner_key or (f"user:{author_id}" if author_id else "guest")

    # Evict only this owner's own oldest entry before checking global capacity.
    owner_ids = [mid for mid, entry in _EPHEMERAL_MAPS.items() if entry.owner_key == resolved_owner]
    while len(owner_ids) >= MAX_EPHEMERAL_MAPS_PER_OWNER:
        oldest_owned = owner_ids.pop(0)
        _EPHEMERAL_MAPS.pop(oldest_owned, None)

    if author_id is None:
        guest_count = sum(1 for entry in _EPHEMERAL_MAPS.values() if entry.meta.author_id is None)
        if guest_count >= MAX_GUEST_EPHEMERAL_MAPS:
            raise EphemeralMapCapacityError(
                "Too many active guest playtests right now. Sign in or try again shortly."
            )

    if len(_EPHEMERAL_MAPS) >= MAX_EPHEMERAL_MAPS:
        raise EphemeralMapCapacityError(
            "Too many active playtest maps right now. Try again shortly."
        )

    map_id = f"{EPHEMERAL_MAP_PREFIX}{uuid.uuid4().hex[:16]}"
    manifest = bundle.manifest.model_copy(update={"id": map_id})
    geometry_bytes = bundle.geometry.model_dump_json(by_alias=True, exclude_none=True).encode(
        "utf-8"
    )
    style_bytes = bundle.style.model_dump_json(by_alias=True, exclude_none=True).encode("utf-8")
    openings = bundle.openings or OpeningsLayer()
    openings_bytes = openings.model_dump_json(by_alias=True, exclude_none=True).encode("utf-8")
    manifest_bytes = manifest.model_dump_json(by_alias=True, exclude_none=True).encode("utf-8")
    nodes_bytes = bundle.nodes.model_dump_json(by_alias=True, exclude_none=True).encode("utf-8")

    digest = hashlib.sha256()
    for part in (manifest_bytes, nodes_bytes, geometry_bytes, style_bytes, openings_bytes):
        digest.update(part)
    version = digest.hexdigest()[:12]

    now_iso = datetime.now(UTC).isoformat()
    meta = MapPackMeta(
        id=map_id,
        is_bundled=False,
        is_public=False,
        author_id=author_id,
        created_at=now_iso,
        updated_at=now_iso,
    )
    _EPHEMERAL_MAPS[map_id] = _EphemeralEntry(
        manifest=manifest,
        nodes=bundle.nodes,
        geometry_bytes=geometry_bytes,
        style_bytes=style_bytes,
        openings_bytes=openings_bytes,
        meta=meta,
        version=version,
        owner_key=resolved_owner,
        expires_at=now + EPHEMERAL_TTL_SECONDS,
        max_expires_at=now + EPHEMERAL_MAX_LIFETIME_SECONDS,
    )
    return map_id


def _get_ephemeral_entry(map_id: str) -> _EphemeralEntry:
    now = time.monotonic()
    _prune_expired(now)
    entry = _EPHEMERAL_MAPS.get(map_id)
    if entry is None:
        raise MapNotFoundError(f"Map pack '{map_id}' not found.")
    # Sliding TTL capped at a hard maximum lifetime so entries cannot be held indefinitely.
    entry.expires_at = min(now + EPHEMERAL_TTL_SECONDS, entry.max_expires_at)
    _EPHEMERAL_MAPS.move_to_end(map_id)
    return entry


class EphemeralOverlayMapStore:
    """Wraps a `MapStore`, serving `playtest_*` IDs from memory without listing or saving them."""

    def __init__(self, base: MapStore) -> None:
        self._base = base

    def list_manifests(self) -> list[MapManifest]:
        return self._base.list_manifests()

    def get_manifest(self, map_id: str) -> MapManifest:
        if is_ephemeral_map_id(map_id):
            return _get_ephemeral_entry(map_id).manifest
        return self._base.get_manifest(map_id)

    def get_nodes(self, map_id: str) -> NodeLayer:
        if is_ephemeral_map_id(map_id):
            return _get_ephemeral_entry(map_id).nodes
        return self._base.get_nodes(map_id)

    def get_geometry_bytes(self, map_id: str) -> bytes:
        if is_ephemeral_map_id(map_id):
            return _get_ephemeral_entry(map_id).geometry_bytes
        return self._base.get_geometry_bytes(map_id)

    def get_style_bytes(self, map_id: str) -> bytes:
        if is_ephemeral_map_id(map_id):
            return _get_ephemeral_entry(map_id).style_bytes
        return self._base.get_style_bytes(map_id)

    def get_openings_bytes(self, map_id: str) -> bytes:
        if is_ephemeral_map_id(map_id):
            return _get_ephemeral_entry(map_id).openings_bytes
        return self._base.get_openings_bytes(map_id)

    def get_art_asset(self, map_id: str, asset_path: str) -> tuple[bytes, str]:
        if is_ephemeral_map_id(map_id):
            raise MapNotFoundError(f"Art asset '{asset_path}' not found for '{map_id}'.")
        return self._base.get_art_asset(map_id, asset_path)

    def is_bundled(self, map_id: str) -> bool:
        if is_ephemeral_map_id(map_id):
            return False
        return self._base.is_bundled(map_id)

    def get_pack_meta(self, map_id: str) -> MapPackMeta:
        if is_ephemeral_map_id(map_id):
            return _get_ephemeral_entry(map_id).meta
        return self._base.get_pack_meta(map_id)

    def get_pack_version(self, map_id: str) -> str:
        if is_ephemeral_map_id(map_id):
            return _get_ephemeral_entry(map_id).version
        return self._base.get_pack_version(map_id)

    def list_studio_packs(
        self, author_id: str | None = None
    ) -> tuple[list[StudioMapSummary], list[StudioMapSummary]]:
        return self._base.list_studio_packs(author_id)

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
        return self._base.save_map_pack(
            manifest,
            nodes,
            geometry,
            style,
            openings,
            author_id=author_id,
            is_public=is_public,
        )

    def upload_art_asset(self, map_id: str, asset_path: str, content: bytes) -> None:
        self._base.upload_art_asset(map_id, asset_path, content)

    def set_map_pack_public(self, map_id: str, is_public: bool) -> MapPackMeta:
        return self._base.set_map_pack_public(map_id, is_public)

    def delete_map_pack(self, map_id: str) -> None:
        self._base.delete_map_pack(map_id)

    def invalidate_cache(self, map_id: str | None = None) -> None:
        self._base.invalidate_cache(map_id)
