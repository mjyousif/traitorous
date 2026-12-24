"""Full structural, topological, geometric, and DATC validation for custom Map Packs."""

import os
import re
import tempfile

from diplomacy.engine.map import Map
from domain.board import ProvinceType, UnitType, validate_power_id
from domain.map_pack import GeometryLayer, MapManifest, NodeLayer, StyleLayer
from domain.studio import MapValidationIssue, MapValidationReport, MapValidationStats
from engine.map_graph_validator import validate_topology_and_edges
from engine.map_keywords import validate_datc_naming
from engine.topology.diplomacy_map import compile_map_text
from security.map_assets import sanitize_svg_fragment
from storage.map_store import InvalidMapAssetError

_MAP_ID_RE = re.compile(r"^[a-z0-9_-]{1,64}$")
_LIVE_SVG_FILTER_RE = re.compile(r"<\s*(?:filter|fe[a-z]+)\b", re.IGNORECASE)
_SVG_PATH_D_RE = re.compile(r'\bd="([^"]*)"')
_SVG_PATH_CMD_RE = re.compile(r"[MLHVCQSTAZmlhvcqstaz]")
_FOREGROUND_CMD_BUDGET = 18_000


def _add_issue(
    bucket: list[MapValidationIssue],
    severity: str,
    code: str,
    message: str,
    *,
    province_id: str | None = None,
    power_id: str | None = None,
) -> None:
    bucket.append(
        MapValidationIssue(
            code=code,
            severity=severity,  # type: ignore[arg-type]
            message=message,
            province_id=province_id,
            power_id=power_id,
        )
    )


def _validate_manifest_and_powers(
    manifest: MapManifest,
    nodes: NodeLayer,
    style: StyleLayer,
    errors: list[MapValidationIssue],
    warnings: list[MapValidationIssue],
) -> set[str]:
    if not _MAP_ID_RE.match(manifest.id):
        _add_issue(
            errors,
            "error",
            "INVALID_MAP_ID",
            "Map ID must match ^[a-z0-9_-]{1,64}$ (lowercase letters, digits, _ or -).",
        )
    if not manifest.name.strip():
        _add_issue(errors, "error", "EMPTY_MAP_NAME", "Map name cannot be blank.")
    if manifest.view_box.width <= 0 or manifest.view_box.height <= 0:
        _add_issue(
            errors,
            "error",
            "INVALID_VIEW_BOX",
            "Map viewBox width and height must be positive.",
        )

    power_ids: set[str] = set()
    if len(nodes.powers) < 2:
        _add_issue(errors, "error", "TOO_FEW_POWERS", "Map must declare at least 2 powers.")
    for pwr in nodes.powers:
        try:
            validate_power_id(pwr.id)
        except ValueError as ex:
            _add_issue(errors, "error", "INVALID_POWER_ID", str(ex), power_id=pwr.id)
        if pwr.id in power_ids:
            _add_issue(
                errors, "error", "DUPLICATE_POWER", f"Duplicate power '{pwr.id}'.", power_id=pwr.id
            )
        power_ids.add(pwr.id)
        if pwr.id not in style.powers:
            _add_issue(
                errors,
                "error",
                "MISSING_POWER_STYLE",
                f"Power '{pwr.id}' is missing a palette entry in style.powers.",
                power_id=pwr.id,
            )

    validate_datc_naming(nodes, errors)

    sc_count = sum(1 for p in nodes.provinces.values() if p.is_supply_center)
    if sc_count < 2:
        _add_issue(
            errors,
            "error",
            "TOO_FEW_SCS",
            "Map must contain at least 2 supply centers.",
        )
    if manifest.victory_centers < 1:
        _add_issue(
            errors,
            "error",
            "INVALID_VICTORY_CENTERS",
            "Victory center threshold must be at least 1.",
        )
    elif sc_count > 0 and manifest.victory_centers > sc_count:
        _add_issue(
            errors,
            "error",
            "VICTORY_EXCEEDS_SCS",
            f"Victory threshold ({manifest.victory_centers}) exceeds total supply centers ({sc_count}).",
        )
    else:
        home_counts = {
            pwr.id: sum(
                1 for p in nodes.provinces.values() if p.is_supply_center and p.home_power == pwr.id
            )
            for pwr in nodes.powers
        }
        max_home = max(home_counts.values(), default=0)
        if max_home >= manifest.victory_centers:
            _add_issue(
                warnings,
                "warning",
                "VICTORY_ALREADY_MET",
                f"A power already starts with {max_home} home SCs (>= victory threshold {manifest.victory_centers}).",
            )
    return power_ids


