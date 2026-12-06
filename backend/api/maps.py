"""Read-only HTTP API serving 4-layer Map Pack resources (`/api/maps/*`)."""

import hashlib
import json

from domain.map_pack import ArtLayerRef, MapArtLayers, MapLayerRefs, MapManifest
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from security.auth import AuthUser, get_current_user
from storage.map_store import InvalidMapAssetError, MapNotFoundError, MapStore, get_map_store

router = APIRouter(prefix="/api/maps", tags=["maps"])

_IMMUTABLE_CACHE_HEADERS = {"Cache-Control": "public, max-age=3600"}
_PRIVATE_CACHE_HEADERS = {"Cache-Control": "private, no-store"}


def _art_url(map_id: str, ref: ArtLayerRef | None) -> ArtLayerRef | None:
    if ref is None:
        return None
    if ref.asset.startswith(("http://", "https://")):
        return ref
    rel = ref.asset.lstrip("/")
    if rel.startswith("art/"):
        rel = rel[4:]
    return ref.model_copy(update={"asset": f"/api/maps/{map_id}/art/{rel}"})


def _resolve_art_layers(map_id: str, art: MapArtLayers) -> MapArtLayers:
    # Every slot (defs, background, overlay, foreground), so a new slot is never served raw.
    return MapArtLayers(
        **{slot: _art_url(map_id, getattr(art, slot)) for slot in MapArtLayers.model_fields}
    )


def _resolve_manifest_urls(manifest: MapManifest) -> MapManifest:
    mid = manifest.id
    resolved_art = _resolve_art_layers(mid, manifest.layers.art)
    resolved_skins = [
        skin.model_copy(update={"art": _resolve_art_layers(mid, skin.art)})
        for skin in manifest.skins
    ]
    resolved_layers = MapLayerRefs(
        nodes=f"/api/maps/{mid}/nodes",
        geometry=f"/api/maps/{mid}/geometry",
        style=f"/api/maps/{mid}/style",
        openings=f"/api/maps/{mid}/openings" if manifest.layers.openings else None,
        art=resolved_art,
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


def _etag_response(
    request: Request, payload: bytes, media_type: str, *, is_public: bool = True
) -> Response:
    base_headers = _IMMUTABLE_CACHE_HEADERS if is_public else _PRIVATE_CACHE_HEADERS
    etag = f'"{hashlib.sha256(payload).hexdigest()[:24]}"'
    headers = {**base_headers, "ETag": etag}
    inm = request.headers.get("if-none-match", "")
    if inm:
        candidates = {tag.strip() for tag in inm.split(",")}
        if etag in candidates or "*" in candidates:
            return Response(status_code=304, headers=headers)
    return Response(content=payload, media_type=media_type, headers=headers)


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
    except (MapNotFoundError, InvalidMapAssetError) as ex:
        raise _handle_store_error(ex) from ex
    payload = json.dumps(
        _resolve_manifest_urls(manifest).model_dump(by_alias=True),
        separators=(",", ":"),
    ).encode("utf-8")
    return _etag_response(request, payload, "application/json", is_public=is_public)


@router.get("/{map_id}/nodes")
def get_map_nodes(
    map_id: str,
    request: Request,
    current_user: AuthUser | None = Depends(get_current_user),
):
    store = get_map_store()
    is_public = _require_map_read_access(store, map_id, current_user)
    try:
        nodes = store.get_nodes(map_id)
    except (MapNotFoundError, InvalidMapAssetError) as ex:
        raise _handle_store_error(ex) from ex
    payload = json.dumps(nodes.model_dump(by_alias=True), separators=(",", ":")).encode("utf-8")
    return _etag_response(request, payload, "application/json", is_public=is_public)


@router.get("/{map_id}/geometry")
def get_map_geometry(
    map_id: str,
    request: Request,
    current_user: AuthUser | None = Depends(get_current_user),
):
    store = get_map_store()
    is_public = _require_map_read_access(store, map_id, current_user)
    try:
        payload = store.get_geometry_bytes(map_id)
    except (MapNotFoundError, InvalidMapAssetError) as ex:
        raise _handle_store_error(ex) from ex
    return _etag_response(request, payload, "application/json", is_public=is_public)


@router.get("/{map_id}/style")
def get_map_style(
    map_id: str,
    request: Request,
    current_user: AuthUser | None = Depends(get_current_user),
):
    store = get_map_store()
    is_public = _require_map_read_access(store, map_id, current_user)
    try:
        payload = store.get_style_bytes(map_id)
    except (MapNotFoundError, InvalidMapAssetError) as ex:
        raise _handle_store_error(ex) from ex
    return _etag_response(request, payload, "application/json", is_public=is_public)


@router.get("/{map_id}/openings")
def get_map_openings(
    map_id: str,
    request: Request,
    current_user: AuthUser | None = Depends(get_current_user),
):
    store = get_map_store()
    is_public = _require_map_read_access(store, map_id, current_user)
    try:
        payload = store.get_openings_bytes(map_id)
    except (MapNotFoundError, InvalidMapAssetError) as ex:
        raise _handle_store_error(ex) from ex
    return _etag_response(request, payload, "application/json", is_public=is_public)


@router.get("/{map_id}/art/{asset_path:path}")
def get_map_art(
    map_id: str,
    asset_path: str,
    request: Request,
):
    store = get_map_store()
    try:
        meta = store.get_pack_meta(map_id)
        data, mime = store.get_art_asset(map_id, asset_path)
    except (MapNotFoundError, InvalidMapAssetError) as ex:
        raise _handle_store_error(ex) from ex
    return _etag_response(request, data, mime, is_public=meta.is_public)
