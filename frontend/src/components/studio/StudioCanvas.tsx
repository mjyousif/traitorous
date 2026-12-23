import { Eye, EyeOff, Maximize2, Minus, Plus } from 'lucide-react';
import type React from 'react';
import { useId } from 'react';
import { MAP_NAME_FONT } from '../../data/mapTextMetrics';
import type {
  LoadedArtAsset,
  LoadedMapPack,
  MapViewBox,
  Point,
} from '../../types/mapPack';
import type {
  StudioDraft,
  StudioLayerVisibility,
  StudioStage,
  StudioTool,
} from '../../utils/studio/studioTypes';
import { InlineSvg } from '../ui/InlineSvg';
import type { DragTarget } from './hooks/useStudioCanvas';
import styles from './StudioCanvas.module.css';
import { StudioCanvasOverlays } from './StudioCanvasOverlays';

export interface StudioCanvasProps {
  draft: StudioDraft;
  liveMapPack: LoadedMapPack;
  stage: StudioStage;
  tool: StudioTool;
  vertexEditMode: boolean;
  brushActive?: boolean;
  maskPreviewUrl?: string | null;
  showMaskOverlay?: boolean;
  selectedProvinceId: string | null;
  layers: StudioLayerVisibility;
  onToggleLayer: (key: keyof StudioLayerVisibility) => void;
  svgRef: React.RefObject<SVGSVGElement | null>;
  zoom: number;
  pan: Point;
  edgeSourceId: string | null;
  pointerSvg: Point | null;
  crossingFlashIds: string[];
  onSetDrag: (drag: DragTarget | null) => void;
  onZoomBy: (delta: number) => void;
  onFitView: () => void;
  onSvgPointerDown: (e: React.PointerEvent<SVGSVGElement>) => void;
  onNodePointerDown: (provinceId: string, e: React.PointerEvent) => void;
  onSvgPointerMove: (e: React.PointerEvent<SVGSVGElement>) => void;
  onSvgPointerUp: () => void;
}

function renderStudioArt(asset: LoadedArtAsset | undefined, vb: MapViewBox) {
  if (!asset) return null;
  const inner =
    asset.kind === 'image' ? (
      <image
        href={asset.url}
        x={vb.x}
        y={vb.y}
        width={vb.width}
        height={vb.height}
        preserveAspectRatio="none"
      />
    ) : (
      <InlineSvg markup={asset.svg} />
    );
  const a = asset.alignment;
  if (!a) return inner;
  const transform =
    a.offsetX || a.offsetY || (a.scale !== undefined && a.scale !== 1)
      ? `translate(${a.offsetX ?? 0}, ${a.offsetY ?? 0}) scale(${a.scale ?? 1})`
      : undefined;
  return (
    <g
      transform={transform}
      opacity={a.opacity ?? 1}
      style={
        a.blendMode
          ? { mixBlendMode: a.blendMode as React.CSSProperties['mixBlendMode'] }
          : undefined
      }
    >
      {inner}
    </g>
  );
}

