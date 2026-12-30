import type React from 'react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { Point } from '../../../types/mapPack';
import {
  clientToSvgPoint,
  computeViewBox,
  isEditableTarget,
  type StudioCamera,
  zoomCameraTowardPoint,
} from '../../../utils/studio/studioCamera';
import { buildVoronoiCells } from '../../../utils/studio/worldCrop/silhouetteGeometry';
import type {
  CroppedSilhouette,
  SilhouetteNode,
} from '../../../utils/studio/worldCrop/types';
import { MapCameraControls } from '../../map/hud/MapCameraControls';
import { useStudioWheel } from '../hooks/useStudioWheel';
import { NODE_COLORS, SilhouetteGraphLayer } from './SilhouetteGraphLayer';
import styles from './WorldCropWorkspace.module.css';

export type SilhouetteAuthorTool = 'select' | 'place-node' | 'delete';

export interface ReferenceUnderlays {
  rivers: boolean;
  borders: boolean;
  admin1: boolean;
  glaciated: boolean;
  voronoi: boolean;
}

export interface SilhouetteAuthorCanvasProps {
  silhouette: CroppedSilhouette;
  nodes: SilhouetteNode[];
  tool: SilhouetteAuthorTool;
  isCompact?: boolean;
  selectedNodeId: string | null;
  underlays: ReferenceUnderlays;
  onSelectNode: (id: string | null) => void;
  onPlaceNode: (pt: Point) => void;
  onMoveNode: (
    id: string,
    pt: Point,
    finalize: boolean,
    origin?: Point,
  ) => void;
  onDeleteNode: (id: string) => void;
}

export function SilhouetteAuthorCanvas({
  silhouette,
  nodes,
  tool,
  isCompact = false,
  selectedNodeId,
  underlays,
  onSelectNode,
  onPlaceNode,
  onMoveNode,
  onDeleteNode,
}: SilhouetteAuthorCanvasProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragOriginRef = useRef<Point | null>(null);
  const landClipId = useId();
  const seaMaskId = useId();
  const hatchId = useId();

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
  const [dragNodeId, setDragNodeId] = useState<string | null>(null);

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

  const vb = silhouette.viewBox;

  useStudioWheel(svgRef, (delta, focalClient) =>
    setCamera((prev) => {
      const nextZoom = Math.max(0.5, Math.min(8, prev.zoom * (1 + delta)));
      const focalSvg = focalClient
        ? clientToSvgPoint(
            svgRef.current,
            vb,
            prev,
            focalClient.x,
            focalClient.y,
          )
        : null;
      return zoomCameraTowardPoint(vb, prev, nextZoom, focalSvg);
    }),
  );

  const {
    x: viewX,
    y: viewY,
    width: viewW,
    height: viewH,
  } = computeViewBox(vb, camera);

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
    if (e.button === 1 || (e.button === 0 && spaceHeld)) {
      e.currentTarget.setPointerCapture?.(e.pointerId);
      setDragPan({
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPan: pan,
      });
      return;
    }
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
    if (tool === 'select') {
      onSelectNode(node.id);
      dragOriginRef.current = { x: node.x, y: node.y };
      setDragNodeId(node.id);
      svgRef.current?.setPointerCapture?.(e.pointerId);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const pt = clientToSvg(e.clientX, e.clientY);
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
      setCamera((prev) => ({
        zoom: prev.zoom,
        pan: { x: dragPan.startPan.x - dx, y: dragPan.startPan.y - dy },
      }));
    }
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragNodeId) {
      onMoveNode(
        dragNodeId,
        clientToSvg(e.clientX, e.clientY),
        true,
        dragOriginRef.current ?? undefined,
      );
      dragOriginRef.current = null;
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
        <span className={styles.hudBadge}>Equirectangular</span>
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
        onPointerCancel={handlePointerUp}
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

        {underlays.admin1 && silhouette.admin1PathD && (
          <path
            d={silhouette.admin1PathD}
            fill="none"
            stroke="#78716c"
            strokeOpacity={0.4}
            strokeWidth={0.85 * strokeUnit}
            strokeDasharray={`${2.5 * strokeUnit} ${3.5 * strokeUnit}`}
            pointerEvents="none"
            data-testid="silhouette-admin1-layer"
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
          tool={tool}
          selectedNodeId={selectedNodeId}
          strokeUnit={strokeUnit}
          onNodePointerDown={handleNodePointerDown}
        />
      </svg>

      <MapCameraControls
        compact={isCompact}
        cameraPosition="bottom-left"
        showOptions={false}
        zoomLimit={zoom <= 0.5 ? 'min' : zoom >= 8 ? 'max' : null}
        onZoomIn={() =>
          setCamera((prev) => ({
            zoom: Math.min(8, prev.zoom * 1.25),
            pan: prev.pan,
          }))
        }
        onZoomOut={() =>
          setCamera((prev) => ({
            zoom: Math.max(0.5, prev.zoom * 0.8),
            pan: prev.pan,
          }))
        }
        onResetCamera={() => setCamera({ zoom: 1, pan: { x: 0, y: 0 } })}
      />
    </div>
  );
}
