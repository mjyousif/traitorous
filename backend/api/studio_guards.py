"""Ownership, rules-lock, and update validation guards for Map Creator Studio routes."""

from domain.map_pack import (
    GeometryLayer,
    MapArtLayers,
    MapManifest,
    NodeLayer,
    StyleLayer,
)
from domain.map_rules_hash import compute_map_rules_hash
from domain.studio import MapPackMeta, StudioMapBundle
from fastapi import HTTPException, status
from security.auth import AuthUser
from security.map_access import handle_map_store_error
from services.map_validator import validate_map_pack
from storage.map_store import InvalidMapAssetError, MapNotFoundError, MapStore
from storage.map_usage import has_multiplayer_games
from storage.supabase_http import SupabaseUnavailable

ART_SLOTS: tuple[str, ...] = tuple(MapArtLayers.model_fields)


def load_studio_layers(
    store: MapStore, map_id: str
) -> tuple[MapManifest, NodeLayer, GeometryLayer, StyleLayer]:
    """Load the four validated layers of a map pack, translating store errors to HTTP errors."""
    try:
        manifest = store.get_manifest(map_id)
        nodes = store.get_nodes(map_id)
        geometry = GeometryLayer.model_validate_json(store.get_geometry_bytes(map_id))
        style = StyleLayer.model_validate_json(store.get_style_bytes(map_id))
    except (MapNotFoundError, InvalidMapAssetError) as ex:
        raise handle_map_store_error(ex) from ex
    return manifest, nodes, geometry, style


def require_map_usage(fn, *args):
    """Call a map-usage query helper, failing closed with 503 if Supabase is unreachable."""
    try:
        return fn(*args)
    except SupabaseUnavailable as ex:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to verify existing matches for this map. Try again shortly.",
        ) from ex


def with_lock_state(meta: MapPackMeta, map_id: str, current_user: AuthUser | None) -> MapPackMeta:
    """Populate `rules_locked` only for the non-bundled map's owning author."""
    is_owner = bool(
        current_user
        and not meta.is_bundled
        and meta.author_id
        and meta.author_id == current_user.user_id
    )
    if not is_owner:
        return meta
    locked = require_map_usage(has_multiplayer_games, map_id)
    return meta.model_copy(update={"rules_locked": locked})


def collect_studio_live_svgs(store: MapStore, map_id: str, manifest: MapManifest) -> dict[str, str]:
    art_svgs: dict[str, str] = {}
    for slot in ART_SLOTS:
        ref = getattr(manifest.layers.art, slot)
        if ref is None or ref.kind != "svg":
            continue
        try:
            raw, _ = store.get_art_asset(map_id, ref.asset)
            art_svgs[slot] = raw.decode("utf-8", errors="replace")
        except (MapNotFoundError, InvalidMapAssetError):
            continue
    return art_svgs


def enforce_update_guards(
    store: MapStore,
    map_id: str,
    existing_meta: MapPackMeta,
    bundle: StudioMapBundle,
) -> bool:
    """Guard `PUT /api/studio/maps/{map_id}` against breaking live matches.

    Returns whether the map's rules are locked (at least one `PUBLIC`/`PRIVATE` match exists).
    Rejects rule/node changes with 409 when locked, and rejects invalid packs with 422 when
    already published so cosmetic edits can never corrupt a live map.
    """
    locked = require_map_usage(has_multiplayer_games, map_id)
    if locked:
        prev_hash = compute_map_rules_hash(store.get_manifest(map_id), store.get_nodes(map_id))
        next_hash = compute_map_rules_hash(bundle.manifest, bundle.nodes)
        if prev_hash != next_hash:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    "This map has multiplayer matches and its node graph or rules are locked. "
                    "Fork it as a new version (v2) to change nodes or rules."
                ),
                headers={"X-Studio-Error": "RULES_LOCKED"},
            )
    if existing_meta.is_public:
        art_svgs = collect_studio_live_svgs(store, map_id, bundle.manifest)
        report = validate_map_pack(
            bundle.manifest, bundle.nodes, bundle.geometry, bundle.style, art_svgs=art_svgs
        )
        if not report.valid:
            first_msg = report.errors[0].message if report.errors else "Validation failed."
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=f"Published map update failed validation: {first_msg}",
            )
    return locked


def enforce_delete_guard(map_id: str) -> None:
    """Reject deleting a custom map while any `PUBLIC`/`PRIVATE` match references it."""
    if require_map_usage(has_multiplayer_games, map_id):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "This map has multiplayer matches and cannot be deleted. "
                "Unpublish it to hide it from new lobbies."
            ),
            headers={"X-Studio-Error": "MAP_IN_USE"},
        )
