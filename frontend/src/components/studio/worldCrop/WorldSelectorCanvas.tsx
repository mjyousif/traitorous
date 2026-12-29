import { Maximize2, Minus, Plus } from 'lucide-react';
import type React from 'react';
import { useMemo, useRef, useState } from 'react';
import type { Point } from '../../../types/mapPack';
import type {
  GeoBBox,
  GeoJsonFeatureCollection,
  LonLat,
  NaturalEarthResolution,
} from '../../../utils/studio/worldCrop/types';
import { IconButton } from '../../ui/IconButton';
import { useStudioWheel } from '../hooks/useStudioWheel';
import styles from './WorldCropWorkspace.module.css';

export type WorldInteractionMode = 'pan' | 'select-region';

export interface WorldSelectorCanvasProps {
  landData: GeoJsonFeatureCollection | null;
  lakesData?: GeoJsonFeatureCollection | null;
  resolution: NaturalEarthResolution;
  loading: boolean;
  error: string | null;
  interactionMode: WorldInteractionMode;
  bbox: GeoBBox;
  onChangeBBox: (bbox: GeoBBox) => void;
}

const WORLD_W = 360;
const WORLD_H = 180;
const MIN_ZOOM = 1;
const MAX_ZOOM = 12;

function worldRingToD(ring: LonLat[]): string {
  if (ring.length < 3) return '';
  let d = `M${ring[0][0]} ${-ring[0][1]}`;
  for (let i = 1; i < ring.length; i++) {
    d += `L${ring[i][0]} ${-ring[i][1]}`;
  }
  return `${d}Z`;
}

