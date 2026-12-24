import type React from 'react';
import type {
  SilhouetteNode,
  SilhouetteNodeType,
} from '../../../utils/studio/worldCrop/types';
import type { SilhouetteAuthorTool } from './SilhouetteAuthorCanvas';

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

export interface SilhouetteGraphLayerProps {
  nodes: SilhouetteNode[];
  tool: SilhouetteAuthorTool;
  selectedNodeId: string | null;
  strokeUnit: number;
  onNodePointerDown: (node: SilhouetteNode, e: React.PointerEvent) => void;
}

/** Renders interactive nodes on the World Crop silhouette canvas. */
export function SilhouetteGraphLayer({
  nodes,
  tool,
  selectedNodeId,
  strokeUnit,
  onNodePointerDown,
}: SilhouetteGraphLayerProps) {
  return (
    <g data-testid="silhouette-nodes-layer">
      {nodes.map((node) => {
        const colors = NODE_COLORS[node.type];
        const isSelected = node.id === selectedNodeId;
        const r = (isSelected ? 12 : 9.5) * strokeUnit;
        return (
          <g
            key={node.id}
            transform={`translate(${node.x}, ${node.y})`}
            data-testid={`silhouette-node-${node.id}`}
            data-node-type={node.type}
            data-supply-center={String(node.is_supply_center)}
            style={{ cursor: tool === 'delete' ? 'pointer' : 'grab' }}
            onPointerDown={(e) => onNodePointerDown(node, e)}
          >
            <circle r={16 * strokeUnit} fill="transparent" />
            {isSelected && (
              <circle
                r={r + 5 * strokeUnit}
                fill="none"
                stroke="#f8fafc"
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
  );
}
