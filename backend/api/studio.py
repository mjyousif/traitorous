"""Interactive Map & Nation Creator Studio API (`/api/studio/maps/*`)."""

import json

from api.games import sync_lobby_with_db
from api.maps import _handle_store_error
from api.solo_sandbox_helpers import create_or_resume_solo_sandbox
from api.studio_guards import (
    collect_studio_live_svgs,
    enforce_delete_guard,
    enforce_update_guards,
    require_map_usage,
    with_lock_state,
)
from domain.map_pack import (
    ArtLayerRef,
    GeometryLayer,
    MapManifest,
    NodeLayer,
    OpeningsLayer,
    StyleLayer,
)
from domain.requests import GameBootstrapResponse
from domain.studio import (
    MapArtUploadRequest,
    MapArtUploadResponse,
    MapPackMeta,
    MapValidationReport,
    StudioMapBundle,
    StudioMapDetailResponse,
    StudioMapListResponse,
    StudioPublishResponse,
)
from engine.topology.registry import invalidate_topology
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.routing import APIRoute
from features import is_map_art_upload_enabled, is_map_studio_enabled
from security.auth import AuthUser, get_current_user
from security.map_assets import (
    decode_base64_asset,
    sanitize_art_asset_path,
    sanitize_art_bytes,
    sanitize_svg_fragment,
)
from security.passcode import client_address
from services.map_validator import validate_map_pack
from storage.map_store import (
    InvalidMapAssetError,
    MapNotFoundError,
    MapStore,
    _validate_map_id,
    get_map_store,
)
from storage.map_store_codec import summary_from_pack
from storage.map_usage import has_multiplayer_games, map_ids_with_multiplayer_games


class _StudioFeatureRoute(APIRoute):
    """Short-circuits all `/api/studio/maps/*` routes with 404 when Studio is disabled."""

    def get_route_handler(self):
        original_handler = super().get_route_handler()

        async def gated_handler(request: Request):
            if not is_map_studio_enabled():
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Not Found",
                )
            return await original_handler(request)

        return gated_handler


router = APIRouter(
    prefix="/api/studio/maps",
    tags=["Map Creator Studio"],
    route_class=_StudioFeatureRoute,
)


def _require_authenticated_user(current_user: AuthUser | None) -> AuthUser:
    if not current_user or not current_user.user_id or current_user.user_id == "guest":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sign in to create, edit, or publish custom maps.",
        )
    return current_user


def _require_editable_owner(store: MapStore, map_id: str, current_user: AuthUser) -> MapPackMeta:
    try:
        meta = store.get_pack_meta(map_id)
    except (MapNotFoundError, InvalidMapAssetError) as ex:
        raise _handle_store_error(ex) from ex
    if meta.is_bundled:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Bundled map '{map_id}' cannot be modified. Clone it into a new draft instead.",
        )
    if not meta.author_id or meta.author_id != current_user.user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the creator of this custom map can modify it.",
        )
    return meta


def _load_bundle(
    store: MapStore, map_id: str
) -> tuple[MapManifest, NodeLayer, GeometryLayer, StyleLayer, OpeningsLayer]:
    manifest = store.get_manifest(map_id)
    nodes = store.get_nodes(map_id)
    geometry = GeometryLayer.model_validate_json(store.get_geometry_bytes(map_id))
    style = StyleLayer.model_validate_json(store.get_style_bytes(map_id))
    openings = OpeningsLayer.model_validate_json(store.get_openings_bytes(map_id))
    return manifest, nodes, geometry, style, openings


def _with_clean_coast_tags(bundle: StudioMapBundle) -> StudioMapBundle:
    """The bundle with each coast tag's SVG checked and rewritten, as it is stored and served."""
    tags = [
        tag.model_copy(update={"svg": sanitize_svg_fragment(tag.svg)})
        for tag in bundle.style.coast_tags
    ]
    style = bundle.style.model_copy(update={"coast_tags": tags})
    return bundle.model_copy(update={"style": style})


def _normalize_art_ref(ref: ArtLayerRef | None, map_id: str) -> ArtLayerRef | None:
    if ref is None:
        return None
    asset = ref.asset.strip()
    prefix = f"api/maps/{map_id}/art/"
    trimmed = asset.lstrip("/")
    if trimmed.startswith(prefix):
        rel = trimmed[len(prefix) :].split("?", 1)[0]
        return ref.model_copy(update={"asset": f"art/{rel}"})
    return ref


