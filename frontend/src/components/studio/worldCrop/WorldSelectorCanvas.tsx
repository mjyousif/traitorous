import { BoxSelect, Hand } from 'lucide-react';
import type React from 'react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MapViewBox } from '../../../types/mapPack';
import type { CameraPosition } from '../../../utils/displayPrefs';
import { clampCamera } from '../../../utils/mapCameraHelpers';
import type { StudioMapPalette } from '../../../utils/studio/studioMapPalette';
import type {
  GeoBBox,
  GeoJsonFeatureCollection,
  LonLat,
  NaturalEarthResolution,
} from '../../../utils/studio/worldCrop/types';
import type { ScrollAction } from '../../../utils/wheelIntent';
import { readMapInsets } from '../../map/hooks/mapInsets';
import { useMapCamera } from '../../map/hooks/useMapCamera';
import { useMapGestures } from '../../map/hooks/useMapGestures';
import {
  MapCameraControls,
  type MapCameraTool,
} from '../../map/hud/MapCameraControls';
import styles from './WorldCropWorkspace.module.css';

export type WorldInteractionMode = 'pan' | 'select-region';

export interface WorldSelectorCanvasProps {
  landData: GeoJsonFeatureCollection | null;
  lakesData?: GeoJsonFeatureCollection | null;
  resolution: NaturalEarthResolution;
  loading: boolean;
  error: string | null;
  interactionMode: WorldInteractionMode;
  onChangeInteractionMode: (mode: WorldInteractionMode) => void;
  compact?: boolean;
  cameraPosition?: CameraPosition;
  scrollAction?: ScrollAction;
  rightSidebarCollapsed?: boolean;
  onToggleRightSidebar?: () => void;
  bbox: GeoBBox;
  onChangeBBox: (bbox: GeoBBox) => void;
  focusRequest?: { bbox: GeoBBox; seq: number } | null;
  onDetailChange?: (highDetail: boolean) => void;
  palette?: StudioMapPalette;
}

const WORLD_W = 360;
const WORLD_H = 180;
const WORLD_VIEWBOX: MapViewBox = {
  x: -180,
  y: -90,
  width: WORLD_W,
  height: WORLD_H,
};
const ZOOM_BUTTON_FACTOR = 1.5;

function worldRingToD(ring: LonLat[], minStepSq: number): string {
  if (ring.length < 3) return '';
  let lastX = ring[0][0];
  let lastY = ring[0][1];
  let d = `M${lastX} ${-lastY}`;
  let count = 1;
  for (let i = 1; i < ring.length; i++) {
    const x = ring[i][0];
    const y = ring[i][1];
    if (minStepSq > 0) {
      const dx = x - lastX;
      const dy = y - lastY;
      if (dx * dx + dy * dy < minStepSq) continue;
    }
    d += `L${x} ${-y}`;
    lastX = x;
    lastY = y;
    count++;
  }
  return count >= 3 ? `${d}Z` : '';
}

/**
 * Splits a Natural Earth collection into per-feature SVG path strings so browsers
 * (especially Firefox) can cull off-screen continents/islands while zoomed in.
 */
