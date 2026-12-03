"""Pydantic v2 schemas for the 4-layer Map Pack resource model."""

from typing import Literal

from domain.board import Power, ProvinceType, UnitType
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel


class _CamelModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class MapViewBox(_CamelModel):
    x: float = 0
    y: float = 0
    width: float
    height: float


class ArtLayerRef(_CamelModel):
    kind: Literal["svg", "image"]
    asset: str


class MapArtLayers(_CamelModel):
    defs: ArtLayerRef | None = None
    background: ArtLayerRef | None = None
    foreground: ArtLayerRef | None = None


class MapLayerRefs(_CamelModel):
    nodes: str
    geometry: str
    style: str
    openings: str | None = None
    art: MapArtLayers = Field(default_factory=MapArtLayers)


class MapManifest(_CamelModel):
    schema_version: int = 1
    id: str
    version: str = "1.0.0"
    name: str
    view_box: MapViewBox
    victory_centers: int = 18
    start_season: str = "Spring"
    start_year: int = 1901
    layers: MapLayerRefs


class PowerIdentity(_CamelModel):
    id: Power
    name: str
    short_name: str
    adjective: str


class ProvinceNodeDef(_CamelModel):
    id: str
    name: str
    type: ProvinceType
    is_supply_center: bool = False
    home_power: Power | None = None
    coasts: list[str] = Field(default_factory=list)
    army_adj: list[str] = Field(default_factory=list)
    fleet_adj: dict[str, list[str]] = Field(default_factory=dict)


class StartingUnitDef(_CamelModel):
    id: str
    power: Power
    unit_type: UnitType
    province: str
    coast: str | None = None


class NodeLayer(_CamelModel):
    powers: list[PowerIdentity]
    provinces: dict[str, ProvinceNodeDef]
    starting_units: list[StartingUnitDef]


class ProvinceBorderGeometry(_CamelModel):
    path: str
    hit_path: str | None = None
    coast_paths: dict[str, str] | None = None


class ImpassableShapeDef(_CamelModel):
    id: str
    kind: Literal["path", "polygon"]
    geometry: str
    transform: str | None = None


class GeometryLayer(_CamelModel):
    provinces: dict[str, ProvinceBorderGeometry]
    impassable_shapes: list[ImpassableShapeDef] = Field(default_factory=list)


class MapThemeDef(_CamelModel):
    parchment: str = "#efd3b0"
    neutral_fill: str = "#f4d7b5"
    neutral_hover_fill: str = "#fffbeb"
    sea_fill: str = "#9ec5d6"
    default_fill_opacity: float = 0.48
    default_hover_opacity: float = 0.68
    default_shift_opacity: float = 0.54


class NameTypographyDef(_CamelModel):
    font_style: Literal["normal", "italic"]
    font_weight: int
    uppercase: bool
    halo: bool
    # One size and letter spacing for every abbreviation of this type, so short
    # codes read alike even where the full names are set at different sizes.
    abbreviation_size: float | None = None
    abbreviation_spacing: float | None = None


class PowerStyleDef(_CamelModel):
    color: str
    fill_color: str
    border_color: str
    light_bg: str
    flag: ArtLayerRef
    fill_opacity: float | None = None
    hover_opacity: float | None = None
    shift_opacity: float | None = None


class MapNameWrapDef(_CamelModel):
    after: int
    leading: float
    size2: float | None = None
    spacing2: float | None = None


class MapNamePlacementDef(_CamelModel):
    x: float
    y: float
    angle: float
    size: float
    spacing: float | None = None
    wrap: MapNameWrapDef | None = None
    # Map-unit shift [dx, dy] applied only to the abbreviation, for a code that
    # sits better somewhere slightly different from the full name.
    abbreviation_offset: tuple[float, float] | None = None
    # Angle used in place of `angle` only for the abbreviation.
    abbreviation_angle: float | None = None


class ProvinceStyleDef(_CamelModel):
    unit: tuple[float, float]
    star: tuple[float, float] | None = None
    coasts: dict[str, tuple[float, float]] | None = None
    name: MapNamePlacementDef | None = None
    short_name: str | None = None


class CoastTagDef(_CamelModel):
    id: str
    text: str
    svg: str


class StyleLayer(_CamelModel):
    theme: MapThemeDef
    typography: dict[ProvinceType, NameTypographyDef]
    powers: dict[Power, PowerStyleDef]
    provinces: dict[str, ProvinceStyleDef]
    coast_tags: list[CoastTagDef] = Field(default_factory=list)


class OpeningSourceDef(_CamelModel):
    title: str
    author: str
    url: str


class OpeningRelationDef(_CamelModel):
    kind: Literal["against", "with"]
    power: Power


class OpeningDef(_CamelModel):
    id: str
    power: Power
    name: str
    orders: list[str]
    approach: Literal["standard", "defensive", "flexible", "aggressive", "gambit"]
    relations: list[OpeningRelationDef] = Field(default_factory=list)
    popularity: float | None = None
    strengths: list[str] = Field(default_factory=list)
    weaknesses: list[str] = Field(default_factory=list)
    follow_up: str | None = None
    sources: list[OpeningSourceDef] = Field(default_factory=list)


class OpeningsLayer(_CamelModel):
    openings: list[OpeningDef] = Field(default_factory=list)
