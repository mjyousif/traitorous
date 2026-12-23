import type React from 'react';
import type { Point } from '../../../types/mapPack';
import type {
  SilhouetteEdge,
  SilhouetteNode,
  SilhouetteNodeType,
} from '../../../utils/studio/worldCrop/types';
import type { SilhouetteAuthorTool } from './SilhouetteAuthorCanvas';
import styles from './WorldCropWorkspace.module.css';

export const NODE_COLORS: Record<
  SilhouetteNodeType,
  { fill: string; stroke: string; cellFill: string }
> = {
  land: {
    fill: '#f59e0b',
    stroke: '#2c2010',
    cellFill: 'rgba(245, 158, 11, 0.24)',
  },
  sea: {
    fill: '#38bdf8',
    stroke: '#0c2b40',
    cellFill: 'rgba(56, 189, 248, 0.22)',
  },
  impassable: {
    fill: '#ef4444',
    stroke: '#3b0d0d',
    cellFill: 'rgba(239, 68, 68, 0.24)',
  },
};

export function edgePairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export interface SilhouetteGraphLayerProps {
  nodes: SilhouetteNode[];
  nodeMap: Map<string, SilhouetteNode>;
  edges: SilhouetteEdge[];
  tool: SilhouetteAuthorTool;
  selectedNodeId: string | null;
  edgeSourceId: string | null;
  pointerSvg: Point | null;
  crossingSet: Set<string>;
  strokeUnit: number;
  onNodePointerDown: (node: SilhouetteNode, e: React.PointerEvent) => void;
  onDeleteEdge: (index: number) => void;
}

/** Renders adjacency edges (with crossing-flash state) and interactive nodes on the silhouette canvas. */
export function SilhouetteGraphLayer({
  nodes,
  nodeMap,
  edges,
  tool,
  selectedNodeId,
  edgeSourceId,
  pointerSvg,
  crossingSet,
  strokeUnit,
  onNodePointerDown,
  onDeleteEdge,
}: SilhouetteGraphLayerProps) {
  const edgeSourceNode = edgeSourceId ? nodeMap.get(edgeSourceId) : null;

  return (
    <>
      <g data-testid="silhouette-edges-layer">
        {edges.map(([fromId, toId], idx) => {
          const a = nodeMap.get(fromId);
          const b = nodeMap.get(toId);
          if (!a || !b) return null;
          const key = edgePairKey(fromId, toId);
          const flashing = crossingSet.has(key);
          return (
            <line
              key={key}
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke={flashing ? '#ef4444' : '#f8fafc'}
              strokeOpacity={flashing ? 1 : 0.82}
              strokeWidth={(flashing ? 4 : 2.2) * strokeUnit}
              strokeLinecap="round"
              className={flashing ? styles.crossingFlash : undefined}
              style={{ cursor: tool === 'delete' ? 'pointer' : 'default' }}
              data-edge-pair={key}
              onPointerDown={(e) => {
                if (tool === 'delete') {
                  e.stopPropagation();
                  onDeleteEdge(idx);
                }
              }}
            />
          );
        })}
        {tool === 'draw-edge' && edgeSourceNode && pointerSvg && (
          <line
            x1={edgeSourceNode.x}
            y1={edgeSourceNode.y}
            x2={pointerSvg.x}
            y2={pointerSvg.y}
            stroke="#fcd34d"
            strokeWidth={2 * strokeUnit}
            strokeDasharray={`${6 * strokeUnit} ${4 * strokeUnit}`}
            pointerEvents="none"
          />
        )}
      </g>

      <g data-testid="silhouette-nodes-layer">
        {nodes.map((node) => {
          const colors = NODE_COLORS[node.type];
          const isSelected = node.id === selectedNodeId;
          const isEdgeSource = node.id === edgeSourceId;
          const r = (isSelected || isEdgeSource ? 12 : 9.5) * strokeUnit;
          return (
            <g
              key={node.id}
              transform={`translate(${node.x}, ${node.y})`}
              data-testid={`silhouette-node-${node.id}`}
              data-node-type={node.type}
              data-supply-center={String(node.is_supply_center)}
              style={{ cursor: tool === 'draw-edge' ? 'cell' : 'pointer' }}
              onPointerDown={(e) => onNodePointerDown(node, e)}
            >
              {(isSelected || isEdgeSource) && (
                <circle
                  r={r + 5 * strokeUnit}
                  fill="none"
                  stroke={isEdgeSource ? '#fcd34d' : '#f8fafc'}
                  strokeWidth={2 * strokeUnit}
                />
              )}
              <circle
                r={r}
                fill={colors.fill}
                stroke={colors.stroke}
                strokeWidth={2 * strokeUnit}
              />
              {node.type === 'land' && node.is_supply_center && (
                <circle
                  r={3.5 * strokeUnit}
                  fill="#111827"
                  stroke="#fef3c7"
                  strokeWidth={1.1 * strokeUnit}
                />
              )}
              <text
                y={-(r + 5 * strokeUnit)}
                textAnchor="middle"
                fill="#f8fafc"
                stroke="#0f172a"
                strokeWidth={3 * strokeUnit}
                paintOrder="stroke"
                fontSize={11 * strokeUnit}
                fontWeight={700}
                fontFamily="var(--font-mono)"
                pointerEvents="none"
              >
                {node.id}
              </text>
            </g>
          );
        })}
      </g>
    </>
  );
}
