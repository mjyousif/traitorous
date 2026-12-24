import type React from 'react';
import type { Point } from '../../types/mapPack';
import { parseMultiPolygonPath } from '../../utils/studio/polygonGenerator';
import type {
  StudioDraft,
  StudioLayerVisibility,
  StudioStage,
  StudioTool,
} from '../../utils/studio/studioTypes';
import type { DragTarget } from './hooks/useStudioCanvas';
import styles from './StudioCanvas.module.css';

export interface StudioCanvasOverlaysProps {
  draft: StudioDraft;
  stage: StudioStage;
  tool: StudioTool;
  vertexEditMode: boolean;
  selectedProvinceId: string | null;
  highlightedProvinceIds?: string[];
  layers: StudioLayerVisibility;
  edgeSourceId: string | null;
  pointerSvg: Point | null;
  crossingFlashIds: string[];
  onSetDrag: (drag: DragTarget | null) => void;
  onNodePointerDown: (provinceId: string, e: React.PointerEvent) => void;
}

export function StudioCanvasOverlays({
  draft,
  stage,
  tool,
  vertexEditMode,
  selectedProvinceId,
  highlightedProvinceIds = [],
  layers,
  edgeSourceId,
  pointerSvg,
  crossingFlashIds,
  onSetDrag,
  onNodePointerDown,
}: StudioCanvasOverlaysProps) {
  const vertexHandles: Point[] = [];
  const hasLockedSilhouette = Boolean(
    draft.lockedSilhouette && draft.lockedSilhouette.landPolygons.length > 0,
  );
  if (
    stage === 'borders' &&
    vertexEditMode &&
    layers.borders &&
    !hasLockedSilhouette
  ) {
    const seen = new Set<string>();
    for (const geom of Object.values(draft.geometry.provinces)) {
      for (const ring of parseMultiPolygonPath(geom.path)) {
        for (const pt of ring) {
          const key = `${Math.round(pt.x / 2)}_${Math.round(pt.y / 2)}`;
          if (!seen.has(key)) {
            seen.add(key);
            vertexHandles.push(pt);
          }
        }
      }
    }
  }

  const selectedStyle = selectedProvinceId
    ? draft.style.provinces[selectedProvinceId]
    : undefined;

  return (
    <g>
      {layers.graph &&
        draft.edges.map((edge) => {
          const a = draft.nodePositions[edge.from];
          const b = draft.nodePositions[edge.to];
          if (!a || !b) return null;
          const isCrossing = crossingFlashIds.includes(edge.id);
          const stroke = isCrossing
            ? '#ef4444'
            : edge.mode === 'border'
              ? '#94a3b8'
              : edge.mode === 'fleet'
                ? '#0284c7'
                : edge.mode === 'both'
                  ? '#10b981'
                  : '#d97706';
          return (
            <line
              key={edge.id}
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke={stroke}
              strokeWidth={isCrossing ? 4 : edge.mode === 'border' ? 1.6 : 2.2}
              strokeDasharray={
                edge.mode === 'border'
                  ? '3 4'
                  : edge.mode === 'fleet'
                    ? '5 4'
                    : undefined
              }
              opacity={edge.mode === 'border' && !isCrossing ? 0.85 : 1}
              className={isCrossing ? styles.crossingFlash : undefined}
              pointerEvents="none"
            />
          );
        })}

      {stage === 'nodes' &&
        tool === 'draw-edge' &&
        edgeSourceId &&
        draft.nodePositions[edgeSourceId] &&
        pointerSvg && (
          <line
            x1={draft.nodePositions[edgeSourceId].x}
            y1={draft.nodePositions[edgeSourceId].y}
            x2={pointerSvg.x}
            y2={pointerSvg.y}
            stroke="#facc15"
            strokeWidth={2.5}
            strokeDasharray="4 4"
            pointerEvents="none"
          />
        )}

      {layers.graph &&
        Object.entries(draft.nodes.provinces).map(([pid, prov]) => {
          const pt = draft.nodePositions[pid];
          if (!pt) return null;
          const isHighlighted =
            selectedProvinceId === pid || highlightedProvinceIds.includes(pid);
          const nodeFill =
            prov.type === 'SEA'
              ? '#0284c7'
              : prov.type === 'IMPASSABLE'
                ? '#475569'
                : prov.type === 'COAST'
                  ? '#16a34a'
                  : '#b45309';
          return (
            <g
              key={`node_${pid}`}
              transform={`translate(${pt.x}, ${pt.y})`}
              data-testid={`studio-node-${pid}`}
              style={{ cursor: stage === 'nodes' ? 'pointer' : 'default' }}
              onPointerDown={(e) => onNodePointerDown(pid, e)}
            >
              <circle r={16} fill="transparent" />
              <circle
                r={isHighlighted ? 12 : 9}
                fill={nodeFill}
                stroke={isHighlighted ? '#facc15' : '#ffffff'}
                strokeWidth={isHighlighted ? 2.8 : 1.5}
              />
              {stage === 'nodes' && (
                <text
                  y={-14}
                  textAnchor="middle"
                  fontSize={9}
                  fontWeight={700}
                  fill="#f8fafc"
                  stroke="#0f172a"
                  strokeWidth={2.2}
                  paintOrder="stroke"
                >
                  {pid}
                </text>
              )}
            </g>
          );
        })}

      {vertexHandles.map((pt) => (
        <circle
          key={`vx_${pt.x}_${pt.y}`}
          cx={pt.x}
          cy={pt.y}
          r={5}
          fill="#f59e0b"
          stroke="#0f172a"
          strokeWidth={1.5}
          style={{ cursor: 'move' }}
          onPointerDown={(e) => {
            e.stopPropagation();
            onSetDrag({ kind: 'vertex', origin: pt, current: pt });
          }}
        />
      ))}

      {stage === 'style' && selectedProvinceId && selectedStyle && (
        <g>
          <circle
            cx={selectedStyle.unit[0]}
            cy={selectedStyle.unit[1]}
            r={7}
            fill="#38bdf8"
            stroke="#0f172a"
            strokeWidth={1.5}
            style={{ cursor: 'grab' }}
            onPointerDown={(e) => {
              e.stopPropagation();
              onSetDrag({
                kind: 'marker',
                provinceId: selectedProvinceId,
                marker: 'unit',
              });
            }}
          />
          {selectedStyle.star && (
            <circle
              cx={selectedStyle.star[0]}
              cy={selectedStyle.star[1]}
              r={7}
              fill="#fbbf24"
              stroke="#0f172a"
              strokeWidth={1.5}
              style={{ cursor: 'grab' }}
              onPointerDown={(e) => {
                e.stopPropagation();
                onSetDrag({
                  kind: 'marker',
                  provinceId: selectedProvinceId,
                  marker: 'star',
                });
              }}
            />
          )}
          {selectedStyle.dislodged && (
            <circle
              cx={selectedStyle.dislodged[0]}
              cy={selectedStyle.dislodged[1]}
              r={6}
              fill="#f87171"
              stroke="#0f172a"
              strokeWidth={1.5}
              style={{ cursor: 'grab' }}
              onPointerDown={(e) => {
                e.stopPropagation();
                onSetDrag({
                  kind: 'marker',
                  provinceId: selectedProvinceId,
                  marker: 'dislodged',
                });
              }}
            />
          )}
          {selectedStyle.coasts &&
            Object.entries(selectedStyle.coasts).map(([coast, pos]) => (
              <circle
                key={`coast_h_${coast}`}
                cx={pos[0]}
                cy={pos[1]}
                r={6}
                fill="#34d399"
                stroke="#0f172a"
                strokeWidth={1.5}
                style={{ cursor: 'grab' }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onSetDrag({
                    kind: 'coast-marker',
                    provinceId: selectedProvinceId,
                    coast,
                  });
                }}
              />
            ))}
          {selectedStyle.name && (
            <>
              <rect
                x={selectedStyle.name.x - 6}
                y={selectedStyle.name.y - 6}
                width={12}
                height={12}
                rx={2}
                fill="#c084fc"
                stroke="#0f172a"
                strokeWidth={1.5}
                style={{ cursor: 'grab' }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onSetDrag({
                    kind: 'marker',
                    provinceId: selectedProvinceId,
                    marker: 'name',
                  });
                }}
              />
              <circle
                cx={selectedStyle.name.x + 28}
                cy={selectedStyle.name.y}
                r={5}
                fill="#f472b6"
                stroke="#0f172a"
                strokeWidth={1.5}
                style={{ cursor: 'alias' }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  if (selectedStyle.name) {
                    onSetDrag({
                      kind: 'label-angle',
                      provinceId: selectedProvinceId,
                      center: {
                        x: selectedStyle.name.x,
                        y: selectedStyle.name.y,
                      },
                    });
                  }
                }}
              />
            </>
          )}
        </g>
      )}
    </g>
  );
}
