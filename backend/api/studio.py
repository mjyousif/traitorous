"""Interactive Map & Nation Creator Studio API (`/api/studio/maps/*`)."""

import json

from api.games import sync_lobby_with_db
from api.solo_sandbox_helpers import clear_caller_draft_sandboxes, create_or_resume_solo_sandbox
from api.studio_guards import (
    collect_studio_live_svgs,
    enforce_delete_guard,
    enforce_studio_rate_limit,
    enforce_update_guards,
    enforce_user_map_cap,
    load_studio_layers,
    require_map_usage,
    require_studio_bundle_size,
    with_lock_state,
)
from domain.map_pack import (
    ART_SLOTS,
    ArtLayerRef,
    GeometryLayer,
    MapManifest,
    NodeLayer,
    OpeningsLayer,
    StyleLayer,
)
from domain.requests import GameBootstrapResponse
from domain.studio import (
    MapPackMeta,
    MapValidationReport,
    StudioMapBundle,
    StudioMapDetailResponse,
    StudioMapListResponse,
    StudioPublishResponse,
)
from engine.topology.registry import invalidate_topology
from fastapi import APIRouter, Depends, HTTPException, Request, status
from features import is_map_studio_publish_enabled
from security.auth import AuthUser, get_current_user
from security.auth_rate_limit import (
    STUDIO_PLAYTEST_LIMITER,
    STUDIO_VALIDATE_LIMITER,
    STUDIO_WRITE_LIMITER,
)
from security.deps import require_authenticated_user
from security.map_access import (
    handle_map_store_error,
    require_map_read_access,
    scrub_pack_meta,
    scrub_studio_summary,
)
from security.map_assets import sanitize_art_asset_path, sanitize_svg_fragment
from security.passcode import client_address
from services.map_validator import validate_map_pack
from storage.ephemeral_maps import register_ephemeral_map
from storage.map_store import (
    InvalidMapAssetError,
    MapNotFoundError,
    MapStore,
    _validate_map_id,
    get_map_store,
)
from storage.map_store_codec import summary_from_pack
from storage.map_usage import has_multiplayer_games, map_ids_with_multiplayer_games

router = APIRouter(
    prefix="/api/studio/maps",
    tags=["Map Creator Studio"],
)


def _require_studio_write_enabled() -> None:
    if not is_map_studio_publish_enabled():
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                "Saving and publishing custom maps is currently disabled. "
                "You can still edit and playtest drafts in a live sandbox."
            ),
        )


def _require_editable_owner(store: MapStore, map_id: str, current_user: AuthUser) -> MapPackMeta:
    try:
        meta = store.get_pack_meta(map_id)
    except (MapNotFoundError, InvalidMapAssetError) as ex:
        raise handle_map_store_error(ex) from ex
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
    manifest, nodes, geometry, style = load_studio_layers(store, map_id)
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
    """A map saved with its art as a served `/api/maps/<id>/art/` address keeps the stored path."""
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
        update={slot: _normalize_art_ref(getattr(art, slot), mid) for slot in ART_SLOTS}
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
    for slot in ART_SLOTS:
        _validate_art_ref(getattr(art, slot), f"manifest.layers.art.{slot}")
    for power_id, ref in bundle.manifest.layers.flags.items():
        _validate_art_ref(ref, f"manifest.layers.flags.{power_id}")
    for skin in bundle.manifest.skins:
        for slot in ART_SLOTS:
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
    templates = [scrub_studio_summary(t, current_user) for t in templates]
    return StudioMapListResponse(my_maps=my_maps, templates=templates)


@router.get("/{map_id}", response_model=StudioMapDetailResponse)
def get_studio_map(
    map_id: str,
    current_user: AuthUser | None = Depends(get_current_user),
):
    store = get_map_store()
    require_map_read_access(store, map_id, current_user)
    try:
        meta = store.get_pack_meta(map_id)
        manifest, nodes, geometry, style, openings = _load_bundle(store, map_id)
    except (MapNotFoundError, InvalidMapAssetError) as ex:
        raise handle_map_store_error(ex) from ex
    return StudioMapDetailResponse(
        manifest=manifest,
        nodes=nodes,
        geometry=geometry,
        style=style,
        openings=openings,
        meta=scrub_pack_meta(with_lock_state(meta, map_id, current_user), current_user),
    )


@router.post(
    "",
    response_model=StudioMapDetailResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_studio_bundle_size)],
)
def create_studio_map(
    bundle: StudioMapBundle,
    user: AuthUser = Depends(require_authenticated_user),
):
    _require_studio_write_enabled()
    enforce_studio_rate_limit(
        STUDIO_WRITE_LIMITER,
        user.user_id,
        "Too many map save requests. Wait a moment before trying again.",
    )
    store = get_map_store()
    enforce_user_map_cap(store, user.user_id)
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


@router.put(
    "/{map_id}",
    response_model=StudioMapDetailResponse,
    dependencies=[Depends(require_studio_bundle_size)],
)
def update_studio_map(
    map_id: str,
    bundle: StudioMapBundle,
    user: AuthUser = Depends(require_authenticated_user),
):
    _require_studio_write_enabled()
    enforce_studio_rate_limit(
        STUDIO_WRITE_LIMITER,
        user.user_id,
        "Too many map save requests. Wait a moment before trying again.",
    )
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