function buildWorldLandPath(fc: GeoJsonFeatureCollection | null): string {
  if (!fc) return '';
  const parts: string[] = [];
  for (const feat of fc.features) {
    const geom = feat.geometry;
    if (geom.type === 'Polygon') {
      for (const ring of geom.coordinates) {
        const d = worldRingToD(ring);
        if (d) parts.push(d);
      }
    } else if (geom.type === 'MultiPolygon') {
      for (const poly of geom.coordinates) {
        for (const ring of poly) {
          const d = worldRingToD(ring);
          if (d) parts.push(d);
        }
      }
    }
  }
  return parts.join('');
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

export function WorldSelectorCanvas({
  landData,
  lakesData = null,
  resolution,
  loading,
  error,
  interactionMode,
  bbox,
  onChangeBBox,
}: WorldSelectorCanvasProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<Point>({ x: 0, y: 0 });
  const [dragPan, setDragPan] = useState<{
    startClientX: number;
    startClientY: number;
    startPan: Point;
  } | null>(null);
  const [dragAnchor, setDragAnchor] = useState<LonLat | null>(null);

  const worldPathD = useMemo(() => buildWorldLandPath(landData), [landData]);
  const lakesPathD = useMemo(() => buildWorldLandPath(lakesData), [lakesData]);

  const viewW = WORLD_W / zoom;
  const viewH = WORLD_H / zoom;
  const viewX = -180 + (WORLD_W - viewW) * 0.5 + pan.x;
  const viewY = -90 + (WORLD_H - viewH) * 0.5 + pan.y;

  const clientToLonLat = (clientX: number, clientY: number): LonLat => {
    const svg = svgRef.current;
    if (!svg) return [0, 0];
    const ctm = svg.getScreenCTM?.();
    if (ctm) {
      const pt = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
      return [clamp(pt.x, -180, 180), clamp(-pt.y, -85, 85)];
    }
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return [0, 0];
    const scale = Math.min(rect.width / viewW, rect.height / viewH);
    const ox = rect.left + (rect.width - viewW * scale) * 0.5;
    const oy = rect.top + (rect.height - viewH * scale) * 0.5;
    const x = viewX + (clientX - ox) / scale;
    const y = viewY + (clientY - oy) / scale;
    return [clamp(x, -180, 180), clamp(-y, -85, 85)];
  };

  const clampPan = (next: Point, nextZoom = zoom): Point => {
    const maxX = Math.max(0, (WORLD_W - WORLD_W / nextZoom) * 0.5 + 20);
    const maxY = Math.max(0, (WORLD_H - WORLD_H / nextZoom) * 0.5 + 15);
    return {
      x: clamp(next.x, -maxX, maxX),
      y: clamp(next.y, -maxY, maxY),
    };
  };

  const zoomBy = (factor: number) => {
    setZoom((prev) => {
      const next = clamp(prev * factor, MIN_ZOOM, MAX_ZOOM);
      setPan((p) => clampPan(p, next));
      return next;
    });
  };

  useStudioWheel(svgRef, (delta) => zoomBy(1 + delta));

  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    if (interactionMode === 'select-region') {
      const start = clientToLonLat(e.clientX, e.clientY);
      setDragAnchor(start);
      return;
    }
    setDragPan({
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPan: pan,
    });
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragAnchor) {
      const curr = clientToLonLat(e.clientX, e.clientY);
      const minLon = round1(Math.min(dragAnchor[0], curr[0]));
      const maxLon = round1(Math.max(dragAnchor[0], curr[0]));
      const minLat = round1(Math.min(dragAnchor[1], curr[1]));
      const maxLat = round1(Math.max(dragAnchor[1], curr[1]));
      if (maxLon - minLon >= 0.5 && maxLat - minLat >= 0.5) {
        onChangeBBox({ minLon, minLat, maxLon, maxLat });
      }
      return;
    }
    if (dragPan && svgRef.current) {
      const rect = svgRef.current.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const scale = Math.min(rect.width / viewW, rect.height / viewH);
      const dx = (e.clientX - dragPan.startClientX) / scale;
      const dy = (e.clientY - dragPan.startClientY) / scale;
      setPan(
        clampPan({ x: dragPan.startPan.x - dx, y: dragPan.startPan.y - dy }),
      );
    }
  };

  const handlePointerUp = () => {
    setDragAnchor(null);
    setDragPan(null);
  };

  const boxX = bbox.minLon;
  const boxY = -bbox.maxLat;
  const boxW = Math.max(0.2, bbox.maxLon - bbox.minLon);
  const boxH = Math.max(0.2, bbox.maxLat - bbox.minLat);
  const strokeUnit = 1 / zoom;

  const graticuleLons = [-120, -60, 0, 60, 120];
  const graticuleLats = [-60, -30, 0, 30, 60];

  return (
    <div className={styles.canvasStage} data-testid="world-selector-stage">
      <div className={styles.hudTopLeft}>
        <span className={styles.hudBadge}>
          {interactionMode === 'select-region'
            ? 'Drag box to select region (pan locked)'
            : 'Drag to pan · Scroll to zoom'}
        </span>
        <span className={styles.hudBadge} data-testid="world-bbox-readout">
          [{bbox.minLon.toFixed(1)}, {bbox.minLat.toFixed(1)}] → [
          {bbox.maxLon.toFixed(1)}, {bbox.maxLat.toFixed(1)}]
        </span>
        <span className={styles.hudBadge}>NE {resolution}</span>
      </div>

      <svg
        ref={svgRef}
        className={styles.svgCanvas}
        data-testid="world-selector-svg"
        data-mode={interactionMode}
        data-dragging={dragPan ? 'true' : 'false'}
        viewBox={`${viewX} ${viewY} ${viewW} ${viewH}`}
        preserveAspectRatio="xMidYMid meet"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
      >
        <rect x={-180} y={-90} width={360} height={180} fill="#183244" />

        {/* Faint lon/lat graticule */}
        <g
          stroke="#2c536c"
          strokeWidth={0.4 * strokeUnit}
          strokeDasharray={`${2 * strokeUnit} ${2 * strokeUnit}`}
          pointerEvents="none"
        >
          {graticuleLons.map((lon) => (
            <line key={lon} x1={lon} y1={-90} x2={lon} y2={90} />
          ))}
          {graticuleLats.map((lat) => (
            <line key={lat} x1={-180} y1={-lat} x2={180} y2={-lat} />
          ))}
        </g>

        {/* Natural Earth world coastline silhouette */}
        {worldPathD && (
          <path
            d={worldPathD}
            fill="#d2bfa0"
            fillRule="evenodd"
            stroke="#2a231b"
            strokeWidth={0.5 * strokeUnit}
            strokeLinejoin="round"
            pointerEvents="none"
          />
        )}

        {/* Draw lakes on top as water so lakes already cut out of ne_50m_land don't invert under evenodd */}
        {lakesPathD && (
          <path
            d={lakesPathD}
            fill="#183244"
            stroke="#2a231b"
            strokeWidth={0.4 * strokeUnit}
            strokeLinejoin="round"
            pointerEvents="none"
          />
        )}

        {/* Selected bounding box overlay */}
        <g pointerEvents="none" data-testid="world-selector-bbox">
          <rect
            x={boxX}
            y={boxY}
            width={boxW}
            height={boxH}
            fill="rgba(212, 163, 73, 0.22)"
            stroke="#fcd34d"
            strokeWidth={1.8 * strokeUnit}
          />
          <rect
            x={boxX}
            y={boxY}
            width={boxW}
            height={boxH}
            fill="none"
            stroke="#141820"
            strokeWidth={0.6 * strokeUnit}
            strokeDasharray={`${3 * strokeUnit} ${2 * strokeUnit}`}
          />
        </g>
      </svg>

      {(loading || error) && (
        <div className={styles.statusBanner}>
          <div
            className={`${styles.statusCard} ${error ? styles.statusCardError : ''}`}
          >
            {error ? error : `Loading Natural Earth ${resolution} vector map…`}
          </div>
        </div>
      )}

      <div className={styles.zoomControls}>
        <IconButton
          size="md"
          emphasis="ghost"
          aria-label="Zoom out"
          onClick={() => zoomBy(0.75)}
        >
          <Minus size={14} />
        </IconButton>
        <span className={styles.zoomReadout}>{Math.round(zoom * 100)}%</span>
        <IconButton
          size="md"
          emphasis="ghost"
          aria-label="Zoom in"
          onClick={() => zoomBy(1.33)}
        >
          <Plus size={14} />
        </IconButton>
        <IconButton
          size="md"
          emphasis="ghost"
          aria-label="Reset view"
          onClick={resetView}
        >
          <Maximize2 size={13} />
        </IconButton>
      </div>
    </div>
  );
}