export function StudioCanvas({
  draft,
  liveMapPack,
  stage,
  tool,
  vertexEditMode,
  brushActive = false,
  maskPreviewUrl,
  showMaskOverlay = false,
  selectedProvinceId,
  layers,
  onToggleLayer,
  svgRef,
  zoom,
  pan,
  edgeSourceId,
  pointerSvg,
  crossingFlashIds,
  onSetDrag,
  onZoomBy,
  onFitView,
  onSvgPointerDown,
  onNodePointerDown,
  onSvgPointerMove,
  onSvgPointerUp,
}: StudioCanvasProps) {
  const stripeId = useId();
  const vb = draft.manifest.viewBox;
  const viewW = vb.width / zoom;
  const viewH = vb.height / zoom;
  const viewX = vb.x + (vb.width - viewW) / 2 + pan.x;
  const viewY = vb.y + (vb.height - viewH) / 2 + pan.y;
  const { theme } = draft.style;
  const useNative = theme.renderNativeBorders ?? !liveMapPack.art.foreground;

  // In the capture phase, because markers stop the event: a drag then ends
  // wherever the button is released.
  const capturePointer = (e: React.PointerEvent<SVGSVGElement>) => {
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // The pointer is already gone.
    }
  };

  return (
    <div className={styles.canvasStage} data-testid="studio-canvas-stage">
      <div className={styles.canvasHudTopLeft}>
        {(
          [
            ['borders', 'Borders'],
            ['art', 'Art'],
            ['graph', 'Graph'],
            ['markers', 'Markers'],
            ['labels', 'Labels'],
          ] as [keyof StudioLayerVisibility, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={styles.layerToggleBtn}
            data-active={layers[key]}
            onClick={() => onToggleLayer(key)}
          >
            {layers[key] ? <Eye size={12} /> : <EyeOff size={12} />}
            <span>{label}</span>
          </button>
        ))}
      </div>

      <svg
        ref={svgRef}
        className={styles.svgCanvas}
        data-testid="studio-canvas-svg"
        data-tool={brushActive ? 'brush' : stage === 'nodes' ? tool : 'select'}
        viewBox={`${viewX} ${viewY} ${viewW} ${viewH}`}
        onPointerDownCapture={capturePointer}
        onPointerDown={onSvgPointerDown}
        onPointerMove={onSvgPointerMove}
        onPointerUp={onSvgPointerUp}
        onPointerCancel={onSvgPointerUp}
        onWheel={(e) => {
          e.preventDefault();
          onZoomBy(e.deltaY < 0 ? 0.15 : -0.15);
        }}
      >
        <defs>
          <pattern
            id={stripeId}
            width={8}
            height={8}
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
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

        {layers.art && liveMapPack.art.background ? (
          renderStudioArt(liveMapPack.art.background, vb)
        ) : (
          <rect
            x={vb.x}
            y={vb.y}
            width={vb.width}
            height={vb.height}
            fill={theme.voidFill ?? '#2c2926'}
            stroke="rgba(255,255,255,0.14)"
            strokeWidth={1.5}
            data-testid="studio-void-backdrop"
          />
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
              const hasBgArt = Boolean(
                layers.art && liveMapPack.art.background,
              );
              const isSea = prov.type === 'SEA';
              const isSelected = selectedProvinceId === pid;
              const pStyle = prov.homePower
                ? draft.style.powers[prov.homePower]
                : undefined;
              const fill = isSea
                ? theme.seaFill
                : pStyle
                  ? pStyle.fillColor
                  : theme.neutralFill;
              const fillOpacity = hasBgArt
                ? isSea
                  ? 0.28
                  : pStyle
                    ? (pStyle.fillOpacity ?? theme.defaultFillOpacity)
                    : 0.35
                : isSea || !pStyle
                  ? 1
                  : (pStyle.fillOpacity ?? theme.defaultFillOpacity);
              const pathEl = (
                <path
                  key={hasBgArt || isSea || !pStyle ? `poly_${pid}` : undefined}
                  data-studio-prov={pid}
                  d={geom.path}
                  fill={fill}
                  fillOpacity={fillOpacity}
                  stroke={
                    isSelected
                      ? '#facc15'
                      : useNative
                        ? isSea
                          ? (theme.seaBorderColor ?? '#4b6c80')
                          : (theme.borderColor ?? '#2f2a24')
                        : 'none'
                  }
                  strokeWidth={
                    isSelected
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
                    if (stage !== 'nodes') {
                      e.stopPropagation();
                      onNodePointerDown(pid, e);
                    }
                  }}
                />
              );
              if (!hasBgArt && !isSea && pStyle) {
                return (
                  <g key={`poly_${pid}`}>
                    <path
                      data-studio-underlay={pid}
                      d={geom.path}
                      fill="#ffffff"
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

        {layers.art &&
          liveMapPack.art.foreground &&
          renderStudioArt(liveMapPack.art.foreground, vb)}

        {showMaskOverlay && maskPreviewUrl && (
          <image
            href={maskPreviewUrl}
            x={vb.x}
            y={vb.y}
            width={vb.width}
            height={vb.height}
            opacity={0.48}
            preserveAspectRatio="none"
            pointerEvents="none"
            data-testid="studio-terrain-mask-overlay"
          />
        )}

        {layers.labels &&
          Object.entries(draft.style.provinces).map(([pid, pStyle]) => {
            const prov = draft.nodes.provinces[pid];
            if (!prov || !pStyle.name) return null;
            const typ = draft.style.typography[prov.type];
            const txt = typ.uppercase ? prov.name.toUpperCase() : prov.name;
            return (
              <text
                key={`lbl_${pid}`}
                transform={`translate(${pStyle.name.x}, ${pStyle.name.y}) rotate(${pStyle.name.angle})`}
                textAnchor="middle"
                dominantBaseline="central"
                fontFamily={MAP_NAME_FONT}
                fontStyle={typ.fontStyle}
                fontWeight={typ.fontWeight}
                fontSize={pStyle.name.size}
                fill={prov.type === 'SEA' ? '#1e3a5f' : '#1f2937'}
                stroke={typ.halo ? '#fef3c7' : 'none'}
                strokeWidth={typ.halo ? 2.5 : 0}
                paintOrder="stroke"
                pointerEvents="none"
              >
                {txt}
              </text>
            );
          })}

        {layers.markers &&
          Object.entries(draft.style.provinces).map(([pid, pStyle]) => {
            const prov = draft.nodes.provinces[pid];
            if (!prov || !prov.isSupplyCenter || !pStyle.star) return null;
            const fill = prov.homePower
              ? (draft.style.powers[prov.homePower]?.color ?? '#f59e0b')
              : '#475569';
            return (
              <circle
                key={`star_${pid}`}
                cx={pStyle.star[0]}
                cy={pStyle.star[1]}
                r={5.5}
                fill={fill}
                stroke="#ffffff"
                strokeWidth={1.5}
                pointerEvents="none"
              />
            );
          })}

        {layers.markers &&
          draft.nodes.startingUnits.map((u) => {
            const pStyle = draft.style.provinces[u.province];
            if (!pStyle) return null;
            const [ux, uy] =
              u.coast && pStyle.coasts?.[u.coast]
                ? pStyle.coasts[u.coast]
                : pStyle.unit;
            const color = draft.style.powers[u.power]?.color ?? '#334155';
            return (
              <g
                key={`unit_${u.id}`}
                transform={`translate(${ux}, ${uy})`}
                pointerEvents="none"
              >
                <circle r={11} fill={color} stroke="#ffffff" strokeWidth={2} />
                <text
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill="#ffffff"
                  fontSize={10}
                  fontWeight={800}
                >
                  {u.unitType}
                </text>
              </g>
            );
          })}

        <StudioCanvasOverlays
          draft={draft}
          stage={stage}
          tool={tool}
          vertexEditMode={vertexEditMode}
          selectedProvinceId={selectedProvinceId}
          layers={layers}
          edgeSourceId={edgeSourceId}
          pointerSvg={pointerSvg}
          crossingFlashIds={crossingFlashIds}
          onSetDrag={onSetDrag}
          onNodePointerDown={onNodePointerDown}
        />
      </svg>

      <div className={styles.zoomControls}>
        <button
          type="button"
          className={styles.zoomBtn}
          aria-label="Zoom out"
          onClick={() => onZoomBy(-0.2)}
        >
          <Minus size={14} />
        </button>
        <span className={styles.zoomReadout}>{Math.round(zoom * 100)}%</span>
        <button
          type="button"
          className={styles.zoomBtn}
          aria-label="Zoom in"
          onClick={() => onZoomBy(0.2)}
        >
          <Plus size={14} />
        </button>
        <button
          type="button"
          className={styles.zoomBtn}
          aria-label="Fit map to view"
          onClick={onFitView}
        >
          <Maximize2 size={14} />
        </button>
      </div>
    </div>
  );
}
