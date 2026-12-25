"""How a map look is drawn (`StyleLayer.theme` and `.typography`): inks, washes, arrows, names."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel


class CamelModel(BaseModel):
    """Map packs are written in camelCase, as the browser reads them."""

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class ArrowStyleDef(CamelModel):
    """A look's order arrows. Gameplay colours (errors, warnings, outcomes) are never changed."""

    # Multiplies every arrow's stroke width (and so its head).
    width_scale: float = Field(default=1.0, gt=0, le=4)
    # Hand-drawn wobble: the largest sideways shift of the line, in map units. Baked into the
    # path when it is built, never an SVG filter.
    wobble: float = Field(default=0.0, ge=0, le=6)
    # The pale outline under each arrow that keeps it readable over the fills.
    halo: bool = True
    opacity: float = Field(default=1.0, gt=0, le=1)
    # Dash pattern for supports and convoys in place of the standard one.
    support_dasharray: str | None = Field(default=None, max_length=40, pattern=r"^[0-9. ,]+$")


class TerritoryWashDef(CamelModel):
    """An old atlas's hand-tinted borders: a power's colour, strongest along its frontier."""

    # How far the colour reaches in, in map units.
    width: float = Field(default=14.0, gt=0, le=64)
    opacity: float = Field(default=0.8, gt=0, le=1)


class ToneDef(CamelModel):
    """Where a tone takes a country's colour, in Oklab. The hue never changes."""

    # How light it ends up (0 black, 1 white), plus `keep` times how light it was.
    lightness: float = Field(ge=0, le=1)
    keep: float = Field(ge=0, le=1)
    # How colourful it ends up, as a multiple of how colourful it was.
    chroma: float = Field(ge=0, le=3)


class CountryTonesDef(CamelModel):
    """What a look draws in each country's one colour (`PowerStyleDef.color`).

    The browser works the colours out (`frontend/src/utils/countryTones.ts`), so a look can make
    every country lighter, darker or duller, and none of them another colour.
    """

    # Its land; None uses the colour itself.
    land: ToneDef | None = None
    # Its land along the border (`land_paint`, `territory_wash`); None uses the land's.
    edge: ToneDef | None = None
    # Its move arrows; None uses the colour itself.
    arrow: ToneDef | None = None


class LandPaintDef(CamelModel):
    """The land as one painted picture, redrawn only when it changes hands.

    Each country's `land` tone turns to its `edge` tone along the edge of its land, then the
    look's `light` art shades it. Nothing see-through is left over the board, so the picture can
    be rich and the map still zooms quickly.
    """

    # How far the colour at the edge reaches in, in map units.
    wash_width: float = Field(default=12.0, gt=0, le=64)
    wash_opacity: float = Field(default=1.0, gt=0, le=1)
    # Each country's name, laid across its land under the light. None leaves the names out.
    name_ink: str | None = None
    name_opacity: float = Field(default=0.16, gt=0, le=1)
    # The shadow of the groove two powers' border is laid in. None leaves it out.
    groove_ink: str | None = None
    groove_opacity: float = Field(default=0.3, gt=0, le=1)
    # Snow, laid where the look's `snow_*` art for the season says. None leaves it out.
    snow_ink: str | None = None
    snow_opacity: float = Field(default=0.8, gt=0, le=1)


class BorderInkDef(CamelModel):
    color: str
    width: float = Field(gt=0, le=8)


class LandBordersDef(CamelModel):
    """The inks of the look's `borders` art, by who holds the land on each side."""

    # Between two provinces of one power.
    inside: BorderInkDef
    # Where either side is land nobody holds.
    unowned: BorderInkDef
    # Between two powers: strokes laid over each other, widest first.
    front: list[BorderInkDef] = Field(min_length=1, max_length=3)


class HighlightInkDef(CamelModel):
    """A province lit as somewhere the selected unit can go: its tint and its outline."""

    color: str
    opacity: float = Field(gt=0, le=1)
    # Under the pointer. None keeps the same colour.
    hover_color: str | None = None
    hover_opacity: float = Field(gt=0, le=1)
    line: str
    line_width: float = Field(default=3.5, gt=0, le=12)


