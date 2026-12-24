"""Pydantic v2 schemas for the 4-layer Map Pack resource model."""

import re
from typing import Any, Literal

from domain.board import PowerId, ProvinceType, UnitType
from domain.map_look import CamelModel, MapThemeDef, NameTypographyDef
from pydantic import Field, model_validator

_PROVINCE_ID_PATTERN = re.compile(r"^[A-Z0-9]{3}$")


class MapViewBox(CamelModel):
    x: float = 0
    y: float = 0
    width: float
    height: float


class ArtLayerRef(CamelModel):
    kind: Literal["svg", "image"]
    asset: str
    offset_x: float = 0.0
    offset_y: float = 0.0
    scale: float = 1.0
    opacity: float = 1.0
    blend_mode: str | None = None
    # Set when the image also comes twice as sharp, in squares this many map units wide, for
    # close-ups: `light.webp` in `light/<column>-<row>.webp`, counted from the top left.
    tile_size: float | None = Field(default=None, ge=64)


class MapArtLayers(CamelModel):
    defs: ArtLayerRef | None = None
    background: ArtLayerRef | None = None
    # Drawn over the province fills and under `foreground`, never hit by the pointer: paper grain,
    # wear and other textures that should tint the owners' colours too.
    overlay: ArtLayerRef | None = None
    foreground: ArtLayerRef | None = None
    # The light on the land for a look with `theme.landPaint`: an image laid over the painted
    # owners' colours in hard light, so mid grey changes nothing.
    light: ArtLayerRef | None = None
    # The borders between land provinces, one `<path data-between="BUR MAR">` for each run, inked
    # by who holds the two sides (`theme.landBorders`).
    borders: ArtLayerRef | None = None
    # Where snow lies in each season, as an image's transparency, for a look with `theme.landPaint`.
    snow_spring: ArtLayerRef | None = None
    snow_fall: ArtLayerRef | None = None
    snow_winter: ArtLayerRef | None = None


ART_SLOTS = tuple(MapArtLayers.model_fields)


class MapLayerRefs(CamelModel):
    nodes: str
    geometry: str
    style: str
    openings: str | None = None
    art: MapArtLayers = Field(default_factory=MapArtLayers)
    # Resolved power flag refs so clients can fetch flags in parallel with layers (#598).
    flags: dict[str, ArtLayerRef] = Field(default_factory=dict)


_SKIN_ID_PATTERN = re.compile(r"^[a-z][a-z0-9_-]{0,31}$")
_THEME_ID_PATTERN = re.compile(r"^[a-z0-9][a-z0-9_-]{0,31}$")
MAX_MAP_SKINS = 8


class MapSkinStylePatch(CamelModel):
    """What a look changes in `style.json`: theme values, label styling and power colours.

    Province placements and coast tags are never patched, so every look of a map keeps the
    same layout. Each entry is merged over the pack's own `style.json` by
    `domain.map_skins.apply_skin_style`, which also rejects keys the style layer does not have.
    """

    theme: dict[str, Any] = Field(default_factory=dict)
    typography: dict[ProvinceType, dict[str, Any]] = Field(default_factory=dict)
    powers: dict[PowerId, dict[str, Any]] = Field(default_factory=dict)


class MapSkinDef(CamelModel):
    """One look of a map: art slots that replace the pack's, plus a style patch.

    An art slot the look leaves out keeps the pack's own art for that slot. The map is drawn in
    a look when the player's interface theme is one of its `themes`. When several looks name one
    theme, the first is that theme's own and the player can pick another in Display Settings.
    """

    id: str
    name: str = Field(min_length=1, max_length=40)
    # Interface themes (`DisplayPrefs.theme`, e.g. "1901") that draw this map in this look.
    themes: list[str] = Field(default_factory=list, max_length=8)
    art: MapArtLayers = Field(default_factory=MapArtLayers)
    style: MapSkinStylePatch = Field(default_factory=MapSkinStylePatch)

    @model_validator(mode="after")
    def _check_id(self) -> "MapSkinDef":
        if not _SKIN_ID_PATTERN.match(self.id):
            raise ValueError(f"Invalid map look id '{self.id}'.")
        for theme in self.themes:
            if not _THEME_ID_PATTERN.match(theme):
                raise ValueError(f"Map look '{self.id}' names an invalid theme '{theme}'.")
        return self


