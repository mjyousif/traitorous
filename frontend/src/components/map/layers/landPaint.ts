import { parsePath } from '../../../map/splitLongStrokes';
import type { LandPaintDef, MapViewBox } from '../../../types/mapPack';
import { drawCountryName, fitCountryName, type NameFit } from './countryNames';

/** One power's land: its colour, the colour along its edge, and the outlines of its provinces. */
export interface PaintedLand {
  fill: string;
  wash: string;
  paths: string[];
  /** The ones among them that are the power's home land, where its name reads best. */
  homePaths: string[];
  /** The country's name, laid across its land when the look asks for names. */
  name: string;
}

export interface LandPainting {
  /** The still picture of the sea and of land nobody holds. */
  background: string;
  /** The light on the land, laid over the colours in hard light. */
  light: string;
  bounds: MapViewBox;
  lands: PaintedLand[];
  /** Borders where two owners meet (or an owner and unowned land), sunk into the ground. */
  fronts: string[];
  paint: LandPaintDef;
  /** The names' CSS font family. */
  fontFamily: string;
}

/** The painted picture is a photograph-like image, so JPEG; every browser can write it. */
const PICTURE_TYPE = 'image/jpeg';
const PICTURE_QUALITY = 0.92;

export const DEFAULT_WASH_WIDTH = 12;
/**
 * The wash fades as a sum of three shadows, in multiples of its width: together they follow
 * `exp(-distance / width)`, which one blur does not.
 */
const WASH_BLURS = [3.67, 1.67, 0.67];
/** Pixels per map unit of the wash. It is soft, so it needs no more. */
const WASH_SCALE = 1;

/** The groove a front is laid in, as strokes over each other: width and share of its opacity. */
const GROOVE = [
  { width: 5.4, share: 0.65 },
  { width: 3.4, share: 1 },
];
const DEFAULT_GROOVE_OPACITY = 0.3;

type Ctx = CanvasRenderingContext2D;

function makeCanvas(width: number, height: number): Ctx {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No 2D canvas');
  return ctx;
}

async function loadPicture(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return createImageBitmap(await response.blob());
}

