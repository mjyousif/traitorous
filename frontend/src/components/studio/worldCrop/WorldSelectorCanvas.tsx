import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Point } from '../../../types/mapPack';
import {
  applyCropHandleDrag,
  type CropHandle,
  clientToSvgPoint,
  computeViewBox,
  isEditableTarget,
  type StudioCamera,
  zoomCameraTowardPoint,
} from '../../../utils/studio/studioCamera';
import type {
  GeoBBox,
  GeoJsonFeatureCollection,
  LonLat,
  NaturalEarthResolution,
} from '../../../utils/studio/worldCrop/types';
import { MapCameraControls } from '../../map/hud/MapCameraControls';
import { useStudioWheel } from '../hooks/useStudioWheel';
import { WorldCropOverlay } from './WorldCropOverlay';
import styles from './WorldCropWorkspace.module.css';

export type WorldInteractionMode = 'pan' | 'select-region';

export interface WorldSelectorCanvasProps {
  landData: GeoJsonFeatureCollection | null;
  lakesData?: GeoJsonFeatureCollection | null;
  resolution: NaturalEarthResolution;
  isCompact?: boolean;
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

const WORLD_VB = { x: -180, y: -90, width: WORLD_W, height: WORLD_H };

export function WorldSelectorCanvas({
  landData,
  lakesData = null,
  resolution,
  isCompact = false,
  loading,
  error,
  interactionMode,
  bbox,
  onChangeBBox,
}: WorldSelectorCanvasProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [camera, setCamera] = useState<StudioCamera>({
    zoom: 1,
    pan: { x: 0, y: 0 },
  });
  const [spaceHeld, setSpaceHeld] = useState(false);
  const { zoom, pan } = camera;
  const [dragPan, setDragPan] = useState<{
    startClientX: number;
    startClientY: number;
    startPan: Point;
  } | null>(null);
  const [dragAnchor, setDragAnchor] = useState<LonLat | null>(null);
  const [dragCrop, setDragCrop] = useState<{
    handle: CropHandle;
    startClientX: number;
    startClientY: number;
    startBBox: GeoBBox;
  } | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !isEditableTarget(e.target)) {
        setSpaceHeld(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpaceHeld(false);
    };
    const onBlur = () => setSpaceHeld(false);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  const worldPathD = useMemo(() => buildWorldLandPath(landData), [landData]);
  const lakesPathD = useMemo(() => buildWorldLandPath(lakesData), [lakesData]);

  const {
    x: viewX,
    y: viewY,
    width: viewW,
    height: viewH,
  } = computeViewBox(WORLD_VB, camera);

  const clientToLonLat = (clientX: number, clientY: number): LonLat => {
    const pt = clientToSvgPoint(
      svgRef.current,
      WORLD_VB,
      camera,
      clientX,
      clientY,
    );
    if (!pt) return [0, 0];
    return [clamp(pt.x, -180, 180), clamp(-pt.y, -85, 85)];
  };

  const clampPan = (next: Point, nextZoom = zoom): Point => {
    const maxX = Math.max(0, (WORLD_W - WORLD_W / nextZoom) * 0.5 + 20);
    const maxY = Math.max(0, (WORLD_H - WORLD_H / nextZoom) * 0.5 + 15);
    return {
      x: clamp(next.x, -maxX, maxX),
      y: clamp(next.y, -maxY, maxY),
    };
  };

  const zoomBy = (factor: number, focalClient?: Point) => {
    setCamera((prev) => {
      const nextZoom = clamp(prev.zoom * factor, MIN_ZOOM, MAX_ZOOM);
      const focalSvg = focalClient
        ? clientToSvgPoint(
            svgRef.current,
            WORLD_VB,
            prev,
            focalClient.x,
            focalClient.y,
          )
        : null;
      const anchored = zoomCameraTowardPoint(
        WORLD_VB,
        prev,
        nextZoom,
        focalSvg,
      );
      return {
        zoom: anchored.zoom,
        pan: clampPan(anchored.pan, anchored.zoom),
      };
    });
  };

  useStudioWheel(svgRef, (delta, focalClient) =>
    zoomBy(1 + delta, focalClient),
  );

  const resetView = () => setCamera({ zoom: 1, pan: { x: 0, y: 0 } });

  const handleCropHandlePointerDown = (
    handle: CropHandle,
    e: React.PointerEvent,
  ) => {
    if (e.button !== 0 || spaceHeld || e.shiftKey) return;
    e.stopPropagation();
    svgRef.current?.setPointerCapture?.(e.pointerId);
    setDragCrop({
      handle,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startBBox: bbox,
    });
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    if (e.button === 1 || (e.button === 0 && spaceHeld)) {
      setDragPan({
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPan: pan,
      });
      return;
    }
    if (e.button !== 0) return;
    if (interactionMode === 'select-region' || e.shiftKey) {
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
    if (dragCrop && svgRef.current) {
      const startLonLat = clientToSvgPoint(
        svgRef.current,
        WORLD_VB,
        camera,
        dragCrop.startClientX,
        dragCrop.startClientY,
      );
      const currLonLat = clientToSvgPoint(
        svgRef.current,
        WORLD_VB,
        camera,
        e.clientX,
        e.clientY,
      );
      if (!startLonLat || !currLonLat) return;
      const dxLon = currLonLat.x - startLonLat.x;
      const dyLat = -(currLonLat.y - startLonLat.y);
      onChangeBBox(
        applyCropHandleDrag(dragCrop.startBBox, dragCrop.handle, dxLon, dyLat),
      );
      return;
    }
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
      setCamera((prev) => ({
        zoom: prev.zoom,
        pan: clampPan(
          { x: dragPan.startPan.x - dx, y: dragPan.startPan.y - dy },
          prev.zoom,
        ),
      }));
    }
  };

  const handlePointerUp = () => {
    setDragAnchor(null);
    setDragPan(null);
    setDragCrop(null);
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

        {/* Photoshop/Figma-style crop overlay with scrim, handles, and move area */}
        <WorldCropOverlay
          boxX={boxX}
          boxY={boxY}
          boxW={boxW}
          boxH={boxH}
          strokeUnit={strokeUnit}
          interactive={!spaceHeld && interactionMode === 'pan'}
          showGuides={Boolean(dragCrop || dragAnchor)}
          onHandlePointerDown={handleCropHandlePointerDown}
        />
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

      <MapCameraControls
        compact={isCompact}
        cameraPosition="bottom-left"
        showOptions={false}
        zoomLimit={zoom <= MIN_ZOOM ? 'min' : zoom >= MAX_ZOOM ? 'max' : null}
        onZoomIn={() => zoomBy(1.33)}
        onZoomOut={() => zoomBy(0.75)}
        onResetCamera={resetView}
      />
    </div>
  );
}