def _validate_starting_units(
    nodes: NodeLayer,
    power_ids: set[str],
    errors: list[MapValidationIssue],
    warnings: list[MapValidationIssue],
) -> None:
    if len(nodes.starting_units) == 0:
        _add_issue(
            errors,
            "error",
            "NO_STARTING_UNITS",
            "Map must place at least 1 starting unit before playtesting or publishing.",
        )
    occupied: dict[str, str] = {}
    seen_ids: set[str] = set()
    units_by_power: dict[str, int] = {pid: 0 for pid in power_ids}
    for unit in nodes.starting_units:
        if unit.id in seen_ids:
            _add_issue(
                errors,
                "error",
                "DUPLICATE_UNIT_ID",
                f"Starting unit id '{unit.id}' is used more than once.",
                province_id=unit.province,
                power_id=unit.power,
            )
        seen_ids.add(unit.id)
        if unit.power in units_by_power:
            units_by_power[unit.power] += 1
        if unit.power not in power_ids:
            _add_issue(
                errors,
                "error",
                "UNKNOWN_UNIT_POWER",
                f"Starting unit '{unit.id}' references unknown power '{unit.power}'.",
                province_id=unit.province,
                power_id=unit.power,
            )
        prov = nodes.provinces.get(unit.province)
        if not prov:
            _add_issue(
                errors,
                "error",
                "UNKNOWN_UNIT_PROVINCE",
                f"Starting unit '{unit.id}' references unknown province '{unit.province}'.",
                province_id=unit.province,
                power_id=unit.power,
            )
            continue
        if prov.type == ProvinceType.IMPASSABLE:
            _add_issue(
                errors,
                "error",
                "UNIT_ON_IMPASSABLE",
                f"Starting unit '{unit.id}' cannot stand on impassable province '{prov.id}'.",
                province_id=prov.id,
                power_id=unit.power,
            )
        elif unit.unit_type == UnitType.ARMY and prov.type == ProvinceType.SEA:
            _add_issue(
                errors,
                "error",
                "ARMY_ON_SEA",
                f"Army '{unit.id}' cannot start in sea province '{prov.id}'.",
                province_id=prov.id,
                power_id=unit.power,
            )
        elif unit.unit_type == UnitType.FLEET and prov.type == ProvinceType.LAND:
            _add_issue(
                errors,
                "error",
                "FLEET_ON_LAND",
                f"Fleet '{unit.id}' cannot start in inland province '{prov.id}'.",
                province_id=prov.id,
                power_id=unit.power,
            )
        if unit.coast:
            if unit.unit_type != UnitType.FLEET or unit.coast not in prov.coasts:
                _add_issue(
                    errors,
                    "error",
                    "INVALID_UNIT_COAST",
                    f"Starting unit '{unit.id}' coast '{unit.coast}' is invalid for '{prov.id}'.",
                    province_id=prov.id,
                    power_id=unit.power,
                )
        elif prov.coasts and unit.unit_type == UnitType.FLEET:
            _add_issue(
                errors,
                "error",
                "MISSING_SPLIT_COAST",
                f"Fleet '{unit.id}' on split-coast province '{prov.id}' must specify a coast.",
                province_id=prov.id,
                power_id=unit.power,
            )
        if unit.province in occupied:
            _add_issue(
                errors,
                "error",
                "DUPLICATE_STARTING_PROVINCE",
                f"Province '{unit.province}' has multiple starting units.",
                province_id=unit.province,
                power_id=unit.power,
            )
        occupied[unit.province] = unit.id

    for pwr in nodes.powers:
        if units_by_power.get(pwr.id, 0) == 0:
            _add_issue(
                warnings,
                "warning",
                "POWER_WITHOUT_UNITS",
                f"Power '{pwr.name}' ({pwr.id}) has no starting units.",
                power_id=pwr.id,
            )
        has_home_sc = any(
            p.is_supply_center and p.home_power == pwr.id for p in nodes.provinces.values()
        )
        if not has_home_sc:
            _add_issue(
                warnings,
                "warning",
                "POWER_WITHOUT_HOME_SC",
                f"Power '{pwr.name}' ({pwr.id}) has no home supply center.",
                power_id=pwr.id,
            )


