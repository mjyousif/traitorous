import type React from 'react';
import { useCallback, useId, useRef, useState } from 'react';
import type { LoadedMapPack, Point } from '../../types/mapPack';
import type { CameraPosition } from '../../utils/displayPrefs';
import type { DrawnProvinceTerrain } from '../../utils/studio/applyDrawnProvince';
import type { SnapMagneticResult } from '../../utils/studio/magneticLasso';
import { countryColors } from '../../utils/countryTones';
import type { StudioMapPalette } from '../../utils/studio/studioMapPalette';
import type {
  StudioDraft,
  StudioLayerVisibility,
  StudioReferenceUnderlayVisibility,
  StudioStage,
  StudioTool,
} from '../../utils/studio/studioTypes';
import type { ScrollAction } from '../../utils/wheelIntent';
import { useMapCamera } from '../map/hooks/useMapCamera';
import { useMapGestures } from '../map/hooks/useMapGestures';
import { MapCameraControls } from '../map/hud/MapCameraControls';
import { InlineSvg } from '../ui/InlineSvg';
import type { DragTarget } from './hooks/useStudioCanvas';
import { MagneticLassoOverlay } from './MagneticLassoOverlay';
import styles from './StudioCanvas.module.css';
import { renderStudioArt } from './StudioCanvasHud';
import { StudioCanvasOverlays } from './StudioCanvasOverlays';
import { buildProvinceCameraTools } from './studioProvinceTools';
import {
  StudioReferenceOverlays,
  StudioSilhouetteBackdrop,
} from './StudioReferenceLayers';
import { StudioStaticMarkersLayer } from './StudioStaticMarkersLayer';

const ZOOM_BUTTON_FACTOR = 1.5;

export interface MagneticCanvasState {
  tool: StudioTool;
  activeTerrain: DrawnProvinceTerrain | null;
  underlays: StudioReferenceUnderlayVisibility;
  anchors: Point[];
  segments: Point[][];
  hoverSnap: SnapMagneticResult | null;
  previewSegment: Point[] | null;
  undoPoint: () => void;
  closeLoop: () => void;
  cancelLoop: () => void;
}

export interface StudioCanvasProps {
  draft: StudioDraft;
  liveMapPack: LoadedMapPack;
  stage: StudioStage;
  tool: StudioTool;
  onChangeTool?: (next: StudioTool) => void;
  straightToggle?: boolean;
  onSetStraight?: (straight: boolean) => void;
  magnetic?: MagneticCanvasState;
  selectedProvinceId: string | null;
  highlightedProvinceIds?: string[];
  layers: StudioLayerVisibility;
  onToggleLayer: (key: keyof StudioLayerVisibility) => void;
  svgRef: React.RefObject<SVGSVGElement | null>;
  clientToBoardRef: React.RefObject<
    ((clientX: number, clientY: number) => Point) | null
  >;
  onZoomChange?: (zoom: number) => void;
  edgeSourceId: string | null;
  pointerSvg: Point | null;
  splitPoints?: Point[];
  compact?: boolean;
  cameraPosition?: CameraPosition;
  scrollAction?: ScrollAction;
  rightSidebarCollapsed?: boolean;
  onToggleRightSidebar?: () => void;
  palette?: StudioMapPalette;
  referenceImageUrl?: string | null;
  hasReferenceRaster?: boolean;
  onMagicWandPreview?: (pt: Point, tolerance: number) => Point[] | null;
  onMagicWandCommit?: (ring: Point[]) => void;
  onEraseIslandAt?: (pt: Point) => void;
  onSetDrag: (drag: DragTarget | null) => void;
  onSvgPointerDown: (e: React.PointerEvent<SVGSVGElement>) => boolean;
  onNodePointerDown: (
    provinceId: string,
    e: React.PointerEvent,
    options?: { fromPolygon?: boolean },
  ) => void;
  onSvgPointerMove: (e: React.PointerEvent<SVGSVGElement>) => boolean;
  onSvgPointerUp: (e?: React.PointerEvent<SVGSVGElement>) => void;
}

const DEFAULT_UNDERLAYS: StudioReferenceUnderlayVisibility = {
  coastline: true,
  rivers: true,
  borders: true,
  admin1: true,
};

