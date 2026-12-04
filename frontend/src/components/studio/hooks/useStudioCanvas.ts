import { useCallback, useEffect, useRef, useState } from 'react';
import type { MapViewBox, Point } from '../../../types/mapPack';
import { clampCamera } from '../../../utils/mapCameraHelpers';
import {
  defaultEdgeModeFor,
  edgeMatchesPair,
  findCrossingsOnNodeMove,
  findEdgeCrossings,
} from '../../../utils/studio/planarGraph';
import { moveSharedPolygonVertex } from '../../../utils/studio/polygonGenerator';
import {
  addProvinceToDraft,
  applyMarkerPositionInDraft,
  nextProvinceCode,
  removeProvinceFromDraft,
} from '../../../utils/studio/studioDraftMutations';
import type {
  StudioDraft,
  StudioStage,
  StudioTool,
} from '../../../utils/studio/studioTypes';

export type DragTarget =
  | { kind: 'pan'; startClientX: number; startClientY: number; startPan: Point }
  | { kind: 'node'; provinceId: string; origin: Point }
  | { kind: 'vertex'; origin: Point; current: Point }
  | {
      kind: 'marker';
      provinceId: string;
      marker: 'unit' | 'star' | 'dislodged' | 'name';
    }
  | { kind: 'coast-marker'; provinceId: string; coast: string }
  | { kind: 'label-angle'; provinceId: string; center: Point };

export interface UseStudioCanvasOptions {
  draft: StudioDraft;
  stage: StudioStage;
  tool: StudioTool;
  vertexEditMode: boolean;
  selectedProvinceId: string | null;
  onSelectProvince: (provinceId: string | null) => void;
  onCommitDraft: (
    updater: (prev: StudioDraft) => StudioDraft,
    options?: { recordUndo?: boolean; syncEdges?: boolean },
  ) => void;
  triggerToast?: (msg: string) => void;
}

const DEFAULT_PAN: Point = { x: 0, y: 0 };

