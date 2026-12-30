"""Pydantic v2 DTOs for the Interactive Map & Nation Creator Studio API."""

from typing import Literal

from domain.map_look import CamelModel
from domain.map_pack import (
    GeometryLayer,
    MapArtLayers,
    MapManifest,
    NodeLayer,
    OpeningsLayer,
    StyleLayer,
)
from domain.map_skins import check_skins
from pydantic import Field, model_validator


class MapPackMeta(CamelModel):
    author_id: str | None = None
    is_public: bool = True
    is_bundled: bool = False
    updated_at: str | None = None
    # True only for the owning author when >= 1 PUBLIC/PRIVATE match references this map.
    rules_locked: bool = False


class StudioMapSummary(MapPackMeta):
    id: str
    name: str
    version: str = "1.0.0"
    power_count: int = 0
    sc_count: int = 0
    province_count: int = 0
    victory_centers: int = 18
    start_season: str = "Spring"
    start_year: int = 1901


class StudioMapBundle(CamelModel):
    manifest: MapManifest
    nodes: NodeLayer
    geometry: GeometryLayer
    style: StyleLayer
    openings: OpeningsLayer | None = None

    @model_validator(mode="after")
    def _sanitize_studio_looks(self) -> "StudioMapBundle":
        # Studio maps keep style-only skins; strip any art references so a Studio bundle
        # can never point at another pack's art files.
        if self.manifest.skins:
            stripped = [
                skin.model_copy(update={"art": MapArtLayers()}) for skin in self.manifest.skins
            ]
            self.manifest = self.manifest.model_copy(update={"skins": stripped})
            check_skins(self.manifest, self.style)
        return self


class StudioMapDetailResponse(StudioMapBundle):
    meta: MapPackMeta


class StudioMapListResponse(CamelModel):
    my_maps: list[StudioMapSummary] = Field(default_factory=list)
    templates: list[StudioMapSummary] = Field(default_factory=list)


class MapValidationIssue(CamelModel):
    code: str
    severity: Literal["error", "warning"]
    message: str
    province_id: str | None = None
    power_id: str | None = None


def append_validation_issue(
    bucket: list[MapValidationIssue],
    severity: Literal["error", "warning"],
    code: str,
    message: str,
    *,
    province_id: str | None = None,
    power_id: str | None = None,
) -> None:
    """Append a structured `MapValidationIssue` to `bucket`."""
    bucket.append(
        MapValidationIssue(
            code=code,
            severity=severity,
            message=message,
            province_id=province_id,
            power_id=power_id,
        )
    )


class MapValidationStats(CamelModel):
    province_count: int = 0
    land_count: int = 0
    coast_count: int = 0
    sea_count: int = 0
    impassable_count: int = 0
    sc_count: int = 0
    power_count: int = 0
    unit_count: int = 0
    victory_centers: int = 0


class MapValidationReport(CamelModel):
    valid: bool
    errors: list[MapValidationIssue] = Field(default_factory=list)
    warnings: list[MapValidationIssue] = Field(default_factory=list)
    stats: MapValidationStats


class StudioPublishResponse(CamelModel):
    summary: StudioMapSummary
    report: MapValidationReport