def _normalize_bundle_art_refs(bundle: StudioMapBundle) -> StudioMapBundle:
    mid = bundle.manifest.id
    art = bundle.manifest.layers.art
    norm_art = art.model_copy(
        update={
            slot: _normalize_art_ref(getattr(art, slot), mid)
            for slot in ("defs", "background", "overlay", "foreground")
        }
    )
    norm_flags = {
        pid: norm
        for pid, ref in bundle.manifest.layers.flags.items()
        if (norm := _normalize_art_ref(ref, mid)) is not None
    }
    norm_layers = bundle.manifest.layers.model_copy(update={"art": norm_art, "flags": norm_flags})
    norm_manifest = bundle.manifest.model_copy(update={"layers": norm_layers})
    norm_powers = {
        pid: ps.model_copy(update={"flag": _normalize_art_ref(ps.flag, mid)})
        for pid, ps in bundle.style.powers.items()
    }
    norm_style = bundle.style.model_copy(update={"powers": norm_powers})
    return bundle.model_copy(update={"manifest": norm_manifest, "style": norm_style})


def _validate_art_ref(ref: ArtLayerRef | None, where: str) -> None:
    if ref is None:
        return
    asset = ref.asset.strip()
    if ref.kind == "svg":
        sanitize_art_asset_path(asset, "image/svg+xml")
        return
    if asset.startswith("https://"):
        return
    if asset.startswith(("http://", "//", "data:", "javascript:")) or asset.lstrip("/").startswith(
        "api/"
    ):
        raise InvalidMapAssetError(
            f"Map art reference '{where}' must be a relative art/ path or an https:// image URL."
        )
    lower = asset.lower()
    if lower.endswith(".png"):
        sanitize_art_asset_path(asset, "image/png")
    elif lower.endswith(".webp"):
        sanitize_art_asset_path(asset, "image/webp")
    else:
        raise InvalidMapAssetError(
            f"Map image reference '{where}' must use a .png or .webp extension."
        )


def _validate_bundle_art_refs(bundle: StudioMapBundle) -> None:
    art = bundle.manifest.layers.art
    for slot in ("defs", "background", "overlay", "foreground"):
        _validate_art_ref(getattr(art, slot), f"manifest.layers.art.{slot}")
    for power_id, ref in bundle.manifest.layers.flags.items():
        _validate_art_ref(ref, f"manifest.layers.flags.{power_id}")
    for skin in bundle.manifest.skins:
        for slot in ("defs", "background", "overlay", "foreground"):
            _validate_art_ref(getattr(skin.art, slot), f"manifest.skins.{skin.id}.art.{slot}")
    for power_id, power_style in bundle.style.powers.items():
        _validate_art_ref(power_style.flag, f"style.powers.{power_id}.flag")


@router.get("", response_model=StudioMapListResponse)
def list_studio_maps(current_user: AuthUser | None = Depends(get_current_user)):
    store = get_map_store()
    author_id = current_user.user_id if current_user else None
    my_maps, templates = store.list_studio_packs(author_id)
    if author_id and my_maps:
        locked_ids = require_map_usage(map_ids_with_multiplayer_games, [m.id for m in my_maps])
        my_maps = [m.model_copy(update={"rules_locked": m.id in locked_ids}) for m in my_maps]
    return StudioMapListResponse(my_maps=my_maps, templates=templates)


@router.get("/{map_id}", response_model=StudioMapDetailResponse)
def get_studio_map(
    map_id: str,
    current_user: AuthUser | None = Depends(get_current_user),
):
    store = get_map_store()
    try:
        meta = store.get_pack_meta(map_id)
    except (MapNotFoundError, InvalidMapAssetError) as ex:
        raise _handle_store_error(ex) from ex
    if not meta.is_public:
        if not current_user or not meta.author_id or current_user.user_id != meta.author_id:
            raise HTTPException(status_code=404, detail=f"Map pack '{map_id}' not found.")
    try:
        manifest, nodes, geometry, style, openings = _load_bundle(store, map_id)
    except (MapNotFoundError, InvalidMapAssetError) as ex:
        raise _handle_store_error(ex) from ex
    return StudioMapDetailResponse(
        manifest=manifest,
        nodes=nodes,
        geometry=geometry,
        style=style,
        openings=openings,
        meta=with_lock_state(meta, map_id, current_user),
    )