export function useStudioCanvas({
  draft,
  stage,
  tool,
  vertexEditMode,
  selectedProvinceId,
  onSelectProvince,
  onCommitDraft,
  triggerToast,
}: UseStudioCanvasOptions) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<Point>(DEFAULT_PAN);
  const [drag, setDrag] = useState<DragTarget | null>(null);
  const [edgeSourceId, setEdgeSourceId] = useState<string | null>(null);
  const [pointerSvg, setPointerSvg] = useState<Point | null>(null);
  const [crossingFlashIds, setCrossingFlashIds] = useState<string[]>([]);

  useEffect(() => {
    setEdgeSourceId(null);
  }, [tool, stage]);

  const flashCrossings = useCallback(
    (edgeIds: string[], message: string) => {
      setCrossingFlashIds(edgeIds);
      triggerToast?.(message);
      window.setTimeout(() => setCrossingFlashIds([]), 900);
    },
    [triggerToast],
  );

  const clientToSvg = useCallback(
    (clientX: number, clientY: number): Point => {
      const svg = svgRef.current;
      if (!svg) return { x: 0, y: 0 };
      const ctm = svg.getScreenCTM?.();
      if (ctm) {
        const pt = new DOMPoint(clientX, clientY).matrixTransform(
          ctm.inverse(),
        );
        return { x: Math.round(pt.x), y: Math.round(pt.y) };
      }
      const rect = svg.getBoundingClientRect();
      const vb = draft.manifest.viewBox;
      if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
      const scale = Math.min(rect.width / vb.width, rect.height / vb.height);
      const ox = rect.left + (rect.width - vb.width * scale) / 2;
      const oy = rect.top + (rect.height - vb.height * scale) / 2;
      return {
        x: Math.round(vb.x + (clientX - ox) / scale),
        y: Math.round(vb.y + (clientY - oy) / scale),
      };
    },
    [draft.manifest.viewBox],
  );

  const fitView = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const zoomBy = useCallback(
    (delta: number) => {
      const vb: MapViewBox = draft.manifest.viewBox;
      const bounds = {
        viewBoxWidth: vb.width,
        viewBoxHeight: vb.height,
        centerX: vb.x + vb.width / 2,
        centerY: vb.y + vb.height / 2,
        minZoom: 0.4,
        maxZoom: 4,
      };
      setZoom((prev) => {
        const next = Math.max(
          0.4,
          Math.min(4, Number((prev + delta).toFixed(2))),
        );
        setPan((p) => {
          const clamped = clampCamera({ x: p.x, y: p.y, zoom: next }, bounds);
          return { x: clamped.x, y: clamped.y };
        });
        return next;
      });
    },
    [draft.manifest.viewBox],
  );

  const createProvinceAt = useCallback(
    (pt: Point, type: 'LAND' | 'SEA' | 'IMPASSABLE') => {
      const prefix = type === 'SEA' ? 'S' : type === 'IMPASSABLE' ? 'M' : 'L';
      onCommitDraft(
        (prev) => {
          const id = nextProvinceCode(prev.nodes.provinces, prefix);
          onSelectProvince(id);
          return addProvinceToDraft(prev, id, pt, type);
        },
        { syncEdges: true },
      );
    },
    [onCommitDraft, onSelectProvince],
  );

  const removeProvince = useCallback(
    (provinceId: string) => {
      onCommitDraft((prev) => removeProvinceFromDraft(prev, provinceId), {
        syncEdges: true,
      });
      if (selectedProvinceId === provinceId) onSelectProvince(null);
    },
    [onCommitDraft, onSelectProvince, selectedProvinceId],
  );

  const connectEdge = useCallback(
    (fromId: string, toId: string) => {
      if (fromId === toId) return;
      if (draft.edges.some((e) => edgeMatchesPair(e, fromId, toId))) {
        triggerToast?.(`Edge ${fromId} ↔ ${toId} already exists.`);
        return;
      }
      const mode = defaultEdgeModeFor(
        draft.nodes.provinces[fromId],
        draft.nodes.provinces[toId],
      );
      if (!mode) return;
      const crossings = findEdgeCrossings(
        draft.nodePositions,
        draft.edges,
        fromId,
        toId,
      );
      if (crossings.length > 0) {
        flashCrossings(
          crossings,
          `Blocked: edge ${fromId} ↔ ${toId} crosses an existing edge (planar graph required).`,
        );
        return;
      }
      const [a, b] = fromId < toId ? [fromId, toId] : [toId, fromId];
      onCommitDraft(
        (prev) => ({
          ...prev,
          edges: [...prev.edges, { id: `e_${a}_${b}`, from: a, to: b, mode }],
        }),
        { syncEdges: true },
      );
    },
    [
      draft.edges,
      draft.nodePositions,
      draft.nodes.provinces,
      flashCrossings,
      onCommitDraft,
      triggerToast,
    ],
  );

  const handleSvgPointerDown = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      if (e.button === 1 || e.shiftKey) {
        setDrag({
          kind: 'pan',
          startClientX: e.clientX,
          startClientY: e.clientY,
          startPan: pan,
        });
        return;
      }
      if (e.button !== 0) return;
      const pt = clientToSvg(e.clientX, e.clientY);
      if (stage === 'nodes') {
        if (tool === 'add-land') return createProvinceAt(pt, 'LAND');
        if (tool === 'add-sea') return createProvinceAt(pt, 'SEA');
        if (tool === 'add-impassable')
          return createProvinceAt(pt, 'IMPASSABLE');
        if (tool === 'draw-edge' && edgeSourceId) {
          setEdgeSourceId(null);
          return;
        }
      }
      setDrag({
        kind: 'pan',
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPan: pan,
      });
    },
    [clientToSvg, createProvinceAt, edgeSourceId, pan, stage, tool],
  );

  const handleNodePointerDown = useCallback(
    (provinceId: string, e: React.PointerEvent) => {
      e.stopPropagation();
      if (stage === 'nodes' && tool === 'delete') {
        removeProvince(provinceId);
        return;
      }
      if (stage === 'nodes' && tool === 'draw-edge') {
        if (!edgeSourceId) {
          setEdgeSourceId(provinceId);
          onSelectProvince(provinceId);
        } else if (edgeSourceId === provinceId) {
          setEdgeSourceId(null);
        } else {
          connectEdge(edgeSourceId, provinceId);
          setEdgeSourceId(null);
        }
        return;
      }
      onSelectProvince(provinceId);
      if (stage === 'nodes' && tool === 'select') {
        const origin = draft.nodePositions[provinceId] ?? { x: 0, y: 0 };
        setDrag({ kind: 'node', provinceId, origin });
      }
    },
    [
      connectEdge,
      draft.nodePositions,
      edgeSourceId,
      onSelectProvince,
      removeProvince,
      stage,
      tool,
    ],
  );

  const handleSvgPointerMove = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      const pt = clientToSvg(e.clientX, e.clientY);
      setPointerSvg(pt);
      if (!drag) return;

      if (drag.kind === 'pan') {
        const vb = draft.manifest.viewBox;
        const rect = svgRef.current?.getBoundingClientRect();
        const scale =
          rect && rect.width > 0
            ? Math.min(rect.width / vb.width, rect.height / vb.height)
            : 1;
        const dx = (e.clientX - drag.startClientX) / (scale * zoom);
        const dy = (e.clientY - drag.startClientY) / (scale * zoom);
        const clamped = clampCamera(
          { x: drag.startPan.x - dx, y: drag.startPan.y - dy, zoom },
          {
            viewBoxWidth: vb.width,
            viewBoxHeight: vb.height,
            centerX: vb.x + vb.width / 2,
            centerY: vb.y + vb.height / 2,
            minZoom: 0.4,
            maxZoom: 4,
          },
        );
        setPan({ x: clamped.x, y: clamped.y });
        return;
      }

      if (drag.kind === 'node') {
        onCommitDraft(
          (prev) => ({
            ...prev,
            nodePositions: { ...prev.nodePositions, [drag.provinceId]: pt },
          }),
          { recordUndo: false },
        );
        return;
      }

      if (drag.kind === 'vertex' && vertexEditMode) {
        const oldPt = drag.current;
        setDrag({ kind: 'vertex', origin: drag.origin, current: pt });
        onCommitDraft(
          (prev) => ({
            ...prev,
            geometry: moveSharedPolygonVertex(prev.geometry, oldPt, pt, 3),
          }),
          { recordUndo: false },
        );
        return;
      }

      if (drag.kind === 'marker') {
        onCommitDraft(
          (prev) =>
            applyMarkerPositionInDraft(prev, drag.provinceId, drag.marker, pt),
          { recordUndo: false },
        );
        return;
      }

      if (drag.kind === 'coast-marker') {
        onCommitDraft(
          (prev) => {
            const pStyle = prev.style.provinces[drag.provinceId];
            if (!pStyle) return prev;
            return {
              ...prev,
              style: {
                ...prev.style,
                provinces: {
                  ...prev.style.provinces,
                  [drag.provinceId]: {
                    ...pStyle,
                    coasts: {
                      ...(pStyle.coasts ?? {}),
                      [drag.coast]: [pt.x, pt.y],
                    },
                  },
                },
              },
            };
          },
          { recordUndo: false },
        );
        return;
      }

      if (drag.kind === 'label-angle') {
        const angle = Math.round(
          (Math.atan2(pt.y - drag.center.y, pt.x - drag.center.x) * 180) /
            Math.PI,
        );
        onCommitDraft(
          (prev) => {
            const pStyle = prev.style.provinces[drag.provinceId];
            if (!pStyle?.name) return prev;
            return {
              ...prev,
              style: {
                ...prev.style,
                provinces: {
                  ...prev.style.provinces,
                  [drag.provinceId]: {
                    ...pStyle,
                    name: { ...pStyle.name, angle },
                  },
                },
              },
            };
          },
          { recordUndo: false },
        );
      }
    },
    [
      clientToSvg,
      drag,
      draft.manifest.viewBox,
      onCommitDraft,
      vertexEditMode,
      zoom,
    ],
  );

  const handleSvgPointerUp = useCallback(() => {
    if (!drag) return;
    if (drag.kind === 'node') {
      const currentPos = draft.nodePositions[drag.provinceId];
      if (currentPos) {
        const bad = findCrossingsOnNodeMove(
          draft.nodePositions,
          draft.edges,
          drag.provinceId,
          currentPos,
        );
        if (bad.length > 0) {
          onCommitDraft(
            (prev) => ({
              ...prev,
              nodePositions: {
                ...prev.nodePositions,
                [drag.provinceId]: drag.origin,
              },
            }),
            { recordUndo: false },
          );
          flashCrossings(
            bad,
            'Move reverted: moving this node causes edges to cross.',
          );
        }
      }
    }
    setDrag(null);
  }, [drag, draft.edges, draft.nodePositions, flashCrossings, onCommitDraft]);

  return {
    svgRef,
    zoom,
    pan,
    edgeSourceId,
    pointerSvg,
    crossingFlashIds,
    setDrag,
    zoomBy,
    fitView,
    removeProvince,
    connectEdge,
    handleSvgPointerDown,
    handleNodePointerDown,
    handleSvgPointerMove,
    handleSvgPointerUp,
  };
}
