import { Maximize2, Minus, Plus } from 'lucide-react';
import type React from 'react';
import { useId, useMemo, useRef, useState } from 'react';
import type { Point } from '../../../types/mapPack';
import { buildVoronoiCells } from '../../../utils/studio/worldCrop/silhouetteGeometry';
import type {
  CroppedSilhouette,
  SilhouetteEdge,
  SilhouetteNode,
} from '../../../utils/studio/worldCrop/types';
import { IconButton } from '../../ui/IconButton';
import {
  edgePairKey,
  NODE_COLORS,
  SilhouetteGraphLayer,
} from './SilhouetteGraphLayer';
import styles from './WorldCropWorkspace.module.css';

export { edgePairKey };

export type SilhouetteAuthorTool =
  'select' | 'place-node' | 'draw-edge' | 'delete';

export interface ReferenceUnderlays {
  rivers: boolean;
  borders: boolean;
  glaciated: boolean;
  voronoi: boolean;
}

export interface SilhouetteAuthorCanvasProps {
  silhouette: CroppedSilhouette;
  nodes: SilhouetteNode[];
  edges: SilhouetteEdge[];
  tool: SilhouetteAuthorTool;
  selectedNodeId: string | null;
  edgeSourceId: string | null;
  crossingFlashEdgeKeys: string[];
  underlays: ReferenceUnderlays;
  onSelectNode: (id: string | null) => void;
  onPlaceNode: (pt: Point) => void;
  onMoveNode: (id: string, pt: Point, finalize: boolean) => void;
  onEdgeNodeClick: (id: string) => void;
  onDeleteNode: (id: string) => void;
  onDeleteEdge: (index: number) => void;
}

