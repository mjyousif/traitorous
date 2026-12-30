import type React from 'react';
import { MAP_NAME_FONT } from '../../data/mapTextMetrics';
import type { NameTypography } from '../../types/mapLook';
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
  coastTypography?: NameTypography;
  stage: StudioStage;
  tool: StudioTool;
  selectedProvinceId: string | null;
  highlightedProvinceIds?: string[];
  layers: StudioLayerVisibility;
  edgeSourceId: string | null;
  pointerSvg: Point | null;
  onSetDrag: (drag: DragTarget | null) => void;
  onNodePointerDown: (provinceId: string, e: React.PointerEvent) => void;
}

function endpointFor(
  draft: StudioDraft,
  pid: string,
  coast?: string,
): Point | undefined {
  if (coast) {
    const anchor = draft.style.provinces[pid]?.coasts?.[coast];
    if (anchor) return { x: anchor[0], y: anchor[1] };
  }
  return draft.nodePositions[pid];
}

export function StudioCanvasOverlays({
  draft,
  coastTypography,
  stage,
  tool,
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

  return (
    <g>
      {layers.graph &&
        draft.edges.map((edge) => {
          const a = endpointFor(draft, edge.from, edge.fromCoast);
          const b = endpointFor(draft, edge.to, edge.toCoast);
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
              strokeWidth={edge.mode === 'border' ? 1.6 : 2.2}
              strokeDasharray={
                edge.mode === 'border'
                  ? '3 4'
                  : edge.mode === 'fleet'
                    ? '5 4'
                    : undefined
              }
              opacity={edge.mode === 'border' ? 0.85 : 1}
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

      {layers.graph &&
        Object.entries(draft.nodes.provinces).map(([pid, prov]) => {
          if (prov.coasts.length === 0) return null;
          const coasts = draft.style.provinces[pid]?.coasts;
          if (!coasts) return null;
          return prov.coasts.map((coast) => {
            const pos = coasts[coast];
            if (!pos) return null;
            return (
              <circle
                key={`coast_dot_${pid}_${coast}`}
                cx={pos[0]}
                cy={pos[1]}
                r={4}
                fill="#14b8a6"
                stroke="#ffffff"
                strokeWidth={1.2}
                pointerEvents="none"
              />
            );
          });
        })}

      {layers.labels &&
        Object.entries(draft.nodes.provinces).map(([pid, prov]) => {
          if (prov.coasts.length === 0) return null;
          const coasts = draft.style.provinces[pid]?.coasts;
          if (!coasts) return null;
          return prov.coasts.map((coast) => {
            const pos = coasts[coast];
            if (!pos) return null;
            return (
              <text
                key={`coast_lbl_${pid}_${coast}`}
                x={pos[0]}
                y={pos[1]}
                textAnchor="middle"
                dominantBaseline="central"
                fontFamily={coastTypography?.fontFamily ?? MAP_NAME_FONT}
                fontSize={9}
                fontWeight={coastTypography?.fontWeight ?? 700}
                fill={coastTypography?.color ?? '#1e293b'}
                stroke={
                  coastTypography?.halo
                    ? (coastTypography.haloColor ?? '#fef3c7')
                    : 'none'
                }
                strokeWidth={
                  coastTypography?.halo ? (coastTypography.haloWidth ?? 2.2) : 0
                }
                paintOrder="stroke"
                pointerEvents="none"
              >
                {coast}
              </text>
            );
          });
        })}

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
              <g key={`coast_h_${coast}`}>
                <circle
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
                <text
                  x={pos[0]}
                  y={pos[1] - 10}
                  textAnchor="middle"
                  fontSize={8}
                  fontWeight={700}
                  fill="#ecfdf5"
                  stroke="#0f172a"
                  strokeWidth={2}
                  paintOrder="stroke"
                  pointerEvents="none"
                >
                  {coast}
                </text>
              </g>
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