function buildWorldPaths(
  fc: GeoJsonFeatureCollection | null,
  minStepDeg: number,
): string[] {
  if (!fc) return [];
  const minStepSq = minStepDeg * minStepDeg;
  const out: string[] = [];
  for (const feat of fc.features) {
    const geom = feat.geometry;
    const parts: string[] = [];
    if (geom.type === 'Polygon') {
      for (const ring of geom.coordinates) {
        const d = worldRingToD(ring, minStepSq);
        if (d) parts.push(d);
      }
    } else if (geom.type === 'MultiPolygon') {
      for (const poly of geom.coordinates) {
        for (const ring of poly) {
          const d = worldRingToD(ring, minStepSq);
          if (d) parts.push(d);
        }
      }
    }
    if (parts.length > 0) out.push(parts.join(''));
  }
  return out;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

const GRATICULE_LONS = [-120, -60, 0, 60, 120];
const GRATICULE_LATS = [-60, -30, 0, 30, 60];

/**
 * Memoized Natural Earth base artwork so dragging the crop box or zooming never
 * forces React to diff or re-render the multi-megabyte coastline path strings.
 */
const WorldBaseArtwork = memo(function WorldBaseArtwork({
  worldPaths,
  lakePaths,
  oceanColor = '#183244',
  graticuleColor = '#2c536c',
  landColor = '#d2bfa0',
  borderColor = '#2a231b',
}: {
  worldPaths: string[];
  lakePaths: string[];
  oceanColor?: string;
  graticuleColor?: string;
  landColor?: string;
  borderColor?: string;
}) {
  return (
    <>
      <rect x={-180} y={-90} width={360} height={180} fill={oceanColor} />
      <g
        stroke={graticuleColor}
        strokeWidth={0.25}
        strokeDasharray="2 2"
        pointerEvents="none"
      >
        {GRATICULE_LONS.map((lon) => (
          <line key={lon} x1={lon} y1={-90} x2={lon} y2={90} />
        ))}
        {GRATICULE_LATS.map((lat) => (
          <line key={lat} x1={-180} y1={-lat} x2={180} y2={-lat} />
        ))}
      </g>
      {worldPaths.length > 0 && (
        <g
          fill={landColor}
          fillRule="evenodd"
          stroke={borderColor}
          strokeWidth={0.25}
          strokeLinejoin="round"
          pointerEvents="none"
        >
          {worldPaths.map((d, i) => (
            <path key={`l-${i}`} d={d} />
          ))}
        </g>
      )}
      {lakePaths.length > 0 && (
        <g
          fill={oceanColor}
          stroke={borderColor}
          strokeWidth={0.2}
          strokeLinejoin="round"
          pointerEvents="none"
        >
          {lakePaths.map((d, i) => (
            <path key={`k-${i}`} d={d} />
          ))}
        </g>
      )}
    </>
  );
});

export function WorldSelectorCanvas({
  landData,
  lakesData = null,
  resolution,
  loading,
  error,
  interactionMode,
  onChangeInteractionMode,
  compact = false,
  cameraPosition = 'top-left',
  scrollAction = 'auto',
  rightSidebarCollapsed = false,
  onToggleRightSidebar,
  bbox,
  onChangeBBox,
  focusRequest = null,
  onDetailChange,
  palette,
}: WorldSelectorCanvasProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const cameraGroupRef = useRef<SVGGElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [dragAnchor, setDragAnchor] = useState<LonLat | null>(null);
  const [moveDrag, setMoveDrag] = useState<{
    startLonLat: LonLat;
    startBBox: GeoBBox;
  } | null>(null);
  const [edgeDrag, setEdgeDrag] = useState<{
    edge: 'n' | 's' | 'e' | 'w';
    startBBox: GeoBBox;
  } | null>(null);
  const highDetailRef = useRef(false);
  const onDetailChangeRef = useRef(onDetailChange);
  onDetailChangeRef.current = onDetailChange;

  const handleCameraSync = useCallback(() => {}, []);
  const handleZoomChange = useCallback((percent: number) => {
    const z = percent / 100;
    setZoom(z);
    // Hysteresis prevents rapid LOD swapping while hovering near the threshold.
    if (!highDetailRef.current && z >= 2.5) {
      highDetailRef.current = true;
      onDetailChangeRef.current?.(true);
    } else if (highDetailRef.current && z < 2.0) {
      highDetailRef.current = false;
      onDetailChangeRef.current?.(false);
    }
  }, []);

  const camera = useMapCamera({
    svgRef: viewportRef,
    cameraGroupRef,
    compact,
    activePower: 'ENGLAND',
    startPoint: null,
    onZoomChange: handleZoomChange,
    onCameraSync: handleCameraSync,
    scrollAction,
    viewBox: WORLD_VIEWBOX,
    minZoom: 1,
    maxZoom: 12,
  });
  const gestures = useMapGestures(viewportRef, camera);

  const simplifyStep = resolution === '50m' ? 0.15 : 0;
  const worldPaths = useMemo(
    () => buildWorldPaths(landData, simplifyStep),
    [landData, simplifyStep],
  );
  const lakePaths = useMemo(
    () => buildWorldPaths(lakesData, simplifyStep),
    [lakesData, simplifyStep],
  );

  const { clientToViewBox, moveCamera, cameraOptionsRef } = camera;
  useEffect(() => {
    if (!focusRequest) return;
    const el = viewportRef.current;
    const rect = el?.getBoundingClientRect();
    const insets = readMapInsets(el);
    const targetBBox = focusRequest.bbox;
    const boxW = Math.max(1, targetBBox.maxLon - targetBBox.minLon);
    const boxH = Math.max(1, targetBBox.maxLat - targetBBox.minLat);
    const boxCx = (targetBBox.minLon + targetBBox.maxLon) / 2;
    const boxCy = -(targetBBox.minLat + targetBBox.maxLat) / 2;

    let zoom = 2.5;
    let targetSvgX = 0;
    let targetSvgY = 0;
    if (rect && rect.width > 0 && rect.height > 0) {
      const visW = Math.max(1, rect.width - insets.left - insets.right);
      const visH = Math.max(1, rect.height);
      const scale = Math.min(rect.width / WORLD_W, rect.height / WORLD_H);
      zoom = clamp(
        Math.min(((visW / scale) * 0.36) / boxW, ((visH / scale) * 0.36) / boxH),
        1,
        2.2,
      );
      const relCenter = clientToViewBox({
        x: rect.left + insets.left + visW / 2,
        y: rect.top + visH / 2,
      });
      targetSvgX = relCenter.x - WORLD_W / 2;
      targetSvgY = relCenter.y - WORLD_H / 2;
    }

    const next = clampCamera(
      {
        x: targetSvgX - boxCx * zoom,
        y: targetSvgY - boxCy * zoom,
        zoom,
      },
      cameraOptionsRef.current,
    );
    moveCamera(next);
  }, [focusRequest, clientToViewBox, moveCamera, cameraOptionsRef]);

  const clientToLonLat = (clientX: number, clientY: number): LonLat => {
    const rel = camera.clientToViewBox({ x: clientX, y: clientY });
    const cam = camera.cameraRef.current;
    const cx = WORLD_W / 2;
    const cy = WORLD_H / 2;
    const x = -180 + cx + (rel.x - cx - cam.x) / cam.zoom;
    const y = -90 + cy + (rel.y - cy - cam.y) / cam.zoom;
    return [clamp(x, -180, 180), clamp(-y, -85, 85)];
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (interactionMode === 'select-region' && e.button === 0 && !e.shiftKey) {
      e.stopPropagation();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      const ll = clientToLonLat(e.clientX, e.clientY);
      setDragAnchor(ll);
      onChangeBBox({
        minLon: round1(ll[0]),
        maxLon: round1(Math.min(180, ll[0] + 0.5)),
        minLat: round1(ll[1]),
        maxLat: round1(Math.min(85, ll[1] + 0.5)),
      });
      return;
    }
    gestures.pointerHandlers.onPointerDown(e);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (edgeDrag) {
      const cur = clientToLonLat(e.clientX, e.clientY);
      const { edge, startBBox } = edgeDrag;
      if (edge === 'n' || edge === 's') {
        const fixed = edge === 'n' ? startBBox.minLat : startBBox.maxLat;
        onChangeBBox({
          ...startBBox,
          minLat: round1(Math.min(fixed, cur[1])),
          maxLat: round1(Math.max(fixed, cur[1])),
        });
      } else {
        const fixed = edge === 'e' ? startBBox.minLon : startBBox.maxLon;
        onChangeBBox({
          ...startBBox,
          minLon: round1(Math.min(fixed, cur[0])),
          maxLon: round1(Math.max(fixed, cur[0])),
        });
      }
      return;
    }
    if (moveDrag) {
      const cur = clientToLonLat(e.clientX, e.clientY);
      const { startLonLat, startBBox } = moveDrag;
      const w = startBBox.maxLon - startBBox.minLon;
      const h = startBBox.maxLat - startBBox.minLat;
      const dx = cur[0] - startLonLat[0];
      const dy = cur[1] - startLonLat[1];
      const minLon = clamp(startBBox.minLon + dx, -180, 180 - w);
      const minLat = clamp(startBBox.minLat + dy, -85, 85 - h);
      onChangeBBox({
        minLon: round1(minLon),
        maxLon: round1(minLon + w),
        minLat: round1(minLat),
        maxLat: round1(minLat + h),
      });
      return;
    }
    if (dragAnchor) {
      const cur = clientToLonLat(e.clientX, e.clientY);
      onChangeBBox({
        minLon: round1(Math.min(dragAnchor[0], cur[0])),
        maxLon: round1(Math.max(dragAnchor[0], cur[0])),
        minLat: round1(Math.min(dragAnchor[1], cur[1])),
        maxLat: round1(Math.max(dragAnchor[1], cur[1])),
      });
      return;
    }
    gestures.pointerHandlers.onPointerMove(e);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (edgeDrag) {
      setEdgeDrag(null);
      return;
    }
    if (moveDrag) {
      setMoveDrag(null);
      return;
    }
    if (dragAnchor) {
      setDragAnchor(null);
      return;
    }
    gestures.pointerHandlers.onPointerUp(e);
  };

  const handleBoxPointerDown = (e: React.PointerEvent<SVGRectElement>) => {
    if (interactionMode !== 'pan' || e.button !== 0 || e.shiftKey) return;
    e.stopPropagation();
    viewportRef.current?.setPointerCapture?.(e.pointerId);
    setMoveDrag({
      startLonLat: clientToLonLat(e.clientX, e.clientY),
      startBBox: { ...bbox },
    });
  };

  const handleEdgePointerDown =
    (edge: 'n' | 's' | 'e' | 'w') => (e: React.PointerEvent<SVGElement>) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      viewportRef.current?.setPointerCapture?.(e.pointerId);
      setEdgeDrag({ edge, startBBox: { ...bbox } });
    };

  const handleCornerPointerDown =
    (corner: 'nw' | 'ne' | 'sw' | 'se') =>
    (e: React.PointerEvent<SVGElement>) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      viewportRef.current?.setPointerCapture?.(e.pointerId);
      const opposite: LonLat =
        corner === 'nw'
          ? [bbox.maxLon, bbox.minLat]
          : corner === 'ne'
            ? [bbox.minLon, bbox.minLat]
            : corner === 'sw'
              ? [bbox.maxLon, bbox.maxLat]
              : [bbox.minLon, bbox.maxLat];
      setDragAnchor(opposite);
    };

  const strokeUnit = 1 / Math.max(0.5, zoom);

  const boxX = bbox.minLon;
  const boxY = -bbox.maxLat;
  const boxW = Math.max(0.5, bbox.maxLon - bbox.minLon);
  const boxH = Math.max(0.5, bbox.maxLat - bbox.minLat);

  const cornerHandles: {
    id: 'nw' | 'ne' | 'sw' | 'se';
    cx: number;
    cy: number;
    cursor: 'nwse-resize' | 'nesw-resize';
    label: string;
  }[] = [
    {
      id: 'nw',
      cx: boxX,
      cy: boxY,
      cursor: 'nwse-resize',
      label: 'Resize north-west corner',
    },
    {
      id: 'ne',
      cx: boxX + boxW,
      cy: boxY,
      cursor: 'nesw-resize',
      label: 'Resize north-east corner',
    },
    {
      id: 'sw',
      cx: boxX,
      cy: boxY + boxH,
      cursor: 'nesw-resize',
      label: 'Resize south-west corner',
    },
    {
      id: 'se',
      cx: boxX + boxW,
      cy: boxY + boxH,
      cursor: 'nwse-resize',
      label: 'Resize south-east corner',
    },
  ];

  const edgeHandles: {
    id: 'n' | 's' | 'e' | 'w';
    cx: number;
    cy: number;
    w: number;
    h: number;
    hitW: number;
    hitH: number;
    cursor: 'ns-resize' | 'ew-resize';
    label: string;
  }[] = [
    {
      id: 'n',
      cx: boxX + boxW / 2,
      cy: boxY,
      w: 4.8 * strokeUnit,
      h: 1.35 * strokeUnit,
      hitW: Math.min(boxW * 0.65, 10 * strokeUnit),
      hitH: 5.5 * strokeUnit,
      cursor: 'ns-resize',
      label: 'Resize north edge',
    },
    {
      id: 's',
      cx: boxX + boxW / 2,
      cy: boxY + boxH,
      w: 4.8 * strokeUnit,
      h: 1.35 * strokeUnit,
      hitW: Math.min(boxW * 0.65, 10 * strokeUnit),
      hitH: 5.5 * strokeUnit,
      cursor: 'ns-resize',
      label: 'Resize south edge',
    },
    {
      id: 'w',
      cx: boxX,
      cy: boxY + boxH / 2,
      w: 1.35 * strokeUnit,
      h: 4.8 * strokeUnit,
      hitW: 5.5 * strokeUnit,
      hitH: Math.min(boxH * 0.65, 10 * strokeUnit),
      cursor: 'ew-resize',
      label: 'Resize west edge',
    },
    {
      id: 'e',
      cx: boxX + boxW,
      cy: boxY + boxH / 2,
      w: 1.35 * strokeUnit,
      h: 4.8 * strokeUnit,
      hitW: 5.5 * strokeUnit,
      hitH: Math.min(boxH * 0.65, 10 * strokeUnit),
      cursor: 'ew-resize',
      label: 'Resize east edge',
    },
  ];

  const iconSize = compact ? 18 : 14;
  const interactionTools: MapCameraTool[] = [
    {
      id: 'pan',
      label: 'Pan Map (H)',
      icon: <Hand size={iconSize} />,
      active: interactionMode === 'pan',
      testId: 'world-tool-pan',
      onSelect: () => onChangeInteractionMode('pan'),
    },
    {
      id: 'select-region',
      label: 'Select Map Region (M)',
      icon: <BoxSelect size={iconSize} />,
      active: interactionMode === 'select-region',
      testId: 'world-tool-select-region',
      onSelect: () => onChangeInteractionMode('select-region'),
    },
  ];

  return (
    <div className={styles.canvasStage} data-testid="world-selector-stage">
      <div
        ref={viewportRef}
        className={styles.svgCanvas}
        data-mode={interactionMode}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={gestures.pointerHandlers.onPointerCancel}
        onPointerLeave={gestures.pointerHandlers.onPointerLeave}
      >
        <svg
          className={styles.svgCanvas}
          data-testid="world-selector-svg"
          data-mode={interactionMode}
          viewBox="-180 -90 360 180"
          preserveAspectRatio="xMidYMid meet"
        >
          <g
            ref={cameraGroupRef}
            data-testid="world-camera-group"
            transform={`translate(${camera.bakedCameraRef.current.x}, ${camera.bakedCameraRef.current.y}) scale(${camera.bakedCameraRef.current.zoom})`}
            style={{ transformOrigin: '0px 0px' }}
          >
            <WorldBaseArtwork
              worldPaths={worldPaths}
              lakePaths={lakePaths}
              oceanColor={palette?.ocean}
              graticuleColor={palette?.graticule}
              landColor={palette?.land}
              borderColor={palette?.border}
            />

            <g data-testid="world-selector-bbox">
              <rect
                x={boxX}
                y={boxY}
                width={boxW}
                height={boxH}
                fill="rgba(212, 163, 73, 0.16)"
                stroke="#fcd34d"
                strokeWidth={1.6}
                vectorEffect="non-scaling-stroke"
                pointerEvents={interactionMode === 'pan' ? 'all' : 'none'}
                style={
                  interactionMode === 'pan'
                    ? { cursor: moveDrag ? 'grabbing' : 'move' }
                    : undefined
                }
                onPointerDown={handleBoxPointerDown}
              />
              <rect
                x={boxX}
                y={boxY}
                width={boxW}
                height={boxH}
                fill="none"
                stroke="#141820"
                strokeWidth={0.8}
                strokeDasharray="6 4"
                vectorEffect="non-scaling-stroke"
                pointerEvents="none"
              />
            </g>

            {edgeHandles.map((handle) => (
              <g
                key={handle.id}
                data-testid={`world-crop-handle-${handle.id}`}
                aria-label={handle.label}
                style={{ cursor: handle.cursor }}
                pointerEvents="all"
                onPointerDown={handleEdgePointerDown(handle.id)}
              >
                <rect
                  x={handle.cx - handle.hitW / 2}
                  y={handle.cy - handle.hitH / 2}
                  width={handle.hitW}
                  height={handle.hitH}
                  fill="transparent"
                />
                <rect
                  x={handle.cx - handle.w / 2}
                  y={handle.cy - handle.h / 2}
                  width={handle.w}
                  height={handle.h}
                  rx={0.7 * strokeUnit}
                  fill="#fcd34d"
                  stroke="#141820"
                  strokeWidth={0.55 * strokeUnit}
                />
              </g>
            ))}

            {cornerHandles.map((handle) => {
              const size = 2.6 * strokeUnit;
              return (
                <g
                  key={handle.id}
                  data-testid={`world-crop-handle-${handle.id}`}
                  aria-label={handle.label}
                  style={{ cursor: handle.cursor }}
                  pointerEvents="all"
                  onPointerDown={handleCornerPointerDown(handle.id)}
                >
                  <circle
                    cx={handle.cx}
                    cy={handle.cy}
                    r={5 * strokeUnit}
                    fill="transparent"
                  />
                  <rect
                    x={handle.cx - size / 2}
                    y={handle.cy - size / 2}
                    width={size}
                    height={size}
                    rx={0.45 * strokeUnit}
                    fill="#fcd34d"
                    stroke="#141820"
                    strokeWidth={0.6 * strokeUnit}
                  />
                </g>
              );
            })}
          </g>
        </svg>
      </div>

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
        compact={compact}
        cameraPosition={cameraPosition === 'hidden' ? 'top-left' : cameraPosition}
        rightSidebarCollapsed={rightSidebarCollapsed}
        onToggleRightSidebar={onToggleRightSidebar}
        topTools={interactionTools}
        zoomLimit={camera.zoomLimit}
        onZoomIn={() => camera.scaleZoom(ZOOM_BUTTON_FACTOR)}
        onZoomOut={() => camera.scaleZoom(1 / ZOOM_BUTTON_FACTOR)}
        onResetCamera={camera.resetCamera}
      />
    </div>
  );
}