export function StudioCanvas({
  draft,
  liveMapPack,
  stage,
  tool,
  onChangeTool,
  straightToggle = false,
  onSetStraight,
  magnetic,
  selectedProvinceId,
  highlightedProvinceIds = [],
  layers,
  svgRef,
  clientToBoardRef,
  onZoomChange,
  edgeSourceId,
  pointerSvg,
  splitPoints = [],
  compact = false,
  cameraPosition = 'top-left',
  scrollAction = 'auto',
  rightSidebarCollapsed = false,
  onToggleRightSidebar,
  palette,
  referenceImageUrl,
  hasReferenceRaster = false,
  onMagicWandPreview,
  onMagicWandCommit,
  onEraseIslandAt,
  onSetDrag,
  onSvgPointerDown,
  onNodePointerDown,
  onSvgPointerMove,
  onSvgPointerUp,
}: StudioCanvasProps) {
  const stripeId = useId();
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const cameraGroupRef = useRef<SVGGElement | null>(null);
  const erasingRef = useRef(false);
  const wandDragRef = useRef<{
    pt: Point;
    startY: number;
    tolerance: number;
    ring: Point[] | null;
  } | null>(null);
  const [wandPreview, setWandPreview] = useState<{
    ring: Point[];
    tolerance: number;
    anchor: Point;
  } | null>(null);
  const vb = draft.manifest.viewBox;
  const centerX = vb.x + vb.width / 2;
  const centerY = vb.y + vb.height / 2;
  const [zoomValue, setZoomValue] = useState(1);

  const handleCameraSync = useCallback(() => {}, []);
  const handleZoomReport = useCallback(
    (percent: number) => {
      const next = percent / 100;
      setZoomValue(next);
      onZoomChange?.(next);
    },
    [onZoomChange],
  );

  const camera = useMapCamera({
    svgRef: viewportRef,
    cameraGroupRef,
    compact,
    activePower: draft.nodes.powers[0]?.id ?? 'ENGLAND',
    startPoint: null,
    onZoomChange: handleZoomReport,
    onCameraSync: handleCameraSync,
    scrollAction,
    viewBox: vb,
  });
  const gestures = useMapGestures(viewportRef, camera);

  // Expose inverse-camera coordinate conversion to `useStudioCanvas`.
  clientToBoardRef.current = (clientX: number, clientY: number): Point => {
    const rel = camera.clientToViewBox({ x: clientX, y: clientY });
    const cam = camera.cameraRef.current;
    const cx = vb.width / 2;
    const cy = vb.height / 2;
    return {
      x: Math.round(vb.x + cx + (rel.x - cx - cam.x) / cam.zoom),
      y: Math.round(vb.y + cy + (rel.y - cy - cam.y) / cam.zoom),
    };
  };

  const { theme } = draft.style;
  const useNative = theme.renderNativeBorders ?? !liveMapPack.art.foreground;
  const hasBgArt = Boolean(layers.art && liveMapPack.art.background);
  const isMagneticDrawing =
    stage === 'provinces' &&
    (tool === 'draw-land' ||
      tool === 'draw-sea' ||
      tool === 'draw-impassable' ||
      tool === 'split');
  const isSplitMode = stage === 'provinces' && tool === 'split';
  const isEraseMode = stage === 'provinces' && tool === 'erase-island';
  const isMagicWandMode = stage === 'provinces' && tool === 'magic-wand';
  const effectiveTool = stage === 'provinces' ? tool : 'select';

  const capturePointer = (e: React.PointerEvent<SVGSVGElement>) => {
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // The pointer is already gone.
    }
  };

  const handleViewportPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
  ) => {
    // Pass straight to `useMapGestures` for multi-touch pinch, middle/shift/space pan, etc.
    gestures.pointerHandlers.onPointerDown(e);
  };

  const handleSvgDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (isMagicWandMode && e.button === 0 && !e.shiftKey) {
      const pt = clientToBoardRef.current!(e.clientX, e.clientY);
      const tolerance = 36;
      const ring = onMagicWandPreview?.(pt, tolerance) ?? null;
      wandDragRef.current = { pt, startY: e.clientY, tolerance, ring };
      setWandPreview(ring ? { ring, tolerance, anchor: pt } : null);
      e.stopPropagation();
      capturePointer(e);
      return;
    }
    if (isEraseMode && e.button === 0 && !e.shiftKey) {
      erasingRef.current = true;
      onEraseIslandAt?.(clientToBoardRef.current!(e.clientX, e.clientY));
      e.stopPropagation();
      capturePointer(e);
      return;
    }
    const consumed = onSvgPointerDown(e);
    if (consumed) {
      e.stopPropagation();
      capturePointer(e);
    }
  };

  const handleSvgMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (isMagicWandMode && wandDragRef.current) {
      const drag = wandDragRef.current;
      // Dragging up increases tolerance; dragging down decreases tolerance.
      const deltaY = drag.startY - e.clientY;
      const nextTol = Math.max(
        5,
        Math.min(110, Math.round(36 + deltaY * 0.35)),
      );
      if (nextTol !== drag.tolerance) {
        drag.tolerance = nextTol;
        const ring = onMagicWandPreview?.(drag.pt, nextTol) ?? null;
        drag.ring = ring;
        setWandPreview(
          ring ? { ring, tolerance: nextTol, anchor: drag.pt } : null,
        );
      }
      e.stopPropagation();
      return;
    }
    if (isEraseMode && erasingRef.current) {
      onEraseIslandAt?.(clientToBoardRef.current!(e.clientX, e.clientY));
      e.stopPropagation();
      return;
    }
    const consumed = onSvgPointerMove(e);
    if (consumed) {
      e.stopPropagation();
    }
  };

  const handleSvgUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (wandDragRef.current) {
      const { ring } = wandDragRef.current;
      wandDragRef.current = null;
      setWandPreview(null);
      if (ring && ring.length >= 3) {
        onMagicWandCommit?.(ring);
      }
      return;
    }
    erasingRef.current = false;
    onSvgPointerUp(e);
  };

  return (
    <div className={styles.canvasStage} data-testid="studio-canvas-stage">
      <div
        ref={viewportRef}
        className={styles.cameraViewport}
        data-testid="studio-camera-viewport"
        data-tool={effectiveTool}
        onPointerDown={handleViewportPointerDown}
        onPointerMove={gestures.pointerHandlers.onPointerMove}
        onPointerUp={gestures.pointerHandlers.onPointerUp}
        onPointerCancel={gestures.pointerHandlers.onPointerCancel}
        onPointerLeave={gestures.pointerHandlers.onPointerLeave}
      >
        <svg
          ref={svgRef}
          className={styles.svgCanvas}
          data-testid="studio-canvas-svg"
          data-tool={effectiveTool}
          viewBox={`${vb.x} ${vb.y} ${vb.width} ${vb.height}`}
          onPointerDown={handleSvgDown}
          onPointerMove={handleSvgMove}
          onPointerUp={handleSvgUp}
          onPointerCancel={handleSvgUp}
        >
          <defs>
            <pattern
              id={stripeId}
              width={8}
              height={8}
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              {!hasBgArt && (
                <rect
                  width={8}
                  height={8}
                  fill={palette?.neutralFill ?? theme.neutralFill}
                />
              )}
              <rect
                width={4}
                height={8}
                fill={theme.impassableStripeColor ?? '#000000'}
                fillOpacity={theme.impassableStripeOpacity ?? 0.14}
              />
            </pattern>
            {liveMapPack.art.defs?.kind === 'svg' && (
              <InlineSvg markup={liveMapPack.art.defs.svg} />
            )}
          </defs>

          <g
            ref={cameraGroupRef}
            data-testid="map-camera-group"
            className={styles.cameraSceneGroup}
            transform={`translate(${camera.bakedCameraRef.current.x}, ${camera.bakedCameraRef.current.y}) scale(${camera.bakedCameraRef.current.zoom})`}
            style={{ transformOrigin: `${centerX}px ${centerY}px` }}
          >
            {hasBgArt ? (
              renderStudioArt(liveMapPack.art.background, vb)
            ) : (
              <>
                <rect
                  x={vb.x}
                  y={vb.y}
                  width={vb.width}
                  height={vb.height}
                  fill={palette?.ocean ?? theme.voidFill ?? '#2c2926'}
                  stroke="rgba(255,255,255,0.14)"
                  strokeWidth={1.5}
                  data-testid="studio-void-backdrop"
                />
                <StudioSilhouetteBackdrop
                  silhouette={draft.lockedSilhouette}
                  viewBox={vb}
                  oceanColor={palette?.ocean}
                  landColor={palette?.land}
                  visible={
                    Boolean(draft.lockedSilhouette) &&
                    (magnetic?.underlays.coastline ?? true)
                  }
                />
                {referenceImageUrl && (
                  <image
                    href={referenceImageUrl}
                    x={vb.x}
                    y={vb.y}
                    width={vb.width}
                    height={vb.height}
                    preserveAspectRatio="none"
                    opacity={0.42}
                    pointerEvents="none"
                    data-testid="studio-reference-image-overlay"
                  />
                )}
              </>
            )}

            {layers.borders &&
              Object.entries(draft.geometry.provinces)
                .sort(([idA], [idB]) => {
                  const sA = draft.nodes.provinces[idA]?.type === 'SEA' ? 0 : 1;
                  const sB = draft.nodes.provinces[idB]?.type === 'SEA' ? 0 : 1;
                  return sA - sB;
                })
                .map(([pid, geom]) => {
                  const prov = draft.nodes.provinces[pid];
                  if (!prov) return null;
                  const isSea = prov.type === 'SEA';
                  const isHighlighted =
                    selectedProvinceId === pid ||
                    highlightedProvinceIds.includes(pid);
                  const rawPowerColor =
                    prov.homePower &&
                    (draft.style.powers[prov.homePower]?.color ??
                      liveMapPack.powerMeta[prov.homePower]?.fillColor);
                  const homeFill = rawPowerColor
                    ? countryColors(rawPowerColor, palette?.countryTones)
                        .fillColor
                    : undefined;
                  const fill = isSea
                    ? (palette?.seaFill ?? theme.seaFill)
                    : (homeFill ?? palette?.neutralFill ?? theme.neutralFill);
                  const fillOpacity = isSea
                    ? hasBgArt
                      ? 0.28
                      : 1
                    : homeFill
                      ? (palette?.defaultFillOpacity ??
                        theme.defaultFillOpacity)
                      : hasBgArt
                        ? 0.35
                        : 1;
                  const pathEl = (
                    <path
                      key={
                        hasBgArt || isSea || !homeFill
                          ? `poly_${pid}`
                          : undefined
                      }
                      data-studio-prov={pid}
                      d={geom.path}
                      fill={fill}
                      fillOpacity={fillOpacity}
                      stroke={
                        isHighlighted
                          ? '#facc15'
                          : useNative
                            ? isSea
                              ? (palette?.border ??
                                theme.seaBorderColor ??
                                '#4b6c80')
                              : (palette?.border ??
                                theme.borderColor ??
                                '#2f2a24')
                            : 'none'
                      }
                      strokeWidth={
                        isHighlighted
                          ? 3
                          : useNative
                            ? isSea
                              ? (theme.seaBorderWidth ?? 1.0)
                              : (theme.borderWidth ?? 1.2)
                            : 0
                      }
                      strokeDasharray={
                        useNative && isSea
                          ? (theme.seaBorderDasharray ?? '5 4')
                          : undefined
                      }
                      onPointerDown={(e) => {
                        if (
                          !isMagneticDrawing &&
                          !isSplitMode &&
                          !isEraseMode &&
                          !isMagicWandMode
                        ) {
                          if (stage === 'provinces' && tool === 'select') {
                            onNodePointerDown(pid, e, { fromPolygon: true });
                            return;
                          }
                          e.stopPropagation();
                          onNodePointerDown(pid, e, { fromPolygon: true });
                        }
                      }}
                    />
                  );
                  if (!hasBgArt && !isSea && homeFill) {
                    return (
                      <g key={`poly_${pid}`}>
                        <path
                          data-studio-underlay={pid}
                          d={geom.path}
                          fill={palette?.land ?? theme.neutralFill}
                          fillOpacity={1}
                          stroke="none"
                          pointerEvents="none"
                        />
                        {pathEl}
                      </g>
                    );
                  }
                  return pathEl;
                })}

            {layers.borders &&
              draft.geometry.impassableShapes.map((shape) =>
                shape.kind === 'polygon' ? (
                  <polygon
                    key={shape.id}
                    points={shape.geometry}
                    transform={shape.transform}
                    fill={`url(#${stripeId})`}
                    stroke={theme.borderColor ?? '#2f2a24'}
                    strokeWidth={theme.borderWidth ?? 1.2}
                    pointerEvents="none"
                  />
                ) : (
                  <path
                    key={shape.id}
                    d={shape.geometry}
                    transform={shape.transform}
                    fill={`url(#${stripeId})`}
                    stroke={theme.borderColor ?? '#2f2a24'}
                    strokeWidth={theme.borderWidth ?? 1.2}
                    pointerEvents="none"
                  />
                ),
              )}

            <StudioReferenceOverlays
              silhouette={draft.lockedSilhouette}
              underlays={magnetic?.underlays ?? DEFAULT_UNDERLAYS}
              zoom={zoomValue}
              visible={stage === 'provinces'}
            />

            {layers.art &&
              liveMapPack.art.foreground &&
              renderStudioArt(liveMapPack.art.foreground, vb)}

            <StudioStaticMarkersLayer
              draft={draft}
              layers={layers}
              zoom={zoomValue}
            />

            <StudioCanvasOverlays
              draft={draft}
              stage={stage}
              tool={tool}
              zoom={zoomValue}
              disableNodeHit={isMagneticDrawing || tool === 'split'}
              selectedProvinceId={selectedProvinceId}
              highlightedProvinceIds={highlightedProvinceIds}
              layers={layers}
              edgeSourceId={edgeSourceId}
              pointerSvg={pointerSvg}
              onSetDrag={(d) => {
                onSetDrag(d);
              }}
              onNodePointerDown={onNodePointerDown}
            />

            {wandPreview && wandPreview.ring.length >= 3 && (
              <g pointerEvents="none" data-testid="studio-magic-wand-preview">
                <polygon
                  points={wandPreview.ring.map((p) => `${p.x},${p.y}`).join(' ')}
                  fill="#facc15"
                  fillOpacity={0.28}
                  stroke="#facc15"
                  strokeWidth={2 / Math.max(1, zoomValue)}
                  strokeLinejoin="round"
                />
                <text
                  x={wandPreview.anchor.x}
                  y={wandPreview.anchor.y - 10 / Math.max(1, zoomValue)}
                  textAnchor="middle"
                  fill="#fef08a"
                  stroke="#0f172a"
                  strokeWidth={3 / Math.max(1, zoomValue)}
                  paintOrder="stroke"
                  fontSize={12 / Math.max(1, zoomValue)}
                  fontWeight={700}
                >
                  Tolerance: {wandPreview.tolerance}
                </text>
              </g>
            )}

            {magnetic && (
              <MagneticLassoOverlay
                active={
                  stage === 'provinces' &&
                  (isMagneticDrawing || magnetic.anchors.length > 0)
                }
                terrain={magnetic.activeTerrain}
                anchors={magnetic.anchors}
                segments={magnetic.segments}
                hoverSnap={magnetic.hoverSnap}
                previewSegment={magnetic.previewSegment}
                zoom={zoomValue}
              />
            )}
            {isSplitMode && splitPoints.length > 0 && (
              <g pointerEvents="none" data-testid="studio-split-preview">
                {(() => {
                  const inv = 1 / Math.max(1, zoomValue);
                  const previewPts = pointerSvg
                    ? [...splitPoints, pointerSvg]
                    : splitPoints;
                  const ptsAttr = previewPts
                    .map((p) => `${p.x},${p.y}`)
                    .join(' ');
                  return (
                    <>
                      <polyline
                        points={ptsAttr}
                        fill="none"
                        stroke="#0f172a"
                        strokeWidth={4 * inv}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        opacity={0.75}
                      />
                      <polyline
                        points={ptsAttr}
                        fill="none"
                        stroke="#fcd34d"
                        strokeWidth={2 * inv}
                        strokeDasharray={`${6 * inv} ${4 * inv}`}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      {splitPoints.map((p, i) => (
                        <circle
                          key={`sp-${i}`}
                          cx={p.x}
                          cy={p.y}
                          r={3.8 * inv}
                          fill="#fcd34d"
                          stroke="#0f172a"
                          strokeWidth={1.2 * inv}
                        />
                      ))}
                    </>
                  );
                })()}
              </g>
            )}
          </g>
        </svg>
      </div>

      <MapCameraControls
        compact={compact}
        cameraPosition={cameraPosition}
        rightSidebarCollapsed={rightSidebarCollapsed}
        onToggleRightSidebar={onToggleRightSidebar}
        topTools={
          stage === 'provinces' && onChangeTool
            ? buildProvinceCameraTools(
                tool,
                onChangeTool,
                compact,
                straightToggle,
                onSetStraight,
                Boolean(
                  selectedProvinceId &&
                    draft.nodes.provinces[selectedProvinceId],
                ),
                hasReferenceRaster,
              )
            : undefined
        }
        zoomLimit={camera.zoomLimit}
        onZoomIn={() => camera.scaleZoom(ZOOM_BUTTON_FACTOR)}
        onZoomOut={() => camera.scaleZoom(1 / ZOOM_BUTTON_FACTOR)}
        onResetCamera={camera.resetCamera}
      />
    </div>
  );
}