export function SilhouetteAuthorCanvas({
  silhouette,
  nodes,
  edges,
  tool,
  selectedNodeId,
  edgeSourceId,
  crossingFlashEdgeKeys,
  underlays,
  onSelectNode,
  onPlaceNode,
  onMoveNode,
  onEdgeNodeClick,
  onDeleteNode,
  onDeleteEdge,
}: SilhouetteAuthorCanvasProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const landClipId = useId();
  const seaMaskId = useId();
  const hatchId = useId();

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<Point>({ x: 0, y: 0 });
  const [pointerSvg, setPointerSvg] = useState<Point | null>(null);
  const [dragPan, setDragPan] = useState<{
    startClientX: number;
    startClientY: number;
    startPan: Point;
  } | null>(null);
  const [dragNodeId, setDragNodeId] = useState<string | null>(null);

  const vb = silhouette.viewBox;
  const viewW = vb.width / zoom;
  const viewH = vb.height / zoom;
  const viewX = vb.x + (vb.width - viewW) * 0.5 + pan.x;
  const viewY = vb.y + (vb.height - viewH) * 0.5 + pan.y;

  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const crossingSet = useMemo(
    () => new Set(crossingFlashEdgeKeys),
    [crossingFlashEdgeKeys],
  );
  const voronoiCells = useMemo(
    () => (underlays.voronoi ? buildVoronoiCells(nodes, vb) : []),
    [underlays.voronoi, nodes, vb],
  );

  const clientToSvg = (clientX: number, clientY: number): Point => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const ctm = svg.getScreenCTM?.();
    if (ctm) {
      const pt = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
      return {
        x: Math.round(Math.max(vb.x, Math.min(vb.x + vb.width, pt.x))),
        y: Math.round(Math.max(vb.y, Math.min(vb.y + vb.height, pt.y))),
      };
    }
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
    const scale = Math.min(rect.width / viewW, rect.height / viewH);
    const ox = rect.left + (rect.width - viewW * scale) * 0.5;
    const oy = rect.top + (rect.height - viewH * scale) * 0.5;
    return {
      x: Math.round(
        Math.max(
          vb.x,
          Math.min(vb.x + vb.width, viewX + (clientX - ox) / scale),
        ),
      ),
      y: Math.round(
        Math.max(
          vb.y,
          Math.min(vb.y + vb.height, viewY + (clientY - oy) / scale),
        ),
      ),
    };
  };

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    if (tool === 'place-node') {
      const pt = clientToSvg(e.clientX, e.clientY);
      onPlaceNode(pt);
      return;
    }
    if (tool === 'select') {
      onSelectNode(null);
    }
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setDragPan({
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPan: pan,
    });
  };

  const handleNodePointerDown = (
    node: SilhouetteNode,
    e: React.PointerEvent,
  ) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    if (tool === 'delete') {
      onDeleteNode(node.id);
      return;
    }
    if (tool === 'draw-edge') {
      onEdgeNodeClick(node.id);
      return;
    }
    if (tool === 'select') {
      onSelectNode(node.id);
      setDragNodeId(node.id);
      svgRef.current?.setPointerCapture?.(e.pointerId);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const pt = clientToSvg(e.clientX, e.clientY);
    setPointerSvg(pt);
    if (dragNodeId) {
      onMoveNode(dragNodeId, pt, false);
      return;
    }
    if (dragPan && svgRef.current) {
      const rect = svgRef.current.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const scale = Math.min(rect.width / viewW, rect.height / viewH);
      const dx = (e.clientX - dragPan.startClientX) / scale;
      const dy = (e.clientY - dragPan.startClientY) / scale;
      setPan({ x: dragPan.startPan.x - dx, y: dragPan.startPan.y - dy });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragNodeId) {
      onMoveNode(dragNodeId, clientToSvg(e.clientX, e.clientY), true);
      setDragNodeId(null);
    }
    setDragPan(null);
  };

  const strokeUnit = 1 / zoom;

  return (
    <div className={styles.canvasStage} data-testid="silhouette-author-stage">
      <div className={styles.hudTopLeft}>
        <span className={styles.hudBadge}>
          viewBox {vb.width}×{vb.height}
        </span>
        <span className={styles.hudBadge}>
          {silhouette.vertexCount} coast vertices
        </span>
        <span className={styles.hudBadge}>
          {silhouette.projection === 'albers'
            ? 'Albers Equal Area'
            : 'Equirectangular'}
        </span>
      </div>

      <svg
        ref={svgRef}
        className={styles.svgCanvas}
        data-testid="silhouette-author-svg"
        data-tool={tool}
        data-dragging={dragPan ? 'true' : 'false'}
        viewBox={`${viewX} ${viewY} ${viewW} ${viewH}`}
        preserveAspectRatio="xMidYMid meet"
        onPointerDown={handleSvgPointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onWheel={(e) => {
          e.preventDefault();
          setZoom((prev) =>
            Math.max(0.5, Math.min(8, prev * (e.deltaY < 0 ? 1.2 : 0.84))),
          );
        }}
      >
        <defs>
          <clipPath id={landClipId}>
            <path d={silhouette.landPathD} clipRule="evenodd" />
          </clipPath>
          <mask id={seaMaskId}>
            <rect
              x={vb.x}
              y={vb.y}
              width={vb.width}
              height={vb.height}
              fill="#ffffff"
            />
            <path d={silhouette.landPathD} fill="#000000" fillRule="evenodd" />
          </mask>
          <pattern
            id={hatchId}
            width={10}
            height={10}
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width={4} height={10} fill="#ef4444" fillOpacity={0.35} />
          </pattern>
        </defs>

        {/* Water base */}
        <rect
          x={vb.x}
          y={vb.y}
          width={vb.width}
          height={vb.height}
          fill="#1f4156"
        />

        {/* Land silhouette base */}
        {silhouette.landPathD && (
          <path
            d={silhouette.landPathD}
            fill="#d9c6a3"
            fillRule="evenodd"
            stroke="#2c241b"
            strokeWidth={1.2 * strokeUnit}
            strokeLinejoin="round"
            pointerEvents="none"
          />
        )}

        {/* Voronoi province overlay clipped cleanly to land vs sea masks */}
        {underlays.voronoi && voronoiCells.length > 0 && (
          <g pointerEvents="none" data-testid="silhouette-voronoi-layer">
            <g clipPath={`url(#${landClipId})`}>
              {voronoiCells
                .filter((c) => c.type !== 'sea')
                .map((cell) => (
                  <path
                    key={cell.nodeId}
                    d={cell.pathD}
                    fill={NODE_COLORS[cell.type].cellFill}
                    stroke="#2c241b"
                    strokeWidth={1.2 * strokeUnit}
                    strokeOpacity={0.7}
                  />
                ))}
            </g>
            <g mask={`url(#${seaMaskId})`}>
              {voronoiCells
                .filter((c) => c.type === 'sea')
                .map((cell) => (
                  <path
                    key={cell.nodeId}
                    d={cell.pathD}
                    fill={NODE_COLORS.sea.cellFill}
                    stroke="#0c4a6e"
                    strokeWidth={1 * strokeUnit}
                    strokeDasharray={`${5 * strokeUnit} ${4 * strokeUnit}`}
                    strokeOpacity={0.85}
                  />
                ))}
            </g>
          </g>
        )}

        {/* Optional non-interactive terrain & border reference underlays */}
        {underlays.glaciated && silhouette.impassablePathD && (
          <path
            d={silhouette.impassablePathD}
            fill={`url(#${hatchId})`}
            fillRule="evenodd"
            stroke="#dc2626"
            strokeWidth={1 * strokeUnit}
            strokeDasharray={`${4 * strokeUnit} ${3 * strokeUnit}`}
            pointerEvents="none"
            data-testid="silhouette-glaciated-layer"
          />
        )}

        {underlays.rivers && silhouette.riverPathD && (
          <path
            d={silhouette.riverPathD}
            fill="none"
            stroke="#2563eb"
            strokeOpacity={0.5}
            strokeWidth={1.4 * strokeUnit}
            strokeLinecap="round"
            pointerEvents="none"
            data-testid="silhouette-rivers-layer"
          />
        )}

        {underlays.borders && silhouette.borderPathD && (
          <path
            d={silhouette.borderPathD}
            fill="none"
            stroke="#475569"
            strokeOpacity={0.55}
            strokeWidth={1.1 * strokeUnit}
            strokeDasharray={`${5 * strokeUnit} ${4 * strokeUnit}`}
            pointerEvents="none"
            data-testid="silhouette-borders-layer"
          />
        )}

        <SilhouetteGraphLayer
          nodes={nodes}
          nodeMap={nodeMap}
          edges={edges}
          tool={tool}
          selectedNodeId={selectedNodeId}
          edgeSourceId={edgeSourceId}
          pointerSvg={pointerSvg}
          crossingSet={crossingSet}
          strokeUnit={strokeUnit}
          onNodePointerDown={handleNodePointerDown}
          onDeleteEdge={onDeleteEdge}
        />
      </svg>

      <div className={styles.zoomControls}>
        <IconButton
          size="md"
          emphasis="ghost"
          aria-label="Zoom out"
          onClick={() => setZoom((z) => Math.max(0.5, z * 0.8))}
        >
          <Minus size={14} />
        </IconButton>
        <span className={styles.zoomReadout}>{Math.round(zoom * 100)}%</span>
        <IconButton
          size="md"
          emphasis="ghost"
          aria-label="Zoom in"
          onClick={() => setZoom((z) => Math.min(8, z * 1.25))}
        >
          <Plus size={14} />
        </IconButton>
        <IconButton
          size="md"
          emphasis="ghost"
          aria-label="Reset view"
          onClick={() => {
            setZoom(1);
            setPan({ x: 0, y: 0 });
          }}
        >
          <Maximize2 size={13} />
        </IconButton>
      </div>
    </div>
  );
}