/** Lets the browser draw a frame and take input between two steps of the painting. */
async function breathe(signal: AbortSignal) {
  await new Promise((resolve) => setTimeout(resolve));
  signal.throwIfAborted();
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The map-unit box around some land, grown by `margin` and kept to whole units. */
function landBox(paths: string[], margin: number, bounds: MapViewBox): Box {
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
function boxCanvas(box: Box, scale: number): Ctx {
  const ctx = makeCanvas(
    Math.ceil(box.width * scale),
    Math.ceil(box.height * scale),
  );
  ctx.setTransform(scale, 0, 0, scale, -box.x * scale, -box.y * scale);
  // Closes the hairline seams between neighbouring provinces.
  ctx.lineWidth = 1;
  return ctx;
}

/** Map units per cell of the grid a name is fitted on. */
const NAME_CELL = 4;
/** The smallest name worth drawing and the largest that stays quiet, in map units. */
const NAME_SIZES = { min: 17, max: 100 };

/** Where a country's name goes on its land, in map units. */
function placeName(land: PaintedLand, shapes: Path2D[], bounds: MapViewBox) {
  const box = landBox(land.paths, NAME_CELL, bounds);
  const ctx = boxCanvas(box, 1 / NAME_CELL);
  for (const shape of shapes) {
    ctx.fill(shape);
    ctx.stroke(shape);
  }
  ctx.fillStyle = '#ffffff';
  for (const d of land.homePaths) ctx.fill(new Path2D(d));
  const { width, height } = ctx.canvas;
  const { data } = ctx.getImageData(0, 0, width, height);
  const cells = new Uint8Array(width * height);
  // Home land is drawn in white, so the red channel tells it apart.
  for (let i = 0; i < cells.length; i++) {
    if (data[i * 4 + 3] > 127) cells[i] = data[i * 4] > 127 ? 2 : 1;
  }
  const fit = fitCountryName({ cells, width, height }, land.name.length, {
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
function paintWash(
  land: PaintedLand,
  shapes: Path2D[],
  width: number,
  bounds: MapViewBox,
) {
  const box = landBox(land.paths, width * 5, bounds);
  const outside = boxCanvas(box, WASH_SCALE);
  const { width: w, height: h } = outside.canvas;
  outside.fillRect(box.x, box.y, box.width, box.height);
  outside.globalCompositeOperation = 'destination-out';
  for (const shape of shapes) {
    outside.fill(shape);
    outside.stroke(shape);
  }

  const band = makeCanvas(w, h);
  band.shadowColor = land.wash;
  // Only the shadows land on the canvas: the shape itself is drawn off its side.
  band.shadowOffsetX = w * 2;
  for (const blur of WASH_BLURS) {
    band.shadowBlur = blur * width * WASH_SCALE;
    band.drawImage(outside.canvas, -w * 2, 0);
  }
  return { canvas: band.canvas, box };
}

/**
 * Paints the whole board as one opaque picture: every power's colour, deepening along the edge of
 * its land, its name, and the light over all of it, laid on the still picture of the sea.
 *
 * Doing this once when land changes hands costs less than blending colours over the terrain on
 * every frame of a zoom, and lets the light work on the colours themselves.
 */
export async function paintLand(
  painting: LandPainting,
  signal: AbortSignal,
): Promise<Blob> {
  const { bounds, lands, paint } = painting;
  const [background, light] = await Promise.all([
    loadPicture(painting.background, signal),
    loadPicture(painting.light, signal),
  ]);
  signal.throwIfAborted();
  const board = makeCanvas(light.width, light.height);
  const { width, height } = board.canvas;
  const toMap = () =>
    board.setTransform(
      width / bounds.width,
      0,
      0,
      height / bounds.height,
      (-bounds.x * width) / bounds.width,
      (-bounds.y * height) / bounds.height,
    );
  const toPixels = () => board.setTransform(1, 0, 0, 1, 0, 0);

  toMap();
  board.lineWidth = 0.6;
  const all = new Path2D();
  const shapes = lands.map((land) => land.paths.map((d) => new Path2D(d)));
  lands.forEach((land, i) => {
    board.fillStyle = land.fill;
    board.strokeStyle = land.fill;
    for (const shape of shapes[i]) {
      all.addPath(shape);
      board.fill(shape);
      board.stroke(shape);
    }
  });

  board.globalAlpha = paint.washOpacity ?? 1;
  for (const [i, land] of lands.entries()) {
    const washWidth = paint.washWidth ?? DEFAULT_WASH_WIDTH;
    const { canvas, box } = paintWash(land, shapes[i], washWidth, bounds);
    // Kept to its own land: it would tint the neighbours' edges too.
    board.save();
    const own = new Path2D();
    for (const shape of shapes[i]) own.addPath(shape);
    board.clip(own);
    board.drawImage(canvas, box.x, box.y, box.width, box.height);
    board.restore();
    await breathe(signal);
  }
  board.globalAlpha = 1;

  if (paint.nameInk) {
    const font = (size: number) => `500 ${size}px ${painting.fontFamily}`;
    // The canvas would fall back to another font without waiting for this one.
    await document.fonts?.load(font(48)).catch(() => []);
    signal.throwIfAborted();
    board.fillStyle = paint.nameInk;
    board.globalAlpha = paint.nameOpacity ?? 0.16;
    lands.forEach((land, i) => {
      const fit = placeName(land, shapes[i], bounds);
      if (fit) drawCountryName(board, land.name, fit, font);
    });
    board.globalAlpha = 1;
    await breathe(signal);
  }

  toPixels();
  board.globalCompositeOperation = 'hard-light';
  board.drawImage(light, 0, 0);
  light.close();
  board.globalCompositeOperation = 'source-over';
  await breathe(signal);

  toMap();
  if (paint.grooveInk) {
    const grooves = new Path2D(painting.fronts.join(''));
    board.strokeStyle = paint.grooveInk;
    board.lineJoin = 'round';
    board.lineCap = 'round';
    for (const { width: lineWidth, share } of GROOVE) {
      board.lineWidth = lineWidth;
      board.globalAlpha =
        (paint.grooveOpacity ?? DEFAULT_GROOVE_OPACITY) * share;
      board.stroke(grooves);
    }
    board.globalAlpha = 1;
  }

  board.globalCompositeOperation = 'destination-in';
  board.fill(all);
  board.globalCompositeOperation = 'destination-over';
  toPixels();
  board.drawImage(background, 0, 0, width, height);
  background.close();
  await breathe(signal);

  const blob = await new Promise<Blob | null>((resolve) =>
    board.canvas.toBlob(resolve, PICTURE_TYPE, PICTURE_QUALITY),
  );
  // Safari frees a canvas's memory only once it is empty.
  board.canvas.width = 0;
  if (!blob) throw new Error('The painted map could not be saved as a picture');
  signal.throwIfAborted();
  return blob;
}
