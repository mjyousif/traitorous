/**
 * The wooden desk under the map and the vignette inside its frame, painted once into a canvas.
 *
 * As CSS (three gradients and two blurred inset shadows) they were redrawn for every frame of a
 * pan or zoom when the browser had no GPU to composite with: Firefox's software renderer spent
 * most of each frame on them, and the board moved at 13–20 fps (#621). An image of the same thing
 * costs almost nothing to redraw. Each painter here reproduces the CSS it replaced, so the board
 * looks the same.
 */

/** An RGBA colour, with alpha from 0 to 1. */
export type Rgba = readonly [number, number, number, number];
export type GradientStop = readonly [offset: number, color: Rgba];

/** The desk's base colour, also the container's own background until the image is ready. */
export const DESK_COLOR = '#1c0b06';

export interface DeskPalette {
  base: string;
  grain: readonly GradientStop[];
  seam: Rgba;
  vignette: readonly GradientStop[];
  /** Edge shadow inside the desk canvas itself. */
  deskShadow: string;
  /** Brass hairline along the top edge of the desk. */
  topRule: string;
  /** Inner shadow darkening the map's edges inside its frame, or null for no edge vignette. */
  frameShadow: { blur: number; color: string } | null;
}

const DEFAULT_DESK: DeskPalette = {
  base: DESK_COLOR,
  grain: [
    [0, [36, 14, 7, 1]],
    [48 / 144, [45, 18, 10, 1]],
    [96 / 144, [26, 9, 5, 1]],
    [1, [36, 14, 7, 1]],
  ],
  seam: [64, 24, 13, 0.25],
  vignette: [
    [0, [255, 214, 153, 0.08]],
    [0.68, [18, 6, 3, 0.55]],
    [1, [5, 2, 1, 0.92]],
  ],
  deskShadow: 'rgba(0,0,0,0.85)',
  topRule: 'rgba(212,163,73,0.22)',
  frameShadow: { blur: 42, color: 'rgba(8,3,1,0.78)' },
};

/** 1901's umber desk matching its sidebars (#241910 / #1c130b), with no frame shadow over Lamplit. */
const UMBER_DESK: DeskPalette = {
  base: '#1c130b',
  grain: [
    [0, [30, 21, 13, 1]],
    [48 / 144, [38, 26, 16, 1]],
    [96 / 144, [24, 16, 10, 1]],
    [1, [30, 21, 13, 1]],
  ],
  seam: [62, 45, 29, 0.24],
  vignette: [
    [0, [230, 196, 122, 0.05]],
    [0.7, [24, 16, 10, 0.35]],
    [1, [12, 8, 5, 0.68]],
  ],
  deskShadow: 'rgba(0,0,0,0.65)',
  topRule: 'rgba(201,160,74,0.24)',
  frameShadow: null,
};

/** The desk palette for the active `data-theme` on `<html>`. */
export function deskPaletteForTheme(theme: string | undefined): DeskPalette {
  return theme === '1901' ? UMBER_DESK : DEFAULT_DESK;
}

const currentTheme = (ctx: CanvasRenderingContext2D): string | undefined =>
  ctx.canvas.ownerDocument?.documentElement?.dataset?.theme;

const rgba = ([r, g, b, a]: Rgba) => `rgba(${r},${g},${b},${a})`;

/**
 * Gradient stops spaced closely enough that a canvas gives the colours CSS would.
 *
 * CSS blends between two stops in premultiplied alpha; a canvas may blend the plain colours, so a
 * stop fading from a light colour at low alpha to a dark one comes out lighter. Between closely
 * spaced stops computed here in premultiplied alpha, both blends agree.
 */
export function premultipliedStops(
  stops: readonly GradientStop[],
  steps = 24,
): GradientStop[] {
  const out: GradientStop[] = [];
  for (let s = 0; s < stops.length - 1; s++) {
    const [p0, c0] = stops[s];
    const [p1, c1] = stops[s + 1];
    for (let i = s === 0 ? 0 : 1; i <= steps; i++) {
      const t = i / steps;
      const a = c0[3] + (c1[3] - c0[3]) * t;
      const channel = (k: number) => {
        const pm = c0[k] * c0[3] + (c1[k] * c1[3] - c0[k] * c0[3]) * t;
        return a > 0 ? Math.round(pm / a) : 0;
      };
      out.push([
        p0 + (p1 - p0) * t,
        [channel(0), channel(1), channel(2), Number(a.toFixed(4))],
      ]);
    }
  }
  return out;
}