def _validate_geometry_and_style(
    nodes: NodeLayer,
    geometry: GeometryLayer,
    style: StyleLayer,
    errors: list[MapValidationIssue],
    warnings: list[MapValidationIssue],
) -> None:
    for pid, prov in nodes.provinces.items():
        geom = geometry.provinces.get(pid)
        if not geom or not geom.path.strip():
            _add_issue(
                errors,
                "error",
                "MISSING_GEOMETRY",
                f"Province '{pid}' has no SVG border polygon in geometry.provinces.",
                province_id=pid,
            )
        p_style = style.provinces.get(pid)
        if not p_style:
            _add_issue(
                errors,
                "error",
                "MISSING_PROVINCE_STYLE",
                f"Province '{pid}' is missing marker/unit anchor coordinates in style.provinces.",
                province_id=pid,
            )
            continue
        if prov.is_supply_center and not p_style.star:
            _add_issue(
                warnings,
                "warning",
                "MISSING_SC_STAR",
                f"Supply center '{pid}' has no star coordinate in style.provinces.",
                province_id=pid,
            )
        for coast in prov.coasts:
            if not p_style.coasts or coast not in p_style.coasts:
                _add_issue(
                    warnings,
                    "warning",
                    "MISSING_COAST_ANCHOR",
                    f"Split coast '{pid}/{coast}' has no fleet anchor coordinate in style.provinces.",
                    province_id=pid,
                )

    for tag in style.coast_tags:
        try:
            sanitize_svg_fragment(tag.svg)
        except InvalidMapAssetError as ex:
            _add_issue(
                errors,
                "error",
                "INVALID_COAST_TAG_SVG",
                f"Coast tag '{tag.id}' SVG is unsafe or invalid: {ex}",
            )


def _validate_diplomacy_compile(
    manifest: MapManifest,
    nodes: NodeLayer,
    errors: list[MapValidationIssue],
) -> None:
    try:
        map_text = compile_map_text(manifest, nodes)
    except Exception as ex:
        _add_issue(
            errors,
            "error",
            "MAP_COMPILE_FAILED",
            f"Failed to compile diplomacy map text: {ex}",
        )
        return

    fd, tmp_path = tempfile.mkstemp(prefix=f"val_{manifest.id}_", suffix=".map")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            handle.write(map_text)
        map_obj = Map(tmp_path, use_cache=False)
    except Exception as ex:
        _add_issue(
            errors,
            "error",
            "DATC_COMPILE_ERROR",
            f"DATC engine rejected compiled map: {ex}",
        )
        return
    finally:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)

    for err in map_obj.error:
        _add_issue(errors, "error", "DATC_MAP_ERROR", f"DATC engine error: {err}")


