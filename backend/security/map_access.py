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


def require_map_read_access(store: MapStore, map_id: str, current_user: AuthUser | None) -> bool:
    """Ensure draft maps are readable only by their author; returns `is_public`."""
    try:
        meta = store.get_pack_meta(map_id)
    except (MapNotFoundError, InvalidMapAssetError) as ex:
        raise handle_map_store_error(ex) from ex
    if not meta.is_public:
        if not current_user or not meta.author_id or current_user.user_id != meta.author_id:
            raise HTTPException(status_code=404, detail=f"Map pack '{map_id}' not found.")
    return meta.is_public


def require_public_map(store: MapStore, map_id: str) -> None:
    """Ensure `map_id` refers to a published (public) map pack, returning 404 for drafts."""
    try:
        meta = store.get_pack_meta(map_id)
    except (MapNotFoundError, InvalidMapAssetError) as ex:
        raise handle_map_store_error(ex) from ex
    if not meta.is_public:
        raise HTTPException(status_code=404, detail=f"Map pack '{map_id}' not found.")


def _visible_author_id(author_id: str | None, current_user: AuthUser | None) -> str | None:
    if not author_id:
        return None
    if current_user and current_user.user_id == author_id:
        return author_id
    return None


def scrub_pack_meta(meta: MapPackMeta, current_user: AuthUser | None) -> MapPackMeta:
    """Hide raw `author_id` UUIDs from anyone other than the map's author."""
    visible = _visible_author_id(meta.author_id, current_user)
    return meta if visible == meta.author_id else meta.model_copy(update={"author_id": visible})


def scrub_studio_summary(
    summary: StudioMapSummary, current_user: AuthUser | None
) -> StudioMapSummary:
    """Hide raw `author_id` UUIDs on Studio list summaries for maps the caller does not own."""
    visible = _visible_author_id(summary.author_id, current_user)
    return (
        summary
        if visible == summary.author_id
        else summary.model_copy(update={"author_id": visible})
    )
