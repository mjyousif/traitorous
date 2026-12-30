import type {
  GeometryLayer,
  MapCropSource,
  MapViewBox,
  NodeLayer,
  Point,
} from '../types/mapPack';
import { normalizeProjectedCoords } from '../utils/studio/worldCrop/geoProject';
import type { AutoSkinId } from './autoMapSkins';
import { parsePathRings, parsePolygonPoints } from './proceduralSkinBorders';
import {
  boxBlur,
  buildStylePalette,
  computeHillShade,
  fbm,
  hash2,
  LAND_ALT_RAD,
  mix,
  type Rgb,
  SEA_ALT_RAD,
} from './proceduralSkinRelief';
import { sampleCropElevation } from './terrariumTerrain';

export interface ProceduralRasterArt {
  backgroundUrl?: string;
  lightUrl?: string;
}

function makeCanvas(w: number, h: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function canvasToBlobUrl(
  canvas: HTMLCanvasElement,
): Promise<string | undefined> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob(
        (blob) => resolve(blob ? URL.createObjectURL(blob) : undefined),
        'image/jpeg',
        0.88,
      );
    } catch {
      resolve(undefined);
    }
  });
}

function drawRing(ctx: CanvasRenderingContext2D, ring: Point[]): void {
  if (ring.length < 2) return;
  ctx.moveTo(ring[0].x, ring[0].y);
  for (let i = 1; i < ring.length; i++) ctx.lineTo(ring[i].x, ring[i].y);
  ctx.closePath();
}

function rasterizeLandMask(
  nodes: NodeLayer,
  geometry: GeometryLayer,
  vb: MapViewBox,
  w: number,
  h: number,
  scale: number,
): { land: Float32Array; impassable: Uint8Array } | null {
  const c = makeCanvas(w, h);
  const ctx = c?.getContext('2d');
  if (!c || !ctx) return null;

  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(-vb.x, -vb.y);

  ctx.fillStyle = '#ff0000';
  ctx.beginPath();
  for (const [id, geom] of Object.entries(geometry.provinces)) {
    const prov = nodes.provinces[id];
    if (!prov || prov.type === 'SEA' || !geom.path) continue;
    for (const ring of parsePathRings(geom.path)) drawRing(ctx, ring);
  }
  for (const shape of geometry.impassableShapes) {
    if (shape.transform) continue;
    const rings =
      shape.kind === 'polygon'
        ? [parsePolygonPoints(shape.geometry)]
        : parsePathRings(shape.geometry);
    for (const ring of rings) drawRing(ctx, ring);
  }
  ctx.fill();

  ctx.fillStyle = '#00ff00';
  ctx.beginPath();
  for (const [id, geom] of Object.entries(geometry.provinces)) {
    if (nodes.provinces[id]?.type !== 'IMPASSABLE' || !geom.path) continue;
    for (const ring of parsePathRings(geom.path)) drawRing(ctx, ring);
  }
  ctx.fill();
  ctx.restore();

  const data = ctx.getImageData(0, 0, w, h).data;
  const land = new Float32Array(w * h);
  const impassable = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    const isImp = data[p + 1] > 127 ? 1 : 0;
    impassable[i] = isImp;
    land[i] = data[p] > 127 || isImp ? 1 : 0;
  }
  return { land, impassable };
}

interface GeoFeature {
  geometry?: { type: string; coordinates: unknown } | null;
}

const geoCache = new Map<string, Promise<GeoFeature[] | null>>();

function fetchGeoFeatures(name: string): Promise<GeoFeature[] | null> {
  let pending = geoCache.get(name);
  if (!pending) {
    pending = (async () => {
      try {
        const res = await fetch(`/studio-geo/${name}.json`);
        if (!res.ok) return null;
        const json = (await res.json()) as { features?: GeoFeature[] };
        return Array.isArray(json.features) ? json.features : null;
      } catch {
        return null;
      }
    })();
    geoCache.set(name, pending);
  }
  return pending;
}

