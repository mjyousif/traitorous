import type { LandPaintDef } from '../../../types/mapLook';
import type { MapViewBox } from '../../../types/mapPack';
import { hexToLab } from '../../../utils/colorDifference';
import { drawCountryName, type NameFit } from './countryNames';
import {
  type Ctx,
  drawInMapUnits,
  dropCanvas,
  makeCanvas,
  outlineBox,
  type PaintedLand,
  paintWash,
  placeName,
  type Wash,
} from './landShapes';

export interface LandPainting {
  /** The still picture of the sea and of land nobody holds. */
  background: string;
  /** The light on the land, laid over the colors in hard light. */
  light: string;
  /** Where snow lies, as an image's transparency, or null for none. */
  snow: string | null;
  bounds: MapViewBox;
  /** Every power's land, and the land nobody holds. */
  lands: PaintedLand[];
  /** Borders where two owners meet (or an owner and unowned land), sunk into the ground. */
  fronts: string[];
  paint: LandPaintDef;
  /** The names' CSS font family. */
  fontFamily: string;
}

/** A painting with its slow parts done, ready to draw the board or any close-up of it. */
export interface LandPainter {
  /** The whole board as one opaque picture. */
  paintBoard: () => Promise<Blob>;
  /** One square of it, in the light picture `light`, or null when the square is all sea. */
  paintSquare: (light: string, box: MapViewBox) => Promise<Blob | null>;
  /** Frees the memory it holds. */
  close: () => void;
}

/** The painted picture is a photograph-like image, so JPEG; every browser can write it. */
const PICTURE_TYPE = 'image/jpeg';
const PICTURE_QUALITY = 0.92;

export const DEFAULT_WASH_WIDTH = 12;
const DEFAULT_NAME_OPACITY = 0.16;
const DEFAULT_SNOW_OPACITY = 0.8;
/** How much of the snow lies over the wash, so a power's color still shows along its border. */
const SNOW_OVER_WASH = 0.28;

/** The groove a front is laid in, as strokes over each other: width and share of its opacity. */
const GROOVE = [
  { width: 5.4, share: 0.65 },
  { width: 3.4, share: 1 },
];
const DEFAULT_GROOVE_OPACITY = 0.3;

interface PreparedLand {
  fill: string;
  /** Each province's outline and the box around it. */
  shapes: { path: Path2D; box: MapViewBox }[];
  whole: Path2D;
  wash: Wash | null;
  name: { text: string; fit: NameFit } | null;
}

async function loadPicture(url: string, signal: AbortSignal) {
  if (url.startsWith('blob:')) {
    // Decode blob URLs via Image to stay inside `img-src blob:` without needing `connect-src blob:`.
    const img = new Image();
    img.src = url;
    await img.decode();
    signal.throwIfAborted();
    return createImageBitmap(img);
  }
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return createImageBitmap(await response.blob());
}

/**
 * Lets the browser draw a frame and take input between two steps of the painting. A message, not
 * a timer: a tab in the background gets one timer a second, and the map would still be plain when
 * the player comes to it.
 */
async function breathe(signal: AbortSignal) {
  const { port1, port2 } = new MessageChannel();
  await new Promise((resolve) => {
    port1.onmessage = resolve;
    port2.postMessage(null);
  });
  port1.close();
  signal.throwIfAborted();
}

/** How much of a power's hue its snow keeps, or every snowy country would look the same. */
const SNOW_TINT = 0.6;

function snowColor(ink: string, land: string): string {
  const { L, a, b } = hexToLab(ink);
  const under = hexToLab(land);
  return `lab(${L}% ${a + under.a * SNOW_TINT} ${b + under.b * SNOW_TINT})`;
}

/** The snow, in the look's own ink with a little of the color it lies on. */
function tintSnow(
  mask: ImageBitmap,
  ink: string,
  lands: readonly PreparedLand[],
  bounds: MapViewBox,
): HTMLCanvasElement {
  const ctx = makeCanvas(mask.width, mask.height);
  drawInMapUnits(ctx, bounds);
  for (const { fill, whole } of lands) {
    // A browser that does not know `lab()` keeps the plain ink.
    ctx.fillStyle = ink;
    ctx.fillStyle = snowColor(ink, fill);
    ctx.strokeStyle = ctx.fillStyle;
    ctx.fill(whole);
    ctx.stroke(whole);
  }
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(mask, bounds.x, bounds.y, bounds.width, bounds.height);
  mask.close();
  return ctx.canvas;
}

function prepareLand(
  land: PaintedLand,
  { bounds, paint }: LandPainting,
): PreparedLand {
  const paths = land.paths.map((d) => new Path2D(d));
  const whole = new Path2D();
  for (const path of paths) whole.addPath(path);
  const fit = paint.nameInk ? placeName(land, paths, bounds) : null;
  return {
    fill: land.fill,
    shapes: paths.map((path, i) => ({
      path,
      box: outlineBox([land.paths[i]], 1, bounds),
    })),
    whole,
    wash: land.wash
      ? paintWash(
          land.paths,
          paths,
          land.wash,
          paint.washWidth ?? DEFAULT_WASH_WIDTH,
          bounds,
        )
      : null,
    name: fit && land.name ? { text: land.name, fit } : null,
  };
}

const overlap = (a: MapViewBox, b: MapViewBox) =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;