class HighlightsDef(CamelModel):
    """Where the selected unit can go, and a sea under the pointer. None keeps the standard ink.

    The app reads every entry as a whole, so a look that changes one colour names the rest too.
    """

    # Land, then sea, the unit can move to by itself.
    move: HighlightInkDef | None = None
    move_sea: HighlightInkDef | None = None
    # Land it can reach by convoy, then land that needs another power's fleet (outline only).
    convoy: HighlightInkDef | None = None
    far_convoy: BorderInkDef | None = None
    # A sea under the pointer with no unit selected.
    sea_hover: str | None = None
    sea_hover_opacity: float = Field(default=0.22, gt=0, le=1)


class SupplyPinDef(CamelModel):
    """Supply centres as enamelled pins, in the owner's piece colour."""

    rim: str
    # The rim's shaded edge.
    rim_shade: str
    # The face and star of a centre nobody holds, and the star of one somebody does.
    empty_face: str
    empty_star: str
    star: str


class MapThemeDef(CamelModel):
    parchment: str = "#efd3b0"
    neutral_fill: str = "#f4d7b5"
    neutral_hover_fill: str = "#fffbeb"
    sea_fill: str = "#9ec5d6"
    void_fill: str | None = None
    # The open sea's colour in the look's background art, for drawings made without that art
    # (the lobby's mini-maps). None keeps the mini-map's own sage.
    sea_backdrop: str | None = None
    default_fill_opacity: float = 0.48
    default_hover_opacity: float = 0.68
    default_shift_opacity: float = 0.54
    render_native_borders: bool | None = None
    border_color: str = "#2f2a24"
    border_width: float = 1.2
    sea_border_color: str = "#4b6c80"
    sea_border_width: float = 1.0
    sea_border_dasharray: str = "5 4"
    impassable_stripe_color: str = "#000000"
    impassable_stripe_opacity: float = 0.14
    # The flat stone a thumbnail paints impassable land in, where the board shows the look's
    # art. None keeps the mini map's own pale stone.
    impassable_fill: str | None = None
    # How order arrows are drawn; None keeps the standard arrows.
    arrows: ArrowStyleDef | None = None
    # How the look tones each country's colour; None draws its land in the colour itself.
    country_tones: CountryTonesDef | None = None
    # Colour washed inward from each power's frontier; None keeps the plain tint.
    territory_wash: TerritoryWashDef | None = None
    # Paints the land as one picture; None tints the background art through the province shapes.
    land_paint: LandPaintDef | None = None
    # Inks for the `borders` art; a look with that art sets them.
    land_borders: LandBordersDef | None = None
    # None keeps the standard green and blue.
    highlights: HighlightsDef | None = None
    # None keeps the standard stars.
    supply_pin: SupplyPinDef | None = None


class SupplyNameDef(CamelModel):
    """How the names of supply centres differ from the other names of their type."""

    font_weight: int | None = None
    uppercase: bool | None = None
    size_scale: float | None = Field(default=None, ge=0.5, le=2)
    letter_spacing: float | None = Field(default=None, ge=0, le=10)


class NameTypographyDef(CamelModel):
    font_style: Literal["normal", "italic"]
    font_weight: int
    uppercase: bool
    halo: bool
    # One size and letter spacing for every abbreviation of this type, so short
    # codes read alike even where the full names are set at different sizes.
    abbreviation_size: float | None = None
    abbreviation_spacing: float | None = None
    # A CSS font-family list for these names; None keeps the app's map font.
    font_family: str | None = Field(default=None, max_length=200, pattern=r"^[A-Za-z0-9 ,'\"_-]+$")
    # The names' ink and the halo behind them; None keeps the app's black ink and paper halo.
    # A dark look sets light ink, or the names would vanish into its land.
    color: str | None = None
    halo_color: str | None = None
    # How wide the halo's stroke is, in map units, half of it behind the letters. None keeps 2.6.
    halo_width: float | None = Field(default=None, gt=0, le=12)
    # Multiplies each name's own size, for a font that runs larger or smaller than the app's.
    size_scale: float | None = Field(default=None, ge=0.5, le=2)
    # Letter spacing for names whose placement sets none.
    letter_spacing: float | None = Field(default=None, ge=0, le=10)
    # Supply centres, set apart from their neighbours. None draws them like the rest.
    supply_center: SupplyNameDef | None = None
    # Sets each name along its placement's `bend`, spread by its `bendSpacing`.
    curved: bool = False