class MapManifest(CamelModel):
    schema_version: int = 1
    id: str
    version: str = "1.0.0"
    name: str
    view_box: MapViewBox
    victory_centers: int = 18
    start_season: str = "Spring"
    start_year: int = 1901
    layers: MapLayerRefs
    # The map's looks, each drawn for the interface themes it names (never game state).
    skins: list[MapSkinDef] = Field(default_factory=list)
    # The look for a theme no look names; None means the pack's own art and style.
    default_skin: str | None = None

    @model_validator(mode="after")
    def _check_skins(self) -> "MapManifest":
        if len(self.skins) > MAX_MAP_SKINS:
            raise ValueError(f"A map may have at most {MAX_MAP_SKINS} looks.")
        ids = [skin.id for skin in self.skins]
        if len(set(ids)) != len(ids):
            raise ValueError("Map look ids must be unique.")
        if self.default_skin is not None and self.default_skin not in ids:
            raise ValueError(f"Default look '{self.default_skin}' is not one of the map's looks.")
        return self


class PowerIdentity(CamelModel):
    id: PowerId
    name: str
    short_name: str
    adjective: str


class ProvinceNodeDef(CamelModel):
    id: str
    name: str
    type: ProvinceType
    is_supply_center: bool = False
    home_power: PowerId | None = None
    coasts: list[str] = Field(default_factory=list)
    army_adj: list[str] = Field(default_factory=list)
    fleet_adj: dict[str, list[str]] = Field(default_factory=dict)


class StartingUnitDef(CamelModel):
    id: str
    power: PowerId
    unit_type: UnitType
    province: str
    coast: str | None = None


class NodeLayer(CamelModel):
    powers: list[PowerIdentity]
    provinces: dict[str, ProvinceNodeDef]
    starting_units: list[StartingUnitDef]

    @model_validator(mode="after")
    def _validate_consistency(self) -> "NodeLayer":
        if len(self.powers) < 2:
            raise ValueError("NodeLayer must declare at least 2 powers.")
        power_ids: set[str] = set()
        for power in self.powers:
            if power.id in power_ids:
                raise ValueError(f"Duplicate power id '{power.id}' in NodeLayer.")
            power_ids.add(power.id)

        for key, prov in self.provinces.items():
            if not _PROVINCE_ID_PATTERN.match(prov.id) or key != prov.id:
                raise ValueError(
                    f"Province '{key}' / '{prov.id}' must be a matching 3-char uppercase code."
                )
            if prov.home_power is not None and prov.home_power not in power_ids:
                raise ValueError(
                    f"Province '{prov.id}' homePower '{prov.home_power}' is not a declared power."
                )

        for unit in self.starting_units:
            if unit.power not in power_ids:
                raise ValueError(
                    f"Starting unit '{unit.id}' power '{unit.power}' is not a declared power."
                )
            if unit.province not in self.provinces:
                raise ValueError(
                    f"Starting unit '{unit.id}' references unknown province '{unit.province}'."
                )
        return self


class ProvinceBorderGeometry(CamelModel):
    path: str
    hit_path: str | None = None
    coast_paths: dict[str, str] | None = None


class ImpassableShapeDef(CamelModel):
    id: str
    kind: Literal["path", "polygon"]
    geometry: str
    transform: str | None = None


class GeoBBoxDef(CamelModel):
    """A longitude and latitude box, in degrees."""

    min_lon: float = Field(ge=-180, le=180)
    min_lat: float = Field(ge=-90, le=90)
    max_lon: float = Field(ge=-180, le=180)
    max_lat: float = Field(ge=-90, le=90)

    @model_validator(mode="after")
    def _check_order(self) -> "GeoBBoxDef":
        if self.min_lon >= self.max_lon or self.min_lat >= self.max_lat:
            raise ValueError("A crop's minimum longitude and latitude must be below its maximum.")
        return self


class MapCropDef(CamelModel):
    """The Natural Earth crop a Map Studio map was drawn from.

    Studio rebuilds the locked coastline from it when the map is reopened. The game never reads it.
    """

    bbox: GeoBBoxDef
    resolution: Literal["110m", "50m", "10m"]
    max_vertices: int = Field(ge=3, le=20000)
    # The reference layers that steer borders between provinces.
    layers: list[Literal["rivers", "borders", "admin1", "glaciated"]] = Field(
        default_factory=list, max_length=4
    )


