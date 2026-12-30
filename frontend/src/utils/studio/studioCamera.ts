import type { MapViewBox, Point } from '../../types/mapPack';
import type { GeoBBox } from './worldCrop/types';

export interface StudioCamera {
  zoom: number;
  pan: Point;
}

export type CropHandle =
  'move' | 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';

const MIN_SPAN = 1;
const MIN_LON = -180;
const MAX_LON = 180;
const MIN_LAT = -85;
const MAX_LAT = 85;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

/**
 * Computes the active SVG viewBox rectangle for a given base viewBox and camera.
 */
export function computeViewBox(
  vb: MapViewBox,
  camera: StudioCamera,
): { x: number; y: number; width: number; height: number } {
  const width = vb.width / camera.zoom;
  const height = vb.height / camera.zoom;
  return {
    x: vb.x + (vb.width - width) * 0.5 + camera.pan.x,
    y: vb.y + (vb.height - height) * 0.5 + camera.pan.y,
    width,
    height,
  };
}

/**
 * Converts a client pointer coordinate to SVG user-space coordinates using `getScreenCTM`,
 * falling back to an aspect-fit `getBoundingClientRect()` projection in jsdom/headless tests.
 */
export function clientToSvgPoint(
  svg: SVGSVGElement | null,
  vb: MapViewBox,
  camera: StudioCamera,
  clientX: number,
  clientY: number,
): Point | null {
  if (!svg) return null;
  const ctm = svg.getScreenCTM?.();
  if (ctm) {
    const pt = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
    return { x: pt.x, y: pt.y };
  }
  const rect = svg.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  const view = computeViewBox(vb, camera);
  const scale = Math.min(rect.width / view.width, rect.height / view.height);
  const ox = rect.left + (rect.width - view.width * scale) * 0.5;
  const oy = rect.top + (rect.height - view.height * scale) * 0.5;
  return {
    x: view.x + (clientX - ox) / scale,
    y: view.y + (clientY - oy) / scale,
  };
}

/**
 * Adjusts camera zoom and pan so `focalSvg` stays pinned under the exact same viewport
 * fraction before and after zooming (matching Photoshop/Figma cursor-anchored zoom).
 */
export function zoomCameraTowardPoint(
  vb: MapViewBox,
  camera: StudioCamera,
  nextZoom: number,
  focalSvg?: Point | null,
): StudioCamera {
  if (!focalSvg || nextZoom === camera.zoom) {
    return { zoom: nextZoom, pan: camera.pan };
  }
  const cur = computeViewBox(vb, camera);
  const fx = (focalSvg.x - cur.x) / cur.width;
  const fy = (focalSvg.y - cur.y) / cur.height;

  const nextW = vb.width / nextZoom;
  const nextH = vb.height / nextZoom;
  const nextViewX = focalSvg.x - fx * nextW;
  const nextViewY = focalSvg.y - fy * nextH;

  return {
    zoom: nextZoom,
    pan: {
      x: nextViewX - vb.x - (vb.width - nextW) * 0.5,
      y: nextViewY - vb.y - (vb.height - nextH) * 0.5,
    },
  };
}

/**
 * Applies a direct-manipulation crop drag (`move` or any of the 8 edge/corner handles)
 * while clamping to world bounds and enforcing a minimum 1° span.
 */
export function applyCropHandleDrag(
  start: GeoBBox,
  handle: CropHandle,
  dxLon: number,
  dyLat: number,
): GeoBBox {
  if (handle === 'move') {
    const w = start.maxLon - start.minLon;
    const h = start.maxLat - start.minLat;
    const minLon = clamp(start.minLon + dxLon, MIN_LON, MAX_LON - w);
    const minLat = clamp(start.minLat + dyLat, MIN_LAT, MAX_LAT - h);
    return {
      minLon: round1(minLon),
      maxLon: round1(minLon + w),
      minLat: round1(minLat),
      maxLat: round1(minLat + h),
    };
  }

  let { minLon, maxLon, minLat, maxLat } = start;
  if (handle.includes('w')) {
    minLon = clamp(start.minLon + dxLon, MIN_LON, start.maxLon - MIN_SPAN);
  }
  if (handle.includes('e')) {
    maxLon = clamp(start.maxLon + dxLon, start.minLon + MIN_SPAN, MAX_LON);
  }
  if (handle.includes('s')) {
    minLat = clamp(start.minLat + dyLat, MIN_LAT, start.maxLat - MIN_SPAN);
  }
  if (handle.includes('n')) {
    maxLat = clamp(start.maxLat + dyLat, start.minLat + MIN_SPAN, MAX_LAT);
  }
  return {
    minLon: round1(minLon),
    maxLon: round1(maxLon),
    minLat: round1(minLat),
    maxLat: round1(maxLat),
  };
}

/** True when a keyboard event originates from a text input or editable element. */
export function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return (
    el.tagName === 'INPUT' ||
    el.tagName === 'TEXTAREA' ||
    el.tagName === 'SELECT' ||
    el.isContentEditable
  );
}
