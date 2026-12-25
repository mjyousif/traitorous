import { parsePath } from '../../../map/splitLongStrokes';
import type { MapViewBox } from '../../../types/mapPack';
import { fitCountryName, type NameFit } from './countryNames';

/** One power's land, or land nobody holds: its colour and the outlines of its provinces. */
export interface PaintedLand {
  fill: string;
  /** The colour along the edge of its land. Land nobody holds has none. */
  wash?: string;
  paths: string[];
  /** The ones among them that are the power's home land, where its name reads best. */
  homePaths?: string[];
  /** The country's name, laid across its land when the look asks for names. */
  name?: string;
}

/** A soft band of colour along the edge of one power's land, and where on the map it lies. */
export interface Wash {
  canvas: HTMLCanvasElement;
  box: MapViewBox;
}

export type Ctx = CanvasRenderingContext2D;

/**
 * The wash fades as a sum of three shadows, in multiples of its width: together they follow
 * `exp(-distance / width)`, which one blur does not.
 */
const WASH_BLURS = [3.67, 1.67, 0.67];
/** Pixels per map unit of the wash. It is soft, so it needs no more, even in a close-up. */
const WASH_SCALE = 1;

/** Map units per cell of the grid a name is fitted on. */
const NAME_CELL = 4;
/** The smallest name worth drawing and the largest that stays quiet, in map units. */
const NAME_SIZES = { min: 17, max: 100 };

export function makeCanvas(width: number, height: number): Ctx {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No 2D canvas');
  return ctx;
}

/** Safari frees a canvas's memory only once it is empty. */
export function dropCanvas(canvas: HTMLCanvasElement) {
  canvas.width = 0;
  canvas.height = 0;
}

/** Draws in map units from here on: `box` of the map fills the whole canvas. */
export function drawInMapUnits(ctx: Ctx, box: MapViewBox) {
  const across = ctx.canvas.width / box.width;
  const down = ctx.canvas.height / box.height;
  ctx.setTransform(across, 0, 0, down, -box.x * across, -box.y * down);
}

/** The map-unit box around some outlines, grown by `margin` and kept to whole units. */
export function outlineBox(
  paths: readonly string[],
  margin: number,
  bounds: MapViewBox,
): MapViewBox {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const d of paths) {
    const outline = parsePath(d);
    if (!outline) return bounds;
    for (const { start, segs } of outline) {
      for (const point of [start, ...segs.map((seg) => seg.args)]) {
        for (let i = 0; i + 1 < point.length; i += 2) {
          x0 = Math.min(x0, point[i]);
          x1 = Math.max(x1, point[i]);
          y0 = Math.min(y0, point[i + 1]);
          y1 = Math.max(y1, point[i + 1]);
        }
      }
    }
  }
  const x = Math.floor(x0 - margin);
  const y = Math.floor(y0 - margin);
  return {
    x,
    y,
    width: Math.ceil(x1 + margin) - x,
    height: Math.ceil(y1 + margin) - y,
  };
}

/** A canvas over `box` at `scale` pixels per map unit, drawn on in map units. */
function boxCanvas(box: MapViewBox, scale: number): Ctx {
  const ctx = makeCanvas(
    Math.ceil(box.width * scale),
    Math.ceil(box.height * scale),
  );
  ctx.setTransform(scale, 0, 0, scale, -box.x * scale, -box.y * scale);
  // Closes the hairline seams between neighbouring provinces.
  ctx.lineWidth = 1;
  return ctx;
}

/** Where a country's name goes on its land, in map units, or null when none fits. */
export function placeName(
  { paths, homePaths = [], name }: PaintedLand,
  shapes: readonly Path2D[],
  bounds: MapViewBox,
): NameFit | null {
  if (!name) return null;
  const box = outlineBox(paths, NAME_CELL, bounds);
  const ctx = boxCanvas(box, 1 / NAME_CELL);
  for (const shape of shapes) {
    ctx.fill(shape);
    ctx.stroke(shape);
  }
  ctx.fillStyle = '#ffffff';
  for (const d of homePaths) ctx.fill(new Path2D(d));
  const { width, height } = ctx.canvas;
  const { data } = ctx.getImageData(0, 0, width, height);
  const cells = new Uint8Array(width * height);
  // Home land is drawn in white, so the red channel tells it apart.
  for (let i = 0; i < cells.length; i++) {
    if (data[i * 4 + 3] > 127) cells[i] = data[i * 4] > 127 ? 2 : 1;
  }
  const fit = fitCountryName({ cells, width, height }, name.length, {
    min: NAME_SIZES.min / NAME_CELL,
    max: NAME_SIZES.max / NAME_CELL,
  });
  if (!fit) return null;
  const toMap = ([x, y]: NameFit['start']) =>
    [(x + 0.5) * NAME_CELL + box.x, (y + 0.5) * NAME_CELL + box.y] as const;
  return {
    start: toMap(fit.start),
    control: toMap(fit.control),
    end: toMap(fit.end),
    size: fit.size * NAME_CELL,
  };
}

/**
 * The colour along the edge of one power's land, fading inward. It is the shadow of everything
 * outside the land, cast inward, because Safari has no canvas `filter`.
 */
export function paintWash(
  paths: readonly string[],
  shapes: readonly Path2D[],
  colour: string,
  width: number,
  bounds: MapViewBox,
): Wash {
  const box = outlineBox(paths, width * 5, bounds);
  const outside = boxCanvas(box, WASH_SCALE);
  const { width: w, height: h } = outside.canvas;
  outside.fillRect(box.x, box.y, box.width, box.height);
  outside.globalCompositeOperation = 'destination-out';
  for (const shape of shapes) {
    outside.fill(shape);
    outside.stroke(shape);
  }

  const band = makeCanvas(w, h);
  band.shadowColor = colour;
  // Only the shadows land on the canvas: the shape itself is drawn off its side.
  band.shadowOffsetX = w * 2;
  for (const blur of WASH_BLURS) {
    band.shadowBlur = blur * width * WASH_SCALE;
    band.drawImage(outside.canvas, -w * 2, 0);
  }
  dropCanvas(outside.canvas);
  return { canvas: band.canvas, box };
}