@router.post("", response_model=StudioMapDetailResponse, status_code=status.HTTP_201_CREATED)
def create_studio_map(
    bundle: StudioMapBundle,
    current_user: AuthUser | None = Depends(get_current_user),
):
    user = _require_authenticated_user(current_user)
    store = get_map_store()
    map_id = bundle.manifest.id
    try:
        _validate_map_id(map_id)
        bundle = _with_clean_coast_tags(bundle)
        bundle = _normalize_bundle_art_refs(bundle)
        _validate_bundle_art_refs(bundle)
    except InvalidMapAssetError as ex:
        raise HTTPException(status_code=400, detail=str(ex)) from ex

    if store.is_bundled(map_id):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Map id '{map_id}' is reserved by a bundled map.",
        )
    try:
        store.get_pack_meta(map_id)
    except MapNotFoundError:
        pass
    else:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"A map with id '{map_id}' already exists.",
        )

    meta = store.save_map_pack(
        bundle.manifest,
        bundle.nodes,
        bundle.geometry,
        bundle.style,
        bundle.openings,
        author_id=user.user_id,
        is_public=False,
    )
    invalidate_topology(map_id)
    return StudioMapDetailResponse(
        manifest=bundle.manifest,
        nodes=bundle.nodes,
        geometry=bundle.geometry,
        style=bundle.style,
        openings=bundle.openings or OpeningsLayer(),
        meta=meta,
    )


@router.put("/{map_id}", response_model=StudioMapDetailResponse)
def update_studio_map(
    map_id: str,
    bundle: StudioMapBundle,
    current_user: AuthUser | None = Depends(get_current_user),
):
    user = _require_authenticated_user(current_user)
    if bundle.manifest.id != map_id:
        raise HTTPException(
            status_code=400,
            detail=f"Payload manifest id '{bundle.manifest.id}' does not match path '{map_id}'.",
        )
    store = get_map_store()
    existing_meta = _require_editable_owner(store, map_id, user)
    try:
        bundle = _with_clean_coast_tags(bundle)
        bundle = _normalize_bundle_art_refs(bundle)
        _validate_bundle_art_refs(bundle)
    except InvalidMapAssetError as ex:
        raise HTTPException(status_code=400, detail=str(ex)) from ex
    locked = enforce_update_guards(store, map_id, existing_meta, bundle)
    try:
        meta = store.save_map_pack(
            bundle.manifest,
            bundle.nodes,
            bundle.geometry,
            bundle.style,
            bundle.openings,
            author_id=user.user_id,
            is_public=existing_meta.is_public,
        )
    except InvalidMapAssetError as ex:
        raise HTTPException(status_code=400, detail=str(ex)) from ex
    invalidate_topology(map_id)
    return StudioMapDetailResponse(
        manifest=bundle.manifest,
        nodes=bundle.nodes,
        geometry=bundle.geometry,
        style=bundle.style,
        openings=bundle.openings or OpeningsLayer(),
        meta=meta.model_copy(update={"rules_locked": locked}),
    )


@router.post("/validate", response_model=MapValidationReport)
def validate_studio_map(bundle: StudioMapBundle):
    return validate_map_pack(bundle.manifest, bundle.nodes, bundle.geometry, bundle.style)


@router.post("/{map_id}/publish", response_model=StudioPublishResponse)
def publish_studio_map(
    map_id: str,
    current_user: AuthUser | None = Depends(get_current_user),
):
    user = _require_authenticated_user(current_user)
    store = get_map_store()
    _require_editable_owner(store, map_id, user)
    manifest = store.get_manifest(map_id)
    nodes = store.get_nodes(map_id)
    geometry = GeometryLayer.model_validate_json(store.get_geometry_bytes(map_id))
    style = StyleLayer.model_validate_json(store.get_style_bytes(map_id))

    art_svgs = collect_studio_live_svgs(store, map_id, manifest)
    report = validate_map_pack(manifest, nodes, geometry, style, art_svgs=art_svgs)
    if not report.valid:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={
                "message": "Map Pack failed validation and cannot be published.",
                "errors": [e.model_dump(by_alias=True) for e in report.errors],
            },
        )
    meta = store.set_map_pack_public(map_id, True)
    invalidate_topology(map_id)
    summary = summary_from_pack(manifest, nodes, meta).model_copy(
        update={"rules_locked": require_map_usage(has_multiplayer_games, map_id)}
    )
    return StudioPublishResponse(summary=summary, report=report)


