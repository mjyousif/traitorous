import type { CountryColors, CountryTones, Tone } from '../types/mapLook';
import { hexToLinearRgb } from './colorDifference';

/** A colour in Oklab, where equal steps look equal and a hue keeps its name as it gets lighter. */
type Oklab = [lightness: number, a: number, b: number];
type Rgb = [number, number, number];

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
/** How light a country's colour must be to read as a line or a word on the app's dark panels. */
const PANEL_LIGHTNESS = 0.62;

function toOklab([r, g, b]: Rgb): Oklab {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function toLinearRgb([L, a, b]: Oklab): Rgb {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

function toHex(rgb: Rgb): string {
  const bytes = rgb.map((linear) => {
    const c = Math.min(1, Math.max(0, linear));
    const srgb = c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;
    return Math.round(srgb * 255)
      .toString(16)
      .padStart(2, '0');
  });
  return `#${bytes.join('')}`;
}

const onScreen = (rgb: Rgb) => rgb.every((c) => c > -1e-4 && c < 1 + 1e-4);

/** `color` moved to `tone`, in its own hue. As colourful as asked, or as a screen can show. */
export function toneColor(color: string, tone: Tone): string {
  if (!HEX.test(color)) return color;
  const [own, a, b] = toOklab(hexToLinearRgb(color));
  const lightness = Math.min(1, Math.max(0, tone.lightness + tone.keep * own));
  const at = (chroma: number) =>
    toLinearRgb([lightness, a * chroma, b * chroma]);
  if (onScreen(at(tone.chroma))) return toHex(at(tone.chroma));
  let [shown, hidden] = [0, tone.chroma];
  for (let i = 0; i < 16; i++) {
    const middle = (shown + hidden) / 2;
    if (onScreen(at(middle))) shown = middle;
    else hidden = middle;
  }
  return toHex(at(shown));
}

/** `color` for a line or a word on a dark panel: lighter if it is too dark to see there. */
function panelColor(color: string): string {
  if (!HEX.test(color)) return color;
  const [own] = toOklab(hexToLinearRgb(color));
  return own >= PANEL_LIGHTNESS
    ? color
    : toneColor(color, { lightness: PANEL_LIGHTNESS, keep: 0, chroma: 1 });
}

/** Everything drawn in a country's colour, worked out from that one colour and a look's tones. */
export function countryColors(
  color: string,
  tones?: CountryTones | null,
): CountryColors {
  const { land, edge, arrow } = tones ?? {};
  const fillColor = land ? toneColor(color, land) : color;
  return {
    color,
    fillColor,
    edgeColor: edge ? toneColor(color, edge) : fillColor,
    arrowColor: arrow ? toneColor(color, arrow) : color,
    uiColor: panelColor(color),
  };
}
