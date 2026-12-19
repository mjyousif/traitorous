"""Read-only HTTP API serving 4-layer Map Pack resources (`/api/maps/*`).

Caching (#586): the manifest is revalidated on every load (`no-cache` + `ETag`), and lists
each layer and art URL with the pack's version as `?v=`. A request naming the current
version may be cached for good; any other request revalidates. A changed pack so shows on
the next page load, and an unchanged one costs the browser one small `304`. Drafts are never
cached.
"""

import hashlib
import json
from collections.abc import Callable

from domain.map_pack import ArtLayerRef, MapArtLayers, MapLayerRefs, MapManifest
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import ValidationError
from security.auth import AuthUser, get_current_user
from storage.map_store import InvalidMapAssetError, MapNotFoundError, MapStore, get_map_store

router = APIRouter(prefix="/api/maps", tags=["maps"])

_IMMUTABLE_CACHE_HEADERS = {"Cache-Control": "public, max-age=31536000, immutable"}
_REVALIDATE_CACHE_HEADERS = {"Cache-Control": "public, no-cache"}
_PRIVATE_CACHE_HEADERS = {"Cache-Control": "private, no-store"}
_JSON = "application/json"


def _versioned(url: str, version: str | None) -> str:
    return f"{url}?v={version}" if version else url


def _art_url(map_id: str, ref: ArtLayerRef | None, version: str | None) -> ArtLayerRef | None:
    if ref is None:
        return None
    if ref.asset.startswith(("http://", "https://", "//")):
        # Inline SVGs are injected into the DOM and must never load from external origins.
        if ref.kind == "image" and ref.asset.startswith("https://"):
            return ref
        return None
    rel = ref.asset.lstrip("/")
    if rel.startswith("api/"):
        return None
    if rel.startswith("art/"):
        rel = rel[4:]
    return ref.model_copy(update={"asset": _versioned(f"/api/maps/{map_id}/art/{rel}", version)})


def _resolve_art_layers(map_id: str, art: MapArtLayers, version: str | None) -> MapArtLayers:
    # Every slot (defs, background, overlay, foreground), so a new slot is never served raw.
    return MapArtLayers(
        **{
            slot: _art_url(map_id, getattr(art, slot), version)
            for slot in MapArtLayers.model_fields
        }
    )


def _extract_style_flags(store: MapStore, map_id: str) -> dict[str, ArtLayerRef]:
    """Read per-power flag refs from `style.json` so the manifest can advertise them."""
    try:
        raw = json.loads(store.get_style_bytes(map_id))
    except (MapNotFoundError, InvalidMapAssetError, json.JSONDecodeError):
        return {}
    powers = raw.get("powers")
    if not isinstance(powers, dict):
        return {}
    flags: dict[str, ArtLayerRef] = {}
    for power_id, entry in powers.items():
        if isinstance(entry, dict) and isinstance(entry.get("flag"), dict):
            try:
                flags[power_id] = ArtLayerRef.model_validate(entry["flag"])
            except ValidationError:
                continue
    return flags


def _resolve_manifest_urls(
    manifest: MapManifest,
    version: str | None = None,
    style_flags: dict[str, ArtLayerRef] | None = None,
) -> MapManifest:
    """Point the pack's layer and art paths at `/api/maps/*`, tagged `?v=<version>` if given."""
    mid = manifest.id
    resolved_art = _resolve_art_layers(mid, manifest.layers.art, version)
    resolved_skins = [
        skin.model_copy(update={"art": _resolve_art_layers(mid, skin.art, version)})
        for skin in manifest.skins
    ]
    raw_flags = style_flags if style_flags is not None else manifest.layers.flags
    resolved_flags = {
        power_id: resolved
        for power_id, ref in raw_flags.items()
        if (resolved := _art_url(mid, ref, version)) is not None
    }
    resolved_layers = MapLayerRefs(
        nodes=_versioned(f"/api/maps/{mid}/nodes", version),
        geometry=_versioned(f"/api/maps/{mid}/geometry", version),
        style=_versioned(f"/api/maps/{mid}/style", version),
        openings=_versioned(f"/api/maps/{mid}/openings", version)
        if manifest.layers.openings
        else None,
        art=resolved_art,
        flags=resolved_flags,
    )
    return manifest.model_copy(update={"layers": resolved_layers, "skins": resolved_skins})


def _handle_store_error(ex: Exception) -> HTTPException:
    if isinstance(ex, MapNotFoundError):
        return HTTPException(status_code=404, detail=str(ex))
    if isinstance(ex, InvalidMapAssetError):
        return HTTPException(status_code=400, detail=str(ex))
    raise ex