def _validate_art_layers(
    manifest: MapManifest,
    art_svgs: dict[str, str] | None,
    errors: list[MapValidationIssue],
    warnings: list[MapValidationIssue],
) -> None:
    """Enforce the two-slot runtime art pattern (baked raster background, filter-free live SVG foreground)."""
    art_sets = [("", manifest.layers.art)] + [(f"skin '{s.id}' ", s.art) for s in manifest.skins]
    for prefix, art in art_sets:
        if art.background is not None and art.background.kind == "svg":
            _add_issue(
                warnings,
                "warning",
                "SVG_BACKGROUND_ART",
                f"{prefix}background art '{art.background.asset}' is live SVG; bake static backgrounds to 2x WebP ('kind': 'image') for smooth pan and zoom.",
            )
        if art.overlay is not None:
            _add_issue(
                warnings,
                "warning",
                "OVERLAY_ART_PERF",
                f"{prefix}overlay art '{art.overlay.asset}' composites a full-board layer over province fills on every frame; bake textures into background.webp instead.",
            )

    if not art_svgs:
        return
    for slot, svg_text in art_svgs.items():
        if _LIVE_SVG_FILTER_RE.search(svg_text):
            _add_issue(
                errors,
                "error",
                "LIVE_SVG_FILTER",
                f"Live SVG art slot '{slot}' contains an SVG <filter>, which forces per-frame CPU rasterization; bake filter effects into background.webp.",
            )
        if slot == "foreground" or slot.endswith(" foreground"):
            cmd_count = sum(
                len(_SVG_PATH_CMD_RE.findall(m.group(1))) for m in _SVG_PATH_D_RE.finditer(svg_text)
            )
            if cmd_count > _FOREGROUND_CMD_BUDGET:
                _add_issue(
                    warnings,
                    "warning",
                    "LARGE_FOREGROUND_SVG",
                    f"Live SVG '{slot}' has {cmd_count} path commands (budget {_FOREGROUND_CMD_BUDGET}); simplify vertices to keep zoom and pan smooth.",
                )


def validate_map_pack(
    manifest: MapManifest,
    nodes: NodeLayer,
    geometry: GeometryLayer,
    style: StyleLayer,
    *,
    art_svgs: dict[str, str] | None = None,
) -> MapValidationReport:
    """Run structural, graph, geometry, style, art-perf, and DATC compilation checks on a Map Pack."""
    errors: list[MapValidationIssue] = []
    warnings: list[MapValidationIssue] = []

    power_ids = _validate_manifest_and_powers(manifest, nodes, style, errors, warnings)
    _validate_starting_units(nodes, power_ids, errors, warnings)
    validate_topology_and_edges(nodes, errors, warnings)
    navigable = [p for p in nodes.provinces.values() if p.type != ProvinceType.IMPASSABLE]
    if len(navigable) >= 2 and not any(
        p.army_adj or any(targets for targets in p.fleet_adj.values()) for p in navigable
    ):
        _add_issue(
            errors,
            "error",
            "NO_MOVEMENT_EDGES",
            "Map has no movement edges connecting any provinces.",
        )
    _validate_geometry_and_style(nodes, geometry, style, errors, warnings)
    _validate_art_layers(manifest, art_svgs, errors, warnings)
    if not errors:
        _validate_diplomacy_compile(manifest, nodes, errors)

    provs = nodes.provinces.values()
    stats = MapValidationStats(
        province_count=len(nodes.provinces),
        land_count=sum(1 for p in provs if p.type == ProvinceType.LAND),
        coast_count=sum(1 for p in provs if p.type == ProvinceType.COAST),
        sea_count=sum(1 for p in provs if p.type == ProvinceType.SEA),
        impassable_count=sum(1 for p in provs if p.type == ProvinceType.IMPASSABLE),
        sc_count=sum(1 for p in provs if p.is_supply_center),
        power_count=len(nodes.powers),
        unit_count=len(nodes.starting_units),
        victory_centers=manifest.victory_centers,
    )
    return MapValidationReport(
        valid=len(errors) == 0,
        errors=errors,
        warnings=warnings,
        stats=stats,
    )
