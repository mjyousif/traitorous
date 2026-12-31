"""Map Pack read/visibility checks and author-ID scrubbing shared across API and services."""

from domain.studio import MapPackMeta, StudioMapSummary
from fastapi import HTTPException
from security.auth import AuthUser
from storage.map_store import InvalidMapAssetError, MapNotFoundError, MapStore


def handle_map_store_error(ex: Exception) -> HTTPException:
    """Translate map store exceptions into 404/400 HTTP errors."""
    if isinstance(ex, MapNotFoundError):
        return HTTPException(status_code=404, detail=str(ex))
    if isinstance(ex, InvalidMapAssetError):
        return HTTPException(status_code=400, detail=str(ex))
    raise ex


def _get_meta_or_http(store: MapStore, map_id: str) -> MapPackMeta:
    try:
        return store.get_pack_meta(map_id)
    except (MapNotFoundError, InvalidMapAssetError) as ex:
        raise handle_map_store_error(ex) from ex


def require_map_read_access(store: MapStore, map_id: str, current_user: AuthUser | None) -> bool:
    """Ensure draft maps are readable only by their author; returns `is_public`.

    Unguessable `playtest_*` maps created by signed-out visitors (`author_id is None`)
    are readable by capability ID so ephemeral sandbox playtests work without sign-in.
    """
    from storage.ephemeral_maps import is_ephemeral_map_id

    meta = _get_meta_or_http(store, map_id)
    if not meta.is_public:
        if is_ephemeral_map_id(map_id) and meta.author_id is None:
            return False
        if not current_user or not meta.author_id or current_user.user_id != meta.author_id:
            raise HTTPException(status_code=404, detail=f"Map pack '{map_id}' not found.")
    return meta.is_public


def require_public_map(store: MapStore, map_id: str) -> None:
    """Ensure `map_id` refers to a published (public) map pack, returning 404 for drafts."""
    meta = _get_meta_or_http(store, map_id)
    if not meta.is_public:
        raise HTTPException(status_code=404, detail=f"Map pack '{map_id}' not found.")


def _scrub_author_id[M: (MapPackMeta, StudioMapSummary)](
    model: M, current_user: AuthUser | None
) -> M:
    visible = (
        model.author_id
        if model.author_id and current_user and current_user.user_id == model.author_id
        else None
    )
    return model if visible == model.author_id else model.model_copy(update={"author_id": visible})


def scrub_pack_meta(meta: MapPackMeta, current_user: AuthUser | None) -> MapPackMeta:
    """Hide raw `author_id` UUIDs from anyone other than the map's author."""
    return _scrub_author_id(meta, current_user)


def scrub_studio_summary(
    summary: StudioMapSummary, current_user: AuthUser | None
) -> StudioMapSummary:
    """Hide raw `author_id` UUIDs on Studio list summaries for maps the caller does not own."""
    return _scrub_author_id(summary, current_user)