def _require_map_read_access(store: MapStore, map_id: str, current_user: AuthUser | None) -> bool:
    """Ensure draft maps are readable only by their author; returns `is_public`."""
    try:
        meta = store.get_pack_meta(map_id)
    except (MapNotFoundError, InvalidMapAssetError) as ex:
        raise _handle_store_error(ex) from ex
    if not meta.is_public:
        if not current_user or not meta.author_id or current_user.user_id != meta.author_id:
            raise HTTPException(status_code=404, detail=f"Map pack '{map_id}' not found.")
    return meta.is_public


def _resource_cache_headers(request: Request, version: str, is_public: bool) -> dict[str, str]:
    if not is_public:
        return _PRIVATE_CACHE_HEADERS
    if request.query_params.get("v") == version:
        return _IMMUTABLE_CACHE_HEADERS
    return _REVALIDATE_CACHE_HEADERS


def _etag_response(
    request: Request, payload: bytes, media_type: str, cache_headers: dict[str, str]
) -> Response:
    etag = f'"{hashlib.sha256(payload).hexdigest()[:24]}"'
    headers = {**cache_headers, "ETag": etag}
    inm = request.headers.get("if-none-match", "")
    if inm:
        candidates = {tag.strip() for tag in inm.split(",")}
        if etag in candidates or "*" in candidates:
            return Response(status_code=304, headers=headers)
    return Response(content=payload, media_type=media_type, headers=headers)


def _serve_resource(
    request: Request,
    map_id: str,
    is_public: bool,
    read: Callable[[MapStore], tuple[bytes, str]],
) -> Response:
    store = get_map_store()
    try:
        payload, media_type = read(store)
        version = store.get_pack_version(map_id)
    except (MapNotFoundError, InvalidMapAssetError) as ex:
        raise _handle_store_error(ex) from ex
    headers = _resource_cache_headers(request, version, is_public)
    return _etag_response(request, payload, media_type, headers)


def _readable(map_id: str, current_user: AuthUser | None) -> bool:
    return _require_map_read_access(get_map_store(), map_id, current_user)


@router.get("")
def list_maps():
    store = get_map_store()
    return [_resolve_manifest_urls(m).model_dump(by_alias=True) for m in store.list_manifests()]


@router.get("/{map_id}")
def get_map_manifest(
    map_id: str,
    request: Request,
    current_user: AuthUser | None = Depends(get_current_user),
):
    store = get_map_store()
    is_public = _require_map_read_access(store, map_id, current_user)
    try:
        manifest = store.get_manifest(map_id)
        version = store.get_pack_version(map_id)
        style_flags = _extract_style_flags(store, map_id)
    except (MapNotFoundError, InvalidMapAssetError) as ex:
        raise _handle_store_error(ex) from ex
    payload = json.dumps(
        _resolve_manifest_urls(manifest, version, style_flags).model_dump(by_alias=True),
        separators=(",", ":"),
    ).encode("utf-8")
    # Never cached for good: it is how a browser learns that the pack's version moved.
    headers = _REVALIDATE_CACHE_HEADERS if is_public else _PRIVATE_CACHE_HEADERS
    return _etag_response(request, payload, _JSON, headers)


def _nodes_payload(store: MapStore, map_id: str) -> tuple[bytes, str]:
    nodes = store.get_nodes(map_id)
    return json.dumps(nodes.model_dump(by_alias=True), separators=(",", ":")).encode("utf-8"), _JSON


@router.get("/{map_id}/nodes")
def get_map_nodes(
    map_id: str,
    request: Request,
    current_user: AuthUser | None = Depends(get_current_user),
):
    is_public = _readable(map_id, current_user)
    return _serve_resource(request, map_id, is_public, lambda s: _nodes_payload(s, map_id))


@router.get("/{map_id}/geometry")
def get_map_geometry(
    map_id: str,
    request: Request,
    current_user: AuthUser | None = Depends(get_current_user),
):
    is_public = _readable(map_id, current_user)
    return _serve_resource(
        request, map_id, is_public, lambda s: (s.get_geometry_bytes(map_id), _JSON)
    )


@router.get("/{map_id}/style")
def get_map_style(
    map_id: str,
    request: Request,
    current_user: AuthUser | None = Depends(get_current_user),
):
    is_public = _readable(map_id, current_user)
    return _serve_resource(request, map_id, is_public, lambda s: (s.get_style_bytes(map_id), _JSON))


@router.get("/{map_id}/openings")
def get_map_openings(
    map_id: str,
    request: Request,
    current_user: AuthUser | None = Depends(get_current_user),
):
    is_public = _readable(map_id, current_user)
    return _serve_resource(
        request, map_id, is_public, lambda s: (s.get_openings_bytes(map_id), _JSON)
    )


@router.get("/{map_id}/art/{asset_path:path}")
def get_map_art(
    map_id: str,
    asset_path: str,
    request: Request,
    current_user: AuthUser | None = Depends(get_current_user),
):
    is_public = _readable(map_id, current_user)
    return _serve_resource(
        request, map_id, is_public, lambda s: s.get_art_asset(map_id, asset_path)
    )