class GeometryLayer(CamelModel):
    provinces: dict[str, ProvinceBorderGeometry]
    impassable_shapes: list[ImpassableShapeDef] = Field(default_factory=list)
    # None for bundled maps and maps not made from a world crop.
    crop: MapCropDef | None = None


class HatchPatternDef(CamelModel):
    """Lines laid over a power's territory fill ("hatching and tint")."""

    kind: Literal["hatch"] = "hatch"
    angle: float = 45.0
    # Distance between lines and line width, in map units.
    spacing: float = Field(default=6.0, gt=0, le=64)
    width: float = Field(default=1.0, gt=0, le=32)
    # Defaults to the power's `borderColor`.
    color: str | None = None
    opacity: float = Field(default=0.6, ge=0, le=1)


_HEX_COLOR = r"^#[0-9a-fA-F]{6}$"


class FlagDesignDef(CamelModel):
    """A flag picked in Map Studio's designer, drawn by the client from these choices.

    The colours are written into SVG markup, so only plain hex colours are accepted.
    """

    pattern: Literal[
        "vertical-tricolor",
        "horizontal-tricolor",
        "bicolor-horizontal",
        "nordic-cross",
        "saltire",
        "canton",
    ]
    primary_color: str = Field(pattern=_HEX_COLOR)
    secondary_color: str = Field(pattern=_HEX_COLOR)
    tertiary_color: str = Field(pattern=_HEX_COLOR)
    emblem: Literal["none", "star", "crown", "shield"]
    emblem_color: str = Field(pattern=_HEX_COLOR)


class PowerStyleDef(CamelModel):
    color: str
    fill_color: str
    border_color: str
    light_bg: str
    flag: ArtLayerRef | None = None
    # Drawn in place of `flag` when set.
    flag_design: FlagDesignDef | None = None
    ui_color: str | None = None
    fill_opacity: float | None = None
    hover_opacity: float | None = None
    shift_opacity: float | None = None
    # Lines drawn over the power's fill; None is a plain tint.
    pattern: HatchPatternDef | None = None
    # Colour of the power's move arrows; defaults to `color`.
    arrow_color: str | None = None
    # Colour of the power's `territoryWash` along its frontier; defaults to `fill_color`.
    wash_color: str | None = None


class MapNameWrapDef(CamelModel):
    after: int
    leading: float
    size2: float | None = None
    spacing2: float | None = None


class MapNamePlacementDef(CamelModel):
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
    # For a look that sets its names on curves (`typography.curved`): how far the middle of the
    # name falls below its ends (negative rises above them), and its letter spacing there.
    bend: float | None = None
    bend_spacing: float | None = None


class ProvinceStyleDef(CamelModel):
    unit: tuple[float, float]
    star: tuple[float, float] | None = None
    dislodged: tuple[float, float] | None = None
    coasts: dict[str, tuple[float, float]] | None = None
    name: MapNamePlacementDef | None = None
    short_name: str | None = None


class CoastTagDef(CamelModel):
    id: str
    text: str
    svg: str


class StyleLayer(CamelModel):
    theme: MapThemeDef
    typography: dict[ProvinceType, NameTypographyDef]
    powers: dict[PowerId, PowerStyleDef]
    provinces: dict[str, ProvinceStyleDef]
    coast_tags: list[CoastTagDef] = Field(default_factory=list)


class OpeningSourceDef(CamelModel):
    title: str
    author: str
    url: str


class OpeningRelationDef(CamelModel):
    kind: Literal["against", "with"]
    power: PowerId


class OpeningDef(CamelModel):
    id: str
    power: PowerId
    name: str
    orders: list[str]
    approach: Literal["standard", "defensive", "flexible", "aggressive", "gambit"]
    relations: list[OpeningRelationDef] = Field(default_factory=list)
    popularity: float | None = None
    strengths: list[str] = Field(default_factory=list)
    weaknesses: list[str] = Field(default_factory=list)
    follow_up: str | None = None
    sources: list[OpeningSourceDef] = Field(default_factory=list)


class OpeningsLayer(CamelModel):
    openings: list[OpeningDef] = Field(default_factory=list)
