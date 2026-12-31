import type React from 'react';
import type { Point } from '../../types/mapPack';
import type {
  StudioDraft,
  StudioLayerVisibility,
  StudioStage,
  StudioTool,
} from '../../utils/studio/studioTypes';
import type { DragTarget } from './hooks/useStudioCanvas';

export interface StudioCanvasOverlaysProps {
  draft: StudioDraft;
  stage: StudioStage;
  tool: StudioTool;
  zoom?: number;
  disableNodeHit?: boolean;
  selectedProvinceId: string | null;
  highlightedProvinceIds?: string[];
  layers: StudioLayerVisibility;
  edgeSourceId: string | null;
  pointerSvg: Point | null;
  onSetDrag: (drag: DragTarget | null) => void;
  onNodePointerDown: (provinceId: string, e: React.PointerEvent) => void;
}

export function StudioCanvasOverlays({
  draft,
  stage,
  tool,
  zoom = 1,
  disableNodeHit = false,
  selectedProvinceId,
  highlightedProvinceIds = [],
  layers,
  edgeSourceId,
  pointerSvg,
  onSetDrag,
  onNodePointerDown,
}: StudioCanvasOverlaysProps) {
  const selectedStyle = selectedProvinceId
    ? draft.style.provinces[selectedProvinceId]
    : undefined;
  const inv = 1 / Math.max(1, zoom);

  return (
    <g>
      {layers.graph &&
        draft.edges.map((edge) => {
          const a = draft.nodePositions[edge.from];
          const b = draft.nodePositions[edge.to];
          if (!a || !b) return null;
          const stroke =
            edge.mode === 'border'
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
              strokeWidth={(edge.mode === 'border' ? 1.6 : 2.2) * inv}
              strokeDasharray={
                edge.mode === 'border'
                  ? `${3 * inv} ${4 * inv}`
                  : edge.mode === 'fleet'
                    ? `${5 * inv} ${4 * inv}`
                    : undefined
              }
              opacity={edge.mode === 'border' ? 0.85 : 1}
              pointerEvents="none"
            />
          );
        })}

      {stage === 'provinces' &&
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
            strokeWidth={2.5 * inv}
            strokeDasharray={`${4 * inv} ${4 * inv}`}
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
              transform={`translate(${pt.x}, ${pt.y}) scale(${inv})`}
              data-testid={`studio-node-${pid}`}
              pointerEvents={disableNodeHit ? 'none' : undefined}
              style={{
                cursor: stage === 'provinces' ? 'pointer' : 'default',
              }}
              onPointerDown={
                disableNodeHit ? undefined : (e) => onNodePointerDown(pid, e)
              }
            >
              <circle r={16} fill="transparent" />
              <circle
                r={isHighlighted ? 12 : 9}
                fill={nodeFill}
                stroke={isHighlighted ? '#facc15' : '#ffffff'}
                strokeWidth={isHighlighted ? 2.8 : 1.5}
              />
              {stage === 'provinces' && (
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

      {stage === 'cartography' && selectedProvinceId && selectedStyle && (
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