/**
 * Paints the board as opaque pictures: every power's color, deepening along the edge of its
 * land, its name, the season's snow, and the light over all of it, on the still picture of the sea.
 *
 * Doing this once when land changes hands costs less than blending colors over the terrain on
 * every frame of a zoom, and lets the light work on the colors themselves.
 */
export async function openLandPainter(
  painting: LandPainting,
  signal: AbortSignal,
): Promise<LandPainter> {
  const { bounds, paint } = painting;
  const { snowInk } = paint;
  const [background, snowMask] = await Promise.all([
    loadPicture(painting.background, signal),
    painting.snow && snowInk ? loadPicture(painting.snow, signal) : null,
  ]);
  signal.throwIfAborted();
  const lands: PreparedLand[] = [];
  for (const land of painting.lands) {
    lands.push(prepareLand(land, painting));
    await breathe(signal);
  }
  const snow =
    snowMask && snowInk ? tintSnow(snowMask, snowInk, lands, bounds) : null;
  const all = new Path2D();
  for (const { whole } of lands) all.addPath(whole);
  const grooves = new Path2D(painting.fronts.join(''));
  const font = (size: number) => `500 ${size}px ${painting.fontFamily}`;
  if (paint.nameInk) {
    // The canvas would fall back to another font without waiting for this one.
    await document.fonts?.load(font(48)).catch(() => []);
    signal.throwIfAborted();
  }

  const fillLands = (board: Ctx, box: MapViewBox) => {
    board.lineWidth = 0.6;
    for (const { fill, shapes } of lands) {
      board.fillStyle = fill;
      board.strokeStyle = fill;
      for (const { path, box: around } of shapes) {
        if (!overlap(around, box)) continue;
        board.fill(path);
        board.stroke(path);
      }
    }
  };

  const layWashes = (board: Ctx, box: MapViewBox) => {
    board.globalAlpha = paint.washOpacity ?? 1;
    for (const { wash, whole } of lands) {
      if (!wash || !overlap(wash.box, box)) continue;
      // Kept to its own land: it would tint the neighbors' edges too.
      board.save();
      board.clip(whole);
      const { x, y, width, height } = wash.box;
      board.drawImage(wash.canvas, x, y, width, height);
      board.restore();
    }
    board.globalAlpha = 1;
  };

  /** Snow under the wash and a little over it, which together come to the look's opacity. */
  const laySnow = (board: Ctx, over: boolean) => {
    if (!snow) return;
    const full = paint.snowOpacity ?? DEFAULT_SNOW_OPACITY;
    const top = full * SNOW_OVER_WASH;
    board.globalAlpha = over ? top : 1 - (1 - full) / (1 - top);
    board.drawImage(snow, bounds.x, bounds.y, bounds.width, bounds.height);
    board.globalAlpha = 1;
  };

  const layNames = (board: Ctx) => {
    if (!paint.nameInk) return;
    board.fillStyle = paint.nameInk;
    board.globalAlpha = paint.nameOpacity ?? DEFAULT_NAME_OPACITY;
    for (const { name } of lands)
      if (name) drawCountryName(board, name.text, name.fit, font);
    board.globalAlpha = 1;
  };

  const cutGrooves = (board: Ctx) => {
    if (!paint.grooveInk) return;
    board.strokeStyle = paint.grooveInk;
    board.lineJoin = 'round';
    board.lineCap = 'round';
    for (const { width, share } of GROOVE) {
      board.lineWidth = width;
      board.globalAlpha =
        (paint.grooveOpacity ?? DEFAULT_GROOVE_OPACITY) * share;
      board.stroke(grooves);
    }
    board.globalAlpha = 1;
  };

  /** Paints `box` of the map at the light picture's own size. */
  const paintBox = async (lightUrl: string, box: MapViewBox) => {
    const light = await loadPicture(lightUrl, signal);
    signal.throwIfAborted();
    const board = makeCanvas(light.width, light.height);
    drawInMapUnits(board, box);
    board.imageSmoothingQuality = 'high';
    fillLands(board, box);
    laySnow(board, false);
    layWashes(board, box);
    laySnow(board, true);
    await breathe(signal);
    layNames(board);

    board.globalCompositeOperation = 'hard-light';
    board.drawImage(light, box.x, box.y, box.width, box.height);
    light.close();
    board.globalCompositeOperation = 'source-over';
    cutGrooves(board);
    await breathe(signal);

    board.globalCompositeOperation = 'destination-in';
    board.fill(all);
    board.globalCompositeOperation = 'destination-over';
    board.drawImage(
      background,
      bounds.x,
      bounds.y,
      bounds.width,
      bounds.height,
    );
    await breathe(signal);

    const blob = await new Promise<Blob | null>((resolve) =>
      board.canvas.toBlob(resolve, PICTURE_TYPE, PICTURE_QUALITY),
    );
    dropCanvas(board.canvas);
    signal.throwIfAborted();
    if (!blob)
      throw new Error('The painted map could not be saved as a picture');
    return blob;
  };

  return {
    paintBoard: () => paintBox(painting.light, bounds),
    paintSquare: async (light, box) => {
      const hasLand = lands.some(({ shapes }) =>
        shapes.some((shape) => overlap(shape.box, box)),
      );
      return hasLand ? paintBox(light, box) : null;
    },
    close: () => {
      background.close();
      if (snow) dropCanvas(snow);
      for (const { wash } of lands) if (wash) dropCanvas(wash.canvas);
    },
  };
}
