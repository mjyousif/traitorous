"""Pure row-decoding and summary-building helpers for Map Pack stores."""

from typing import Any

from domain.map_pack import (
    MapArtLayers,
    MapLayerRefs,
    MapManifest,
    MapViewBox,
    NodeLayer,
)
from domain.studio import MapPackMeta, StudioMapSummary

MANIFEST_SELECT = (
    "id,schema_version,version,name,view_box,victory_centers,"
    "start_season,start_year,art_manifest,has_openings,skins,default_skin"
)

STUDIO_SUMMARY_SELECT = (
    "id,version,name,author_id,is_public,power_count,sc_count,"
    "victory_centers,start_season,start_year,updated_at,nodes"
)


def manifest_from_row(row: dict[str, Any]) -> MapManifest:
    """Decode a `public.map_packs` PostgREST row into a `MapManifest`."""
    art_raw = row.get("art_manifest") or {}
    art = MapArtLayers.model_validate(art_raw if isinstance(art_raw, dict) else {})
    layers = MapLayerRefs(
        nodes="nodes.json",
        geometry="geometry.json",
        style="style.json",
        openings="openings.json" if row.get("has_openings") else None,
        art=art,
    )
    return MapManifest(
        schema_version=int(row.get("schema_version") or 1),
        id=str(row["id"]),
        version=str(row.get("version") or "1.0.0"),
        name=str(row["name"]),
        view_box=MapViewBox.model_validate(row["view_box"]),
        victory_centers=int(row.get("victory_centers") or 18),
        start_season=str(row.get("start_season") or "Spring"),
        start_year=int(row.get("start_year") or 1901),
        layers=layers,
        # A row saved before the look columns existed reads as a map with no looks.
        skins=row.get("skins") or [],
        default_skin=row.get("default_skin"),
    )


def meta_from_row(row: dict[str, Any], *, is_bundled: bool = False) -> MapPackMeta:
    """Decode ownership/visibility metadata from a `public.map_packs` row."""
    return MapPackMeta(
        author_id=row.get("author_id"),
        is_public=bool(row.get("is_public", True)),
        is_bundled=is_bundled,
        updated_at=row.get("updated_at"),
    )


def summary_from_row(row: dict[str, Any], *, is_bundled: bool = False) -> StudioMapSummary:
    """Decode a Studio summary card from a `public.map_packs` row."""
    nodes_raw = row.get("nodes")
    province_count = len(nodes_raw.get("provinces", {})) if isinstance(nodes_raw, dict) else 0
    return StudioMapSummary(
        id=str(row["id"]),
        name=str(row["name"]),
        version=str(row.get("version") or "1.0.0"),
        author_id=row.get("author_id"),
        is_public=bool(row.get("is_public", True)),
        is_bundled=is_bundled,
        power_count=int(row.get("power_count") or 0),
        sc_count=int(row.get("sc_count") or 0),
        province_count=province_count,
        victory_centers=int(row.get("victory_centers") or 18),
        start_season=str(row.get("start_season") or "Spring"),
        start_year=int(row.get("start_year") or 1901),
        updated_at=row.get("updated_at"),
    )


def summary_from_pack(
    manifest: MapManifest,
    nodes: NodeLayer,
    meta: MapPackMeta,
) -> StudioMapSummary:
    """Build a `StudioMapSummary` from loaded manifest, nodes, and metadata."""
    return StudioMapSummary(
        id=manifest.id,
        name=manifest.name,
        version=manifest.version,
        author_id=meta.author_id,
        is_public=meta.is_public,
        is_bundled=meta.is_bundled,
        power_count=len(nodes.powers),
        sc_count=sum(1 for p in nodes.provinces.values() if p.is_supply_center),
        province_count=len(nodes.provinces),
        victory_centers=manifest.victory_centers,
        start_season=manifest.start_season,
        start_year=manifest.start_year,
        updated_at=meta.updated_at,
    )
