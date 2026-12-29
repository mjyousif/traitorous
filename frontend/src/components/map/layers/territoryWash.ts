import type { TerritoryWashDef } from '../../../types/mapLook';

/** One power's land: its colour and the outlines of the provinces it holds. */
export interface WashTerritory {
  color: string;
  paths: string[];
}

export interface WashBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Image pixels per map unit. The wash is soft, so it needs no more even at the closest zoom. */
const WASH_SCALE = 1.5;

function makeCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  return ctx ? { canvas, ctx } : null;
}

/**
 * Paints each power's colour strongest along the edge of its land and fading inward, like the
 * hand-tinted borders of an old atlas. Borders between one power's own provinces get none.
 *
 * It is baked into a canvas because an SVG blur filter would be redrawn on every zoom step. The
 * fade is the shadow of everything outside the land, cast inward (Safari has no canvas `filter`).
 * Returns null where there is no canvas (tests).
 */
export function paintTerritoryWash(
  territories: WashTerritory[],
  bounds: WashBounds,
  wash: TerritoryWashDef,
): HTMLCanvasElement | null {
  if (typeof Path2D === 'undefined') return null;
  const w = Math.round(bounds.width * WASH_SCALE);
  const h = Math.round(bounds.height * WASH_SCALE);
  const out = makeCanvas(w, h);
  const outside = makeCanvas(w, h);
  const band = makeCanvas(w, h);
  if (!out || !outside || !band) return null;

  const toMap = (ctx: CanvasRenderingContext2D) =>
    ctx.setTransform(
      WASH_SCALE,
      0,
      0,
      WASH_SCALE,
      -bounds.x * WASH_SCALE,
      -bounds.y * WASH_SCALE,
    );
  const reset = (ctx: CanvasRenderingContext2D) => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.shadowColor = 'transparent';
  };

  for (const { color, paths } of territories) {
    const land = paths.map((d) => new Path2D(d));
    const drawLand = (ctx: CanvasRenderingContext2D) => {
      toMap(ctx);
      ctx.fillStyle = '#000';
      ctx.strokeStyle = '#000';
      // Closes the hairline seams between neighbouring provinces.
      ctx.lineWidth = 1;
      for (const path of land) {
        ctx.fill(path);
        ctx.stroke(path);
      }
    };

    reset(outside.ctx);
    outside.ctx.fillStyle = '#000';
    outside.ctx.fillRect(0, 0, w, h);
    outside.ctx.globalCompositeOperation = 'destination-out';
    drawLand(outside.ctx);

    reset(band.ctx);
    band.ctx.clearRect(0, 0, w, h);
    band.ctx.shadowColor = color;
    band.ctx.shadowBlur = wash.width * 2 * WASH_SCALE;
    // Only the shadow lands on the canvas: the shape itself is drawn off its side.
    band.ctx.shadowOffsetX = w * 2;
    // Twice, so the colour is nearly full at the border itself.
    band.ctx.drawImage(outside.canvas, -w * 2, 0);
    band.ctx.drawImage(outside.canvas, -w * 2, 0);
    band.ctx.shadowColor = 'transparent';
    // Keeps the colour off everything outside the land.
    band.ctx.globalCompositeOperation = 'destination-out';
    band.ctx.drawImage(outside.canvas, 0, 0);

    out.ctx.drawImage(band.canvas, 0, 0);
  }
  return out.canvas;
}