@router.post(
    "/validate",
    response_model=MapValidationReport,
    dependencies=[Depends(require_studio_bundle_size)],
)
def validate_studio_map(
    bundle: StudioMapBundle,
    request: Request,
    current_user: AuthUser | None = Depends(get_current_user),
):
    if current_user is None:
        enforce_studio_rate_limit(
            STUDIO_VALIDATE_LIMITER,
            client_address(request),
            "Too many validation requests. Sign in or wait a moment before trying again.",
        )
    return validate_map_pack(bundle.manifest, bundle.nodes, bundle.geometry, bundle.style)


def _set_map_visibility(map_id: str, user: AuthUser, *, is_public: bool) -> StudioPublishResponse:
    # Unpublishing only reduces exposure, so authors may always revert a published map to private.
    if is_public:
        _require_studio_write_enabled()
    store = get_map_store()
    _require_editable_owner(store, map_id, user)
    manifest, nodes, geometry, style = load_studio_layers(store, map_id)
    art_svgs = collect_studio_live_svgs(store, map_id, manifest) if is_public else None
    report = validate_map_pack(manifest, nodes, geometry, style, art_svgs=art_svgs)
    if is_public and not report.valid:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={
                "message": "Map Pack failed validation and cannot be published.",
                "errors": [e.model_dump(by_alias=True) for e in report.errors],
            },
        )
    meta = store.set_map_pack_public(map_id, is_public)
    invalidate_topology(map_id)
    summary = summary_from_pack(manifest, nodes, meta).model_copy(
        update={"rules_locked": require_map_usage(has_multiplayer_games, map_id)}
    )
    return StudioPublishResponse(summary=summary, report=report)


@router.post("/{map_id}/publish", response_model=StudioPublishResponse)
def publish_studio_map(
    map_id: str,
    user: AuthUser = Depends(require_authenticated_user),
):
    return _set_map_visibility(map_id, user, is_public=True)


@router.post("/{map_id}/unpublish", response_model=StudioPublishResponse)
def unpublish_studio_map(
    map_id: str,
    user: AuthUser = Depends(require_authenticated_user),
):
    return _set_map_visibility(map_id, user, is_public=False)


@router.delete("/{map_id}")
def delete_studio_map(
    map_id: str,
    user: AuthUser = Depends(require_authenticated_user),
):
    _require_studio_write_enabled()
    store = get_map_store()
    _require_editable_owner(store, map_id, user)
    enforce_delete_guard(map_id)
    store.delete_map_pack(map_id)
    invalidate_topology(map_id)
    return {"status": "deleted", "id": map_id}


@router.post(
    "/playtest",
    response_model=GameBootstrapResponse,
    dependencies=[Depends(require_studio_bundle_size)],
)
async def playtest_ephemeral_studio_map(
    bundle: StudioMapBundle,
    request: Request,
    current_user: AuthUser | None = Depends(get_current_user),
):
    client = client_address(request)
    enforce_studio_rate_limit(
        STUDIO_PLAYTEST_LIMITER,
        current_user.user_id if current_user else client,
        "Too many playtest requests. Wait a moment before trying again.",
    )
    try:
        bundle = _with_clean_coast_tags(bundle)
        bundle = _normalize_bundle_art_refs(bundle)
        _validate_bundle_art_refs(bundle)
    except InvalidMapAssetError as ex:
        raise HTTPException(status_code=400, detail=str(ex)) from ex
    report = validate_map_pack(bundle.manifest, bundle.nodes, bundle.geometry, bundle.style)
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
    if current_user:
        await clear_caller_draft_sandboxes(None, current_user, sync_lobby_with_db)
    ephemeral_id = register_ephemeral_map(
        bundle,
        author_id=current_user.user_id if current_user else None,
    )
    invalidate_topology(ephemeral_id)
    return await create_or_resume_solo_sandbox(
        resume_game_id=None,
        source_game_id=None,
        passcode=None,
        current_user=current_user,
        sync_lobby=sync_lobby_with_db,
        client=client,
        map_id=ephemeral_id,
        force_new=True,
        persist=False,
    )


@router.post("/{map_id}/playtest", response_model=GameBootstrapResponse)
async def playtest_studio_map(
    map_id: str,
    request: Request,
    current_user: AuthUser | None = Depends(get_current_user),
):
    client = client_address(request)
    enforce_studio_rate_limit(
        STUDIO_PLAYTEST_LIMITER,
        current_user.user_id if current_user else client,
        "Too many playtest requests. Wait a moment before trying again.",
    )
    store = get_map_store()
    require_map_read_access(store, map_id, current_user)

    manifest, nodes, geometry, style = load_studio_layers(store, map_id)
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
    if current_user:
        await clear_caller_draft_sandboxes(None, current_user, sync_lobby_with_db)
    store.invalidate_cache(map_id)
    invalidate_topology(map_id)
    return await create_or_resume_solo_sandbox(
        resume_game_id=None,
        source_game_id=None,
        passcode=None,
        current_user=current_user,
        sync_lobby=sync_lobby_with_db,
        client=client,
        map_id=map_id,
        force_new=True,
    )