/**
 * An inset `box-shadow` (no offset, no spread) over the box `x, y, w, h`. A canvas shadow's
 * `shadowBlur` and a CSS blur radius describe the same Gaussian (sigma = blur / 2).
 */
function insetShadow(
  ctx: CanvasRenderingContext2D,
  box: { x: number; y: number; w: number; h: number },
  blur: number,
  color: string,
) {
  const { x, y, w, h } = box;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  // A ring around the box, outside the clip: only its shadow, falling inwards, is drawn.
  const pad = blur * 3 + 10;
  ctx.beginPath();
  ctx.rect(x - pad, y - pad, w + 2 * pad, h + 2 * pad);
  ctx.rect(x, y, w, h);
  ctx.shadowColor = color;
  ctx.shadowBlur = blur;
  ctx.fillStyle = '#000';
  ctx.fill('evenodd');
  ctx.restore();
}

/** One wood-grain band, in CSS pixels. */
const GRAIN_PERIOD = 144;
/** The plank seams: a dark line `SEAM_WIDTH` wide every `SEAM_PERIOD`, in CSS pixels. */
const SEAM_PERIOD = 16;
const SEAM_WIDTH = 2;

function tile(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
): CanvasRenderingContext2D | null {
  const canvas = ctx.canvas.ownerDocument.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  return canvas.getContext('2d');
}

/**
 * The desk at `w` x `h` device pixels, `dpr` device pixels to the CSS pixel. From the bottom up:
 * the grain bands (rising from the bottom edge), the plank seams (from the left edge), a warm-to-
 * dark vignette centred at 50% 48% and reaching the farthest corner, a dark inset shadow, and a
 * thin brass line along the top.
 */
export function paintDesk(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  dpr: number,
): void {
  const palette = deskPaletteForTheme(currentTheme(ctx));
  ctx.fillStyle = palette.base;
  ctx.fillRect(0, 0, w, h);

  const grainH = Math.round(GRAIN_PERIOD * dpr);
  const grain = tile(ctx, 1, grainH);
  if (grain) {
    const g = grain.createLinearGradient(0, grainH, 0, 0);
    for (const [offset, color] of palette.grain) {
      g.addColorStop(offset, rgba(color));
    }
    grain.fillStyle = g;
    grain.fillRect(0, 0, 1, grainH);
    const pattern = ctx.createPattern(grain.canvas, 'repeat');
    if (pattern) {
      ctx.save();
      // The bands rise from the bottom edge, as `repeating-linear-gradient(0deg, ...)` does.
      ctx.translate(0, h % grainH);
      ctx.fillStyle = pattern;
      ctx.fillRect(0, -grainH, w, h + grainH);
      ctx.restore();
    }
  }

  const seams = tile(ctx, SEAM_PERIOD * dpr, 1);
  if (seams) {
    seams.fillStyle = rgba(palette.seam);
    seams.fillRect(0, 0, SEAM_WIDTH * dpr, 1);
    const pattern = ctx.createPattern(seams.canvas, 'repeat');
    if (pattern) {
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, w, h);
    }
  }

  const cx = w * 0.5;
  const cy = h * 0.48;
  const radius = Math.hypot(Math.max(cx, w - cx), Math.max(cy, h - cy));
  const vignette = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
  for (const [offset, color] of premultipliedStops(palette.vignette)) {
    vignette.addColorStop(offset, rgba(color));
  }
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, w, h);

  insetShadow(ctx, { x: 0, y: 0, w, h }, 85 * dpr, palette.deskShadow);
  ctx.fillStyle = palette.topRule;
  ctx.fillRect(0, 0, w, 2 * dpr);
}

/**
 * The shadow inside the map's frame, at `w` x `h` device pixels (the frame's padding box: its
 * brass border stays CSS, which is cheap). It darkens the edges of the board under it.
 */
export function paintFrameShadow(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  dpr: number,
): void {
  ctx.clearRect(0, 0, w, h);
  const shadow = deskPaletteForTheme(currentTheme(ctx)).frameShadow;
  if (!shadow) return;
  insetShadow(ctx, { x: 0, y: 0, w, h }, shadow.blur * dpr, shadow.color);
}