@router.post("/{map_id}/unpublish", response_model=StudioPublishResponse)
def unpublish_studio_map(
    map_id: str,
    current_user: AuthUser | None = Depends(get_current_user),
):
    user = _require_authenticated_user(current_user)
    store = get_map_store()
    _require_editable_owner(store, map_id, user)
    manifest = store.get_manifest(map_id)
    nodes = store.get_nodes(map_id)
    geometry = GeometryLayer.model_validate_json(store.get_geometry_bytes(map_id))
    style = StyleLayer.model_validate_json(store.get_style_bytes(map_id))
    meta = store.set_map_pack_public(map_id, False)
    invalidate_topology(map_id)
    report = validate_map_pack(manifest, nodes, geometry, style)
    summary = summary_from_pack(manifest, nodes, meta).model_copy(
        update={"rules_locked": require_map_usage(has_multiplayer_games, map_id)}
    )
    return StudioPublishResponse(summary=summary, report=report)


@router.delete("/{map_id}")
def delete_studio_map(
    map_id: str,
    current_user: AuthUser | None = Depends(get_current_user),
):
    user = _require_authenticated_user(current_user)
    store = get_map_store()
    _require_editable_owner(store, map_id, user)
    enforce_delete_guard(map_id)
    store.delete_map_pack(map_id)
    invalidate_topology(map_id)
    return {"status": "deleted", "id": map_id}


@router.post("/{map_id}/assets", response_model=MapArtUploadResponse)
def upload_studio_art_asset(
    map_id: str,
    req: MapArtUploadRequest,
    current_user: AuthUser | None = Depends(get_current_user),
):
    user = _require_authenticated_user(current_user)
    if not is_map_art_upload_enabled():
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Uploading map art is turned off on this server.",
        )
    store = get_map_store()
    _require_editable_owner(store, map_id, user)
    try:
        rel, mime = sanitize_art_asset_path(req.asset_path, req.content_type)
        art_bytes = sanitize_art_bytes(decode_base64_asset(req.content_base64), mime)
        store.upload_art_asset(map_id, rel, art_bytes)
    except InvalidMapAssetError as ex:
        raise HTTPException(status_code=400, detail=str(ex)) from ex
    kind = "svg" if mime == "image/svg+xml" else "image"
    return MapArtUploadResponse(
        asset_path=f"art/{rel}",
        url=f"/api/maps/{map_id}/art/{rel}",
        kind=kind,
    )


@router.post("/{map_id}/playtest", response_model=GameBootstrapResponse)
async def playtest_studio_map(
    map_id: str,
    request: Request,
    current_user: AuthUser | None = Depends(get_current_user),
):
    store = get_map_store()
    try:
        meta = store.get_pack_meta(map_id)
    except (MapNotFoundError, InvalidMapAssetError) as ex:
        raise _handle_store_error(ex) from ex
    if not meta.is_public:
        user = _require_authenticated_user(current_user)
        if not meta.author_id or meta.author_id != user.user_id:
            raise HTTPException(status_code=404, detail=f"Map pack '{map_id}' not found.")

    manifest = store.get_manifest(map_id)
    nodes = store.get_nodes(map_id)
    geometry = GeometryLayer.model_validate_json(store.get_geometry_bytes(map_id))
    style = StyleLayer.model_validate_json(store.get_style_bytes(map_id))
    report = validate_map_pack(manifest, nodes, geometry, style)
    if not report.valid:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=json.loads(
                json.dumps(
                    {
                        "message": "Map Pack must pass validation before playtesting.",
                        "errors": [e.model_dump(by_alias=True) for e in report.errors],
                    }
                )
            ),
        )
    store.invalidate_cache(map_id)
    invalidate_topology(map_id)
    return await create_or_resume_solo_sandbox(
        resume_game_id=None,
        source_game_id=None,
        passcode=None,
        current_user=current_user,
        sync_lobby=sync_lobby_with_db,
        client=client_address(request),
        map_id=map_id,
        force_new=True,
    )