async function drawCropWaters(
  ctx: CanvasRenderingContext2D,
  crop: MapCropSource,
  vb: MapViewBox,
  scale: number,
  riverColor: string,
  lakeColor: string,
): Promise<void> {
  const [rivers, lakes] = await Promise.all([
    fetchGeoFeatures(`ne_${crop.resolution}_rivers_lake_centerlines`),
    fetchGeoFeatures(`ne_${crop.resolution}_lakes`),
  ]);
  if (!rivers && !lakes) return;
  const { toViewBox } = normalizeProjectedCoords(
    crop.bbox,
    'equirectangular',
    vb,
    0,
  );
  const inBox = ([lon, lat]: [number, number]) =>
    lon >= crop.bbox.minLon - 2 &&
    lon <= crop.bbox.maxLon + 2 &&
    lat >= crop.bbox.minLat - 2 &&
    lat <= crop.bbox.maxLat + 2;

  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(-vb.x, -vb.y);
  if (lakes) {
    ctx.fillStyle = lakeColor;
    ctx.beginPath();
    for (const f of lakes) {
      const g = f.geometry;
      if (!g) continue;
      const polys =
        g.type === 'Polygon'
          ? [g.coordinates as [number, number][][]]
          : g.type === 'MultiPolygon'
            ? (g.coordinates as [number, number][][][])
            : [];
      for (const poly of polys) {
        const outer = poly[0];
        if (!outer || outer.length < 3 || !outer.some(inBox)) continue;
        const p0 = toViewBox(outer[0]);
        ctx.moveTo(p0.x, p0.y);
        for (let i = 1; i < outer.length; i++) {
          const p = toViewBox(outer[i]);
          ctx.lineTo(p.x, p.y);
        }
        ctx.closePath();
      }
    }
    ctx.fill();
  }
  if (rivers) {
    ctx.strokeStyle = riverColor;
    ctx.lineWidth = 0.7;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (const f of rivers) {
      const g = f.geometry;
      if (!g) continue;
      const lines =
        g.type === 'LineString'
          ? [g.coordinates as [number, number][]]
          : g.type === 'MultiLineString'
            ? (g.coordinates as [number, number][][])
            : [];
      for (const line of lines) {
        if (line.length < 2 || !line.some(inBox)) continue;
        const p0 = toViewBox(line[0]);
        ctx.moveTo(p0.x, p0.y);
        for (let i = 1; i < line.length; i++) {
          const p = toViewBox(line[i]);
          ctx.lineTo(p.x, p.y);
        }
      }
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawGraticule(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  color: string,
  alpha: number,
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.globalAlpha = alpha;
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  const cx = w / 2;
  const poleY = -h * 1.9;
  const stepX = w / 12;
  for (let k = -8; k <= 8; k++) {
    const xb = cx + k * stepX;
    ctx.moveTo(xb, h);
    ctx.lineTo(xb + (cx - xb) * (h / (h - poleY)), 0);
  }
  for (let k = 1; k <= 10; k++) {
    const r = h - poleY - k * (h / 10.5);
    const half = Math.asin(Math.min(0.95, (w * 0.72) / r));
    ctx.moveTo(cx - r * Math.sin(half), poleY + r * Math.cos(half));
    ctx.arc(cx, poleY, r, Math.PI / 2 + half, Math.PI / 2 - half, true);
  }
  ctx.stroke();
  ctx.restore();
}

/**
 * Synthesize procedural `background` (and `light` for `table` / `table-light`) blob URLs
 * for a Studio map skin. Uses real AWS Terrarium elevation & bathymetry when `geometry.crop`
 * is present and tiles load, falling back to procedural FBM relief otherwise.
 */
export async function bakeProceduralRasterArt(
  skinId: Exclude<AutoSkinId, 'classic'>,
  nodes: NodeLayer,
  geometry: GeometryLayer,
  vb: MapViewBox,
): Promise<ProceduralRasterArt> {
  const longest = Math.max(vb.width, vb.height, 1);
  const scale = Math.max(1, Math.min(2, 1600 / longest));
  const w = Math.max(1, Math.round(vb.width * scale));
  const h = Math.max(1, Math.round(vb.height * scale));
  const mask = rasterizeLandMask(nodes, geometry, vb, w, h, scale);
  if (!mask) return {};

  const bgCanvas = makeCanvas(w, h);
  const bgCtx = bgCanvas?.getContext('2d');
  if (!bgCanvas || !bgCtx) return {};

  const rawElev = geometry.crop
    ? await sampleCropElevation(geometry.crop, vb, w, h, scale)
    : null;
  const elev = rawElev ? boxBlur(rawElev, w, h, 1) : null;
  const metersPerPixel = geometry.crop
    ? Math.max(
        200,
        ((geometry.crop.bbox.maxLat - geometry.crop.bbox.minLat) * 111_000) / h,
      )
    : 5000;
  const landExag = 9.0 / metersPerPixel;
  const seaExag = 5.5 / metersPerPixel;
  const nearBlur = boxBlur(mask.land, w, h, 3 * scale);
  const farBlur = boxBlur(nearBlur, w, h, 10 * scale);
  const pal = buildStylePalette(skinId);
  const bgImg = bgCtx.createImageData(w, h);
  const bg = bgImg.data;
  const isTable = skinId === 'table' || skinId === 'table-light';
  const lightCanvas = isTable ? makeCanvas(w, h) : null;
  const lightCtx = lightCanvas?.getContext('2d') ?? null;
  const lightImg = lightCtx?.createImageData(w, h) ?? null;
  const lt = lightImg?.data ?? null;
  const freq = 0.028 / scale;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const p = idx * 4;
      const grain =
        (hash2(x, y, pal.seed + 99) - 0.5) * (skinId === 'lamplit' ? 14 : 7);

      if (mask.land[idx] > 0.5) {
        let slope: number;
        let elevLift = 0;
        if (elev) {
          slope =
            (computeHillShade(elev, w, h, x, y, landExag, LAND_ALT_RAD) - 1) *
            1.45;
          elevLift = Math.min(1, Math.sqrt(Math.max(0, elev[idx]) / 4000));
        } else {
          slope =
            (fbm(x * freq, y * freq, pal.seed) -
              fbm((x - 2) * freq, (y - 2) * freq, pal.seed)) *
            5.2;
        }
        const base = mask.impassable[idx] ? pal.impassable : pal.land;
        let col: Rgb;
        if (skinId === 'lamplit') {
          col = mix(
            mix(base, pal.shadow, Math.max(0, -slope) * 0.55),
            { r: 239, g: 226, b: 196 },
            Math.max(0, slope) * 0.42 + elevLift * 0.14,
          );
        } else if (skinId === 'pearl') {
          const shim = 0.06 * Math.sin(x * 0.015 + y * 0.012);
          col = mix(base, pal.shadow, Math.max(0, -slope) * 0.24);
          col = { r: col.r + shim * 120, g: col.g + shim * 90, b: col.b + 10 };
        } else {
          const tint =
            slope * (skinId === 'table' ? 38 : 28) +
            elevLift * (skinId === 'table' ? 10 : -8);
          col = { r: base.r + tint, g: base.g + tint, b: base.b + tint };
        }
        bg[p] = Math.min(255, Math.max(0, col.r + grain));
        bg[p + 1] = Math.min(255, Math.max(0, col.g + grain));
        bg[p + 2] = Math.min(255, Math.max(0, col.b + grain));
        bg[p + 3] = 255;
        if (lt) {
          const v = Math.min(
            255,
            Math.max(
              0,
              128 + slope * (skinId === 'table' ? 68 : 48) + grain * 1.1,
            ),
          );
          lt[p] = v;
          lt[p + 1] = v;
          lt[p + 2] = v;
          lt[p + 3] = 255;
        }
      } else {
        const cast = Math.min(1, nearBlur[idx] * 1.6);
        let col: Rgb;
        if (elev) {
          const depth = Math.max(0, Math.min(1, -elev[idx] / 4000));
          const shelf = Math.max(0, 1 - depth * 2.5);
          const floorShift =
            (computeHillShade(elev, w, h, x, y, seaExag, SEA_ALT_RAD) - 1) *
            (skinId === 'table' ? 18 : 12);
          col = mix(
            mix(pal.seaMid, pal.seaDeep, depth),
            pal.seaShelf,
            Math.max(shelf * 0.42, farBlur[idx] * 0.55) *
              (skinId === 'pearl' ? 1.1 : 0.9),
          );
          col = {
            r: col.r + floorShift,
            g: col.g + floorShift,
            b: col.b + floorShift,
          };
          if (skinId === 'lamplit' && elev[idx] < -180 && elev[idx] > -220) {
            col = mix(col, { r: 154, g: 116, b: 36 }, 0.42);
          }
        } else {
          const seaN = fbm(x * freq * 0.55, y * freq * 0.55, pal.seed + 31);
          const shelf = Math.min(1, farBlur[idx] * 2.2);
          col = mix(
            mix(pal.seaDeep, pal.seaMid, seaN * 0.9 + shelf * 0.35),
            pal.seaShelf,
            shelf * (skinId === 'pearl' ? 0.55 : 0.42),
          );
          if (skinId === 'lamplit') {
            const ring = Math.sin(farBlur[idx] * 22);
            if (ring > 0.88 && farBlur[idx] > 0.08 && farBlur[idx] < 0.72) {
              col = mix(col, pal.seaShelf, 0.45);
            }
          }
        }
        if (skinId === 'pearl' && hash2(x, y, 777) > 0.9992) {
          col = { r: 235, g: 245, b: 255 };
        }
        col = mix(col, pal.shadow, cast * (skinId === 'table' ? 0.38 : 0.2));
        const g = grain * 0.55;
        bg[p] = Math.min(255, Math.max(0, col.r + g));
        bg[p + 1] = Math.min(255, Math.max(0, col.g + g));
        bg[p + 2] = Math.min(255, Math.max(0, col.b + g));
        bg[p + 3] = 255;
        if (lt) {
          lt[p] = 128;
          lt[p + 1] = 128;
          lt[p + 2] = 128;
          lt[p + 3] = 255;
        }
      }
    }
  }

  bgCtx.putImageData(bgImg, 0, 0);
  if (lightCtx && lightImg) lightCtx.putImageData(lightImg, 0, 0);
  if (geometry.crop) {
    await drawCropWaters(bgCtx, geometry.crop, vb, scale, pal.river, pal.lake);
    if (lightCtx) {
      await drawCropWaters(
        lightCtx,
        geometry.crop,
        vb,
        scale,
        'rgba(80, 80, 80, 0.45)',
        'rgba(96, 96, 96, 0.4)',
      );
    }
  }
  if (skinId === 'lamplit') drawGraticule(bgCtx, w, h, '#9a7424', 0.14);

  const [backgroundUrl, lightUrl] = await Promise.all([
    canvasToBlobUrl(bgCanvas),
    lightCanvas ? canvasToBlobUrl(lightCanvas) : Promise.resolve(undefined),
  ]);
  return {
    ...(backgroundUrl ? { backgroundUrl } : {}),
    ...(lightUrl ? { lightUrl } : {}),
  };
}
