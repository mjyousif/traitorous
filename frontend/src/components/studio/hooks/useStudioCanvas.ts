import { useCallback, useEffect, useRef, useState } from 'react';
import type { MapViewBox, Point } from '../../../types/mapPack';
import { clampCamera } from '../../../utils/mapCameraHelpers';
import {
  defaultEdgeModeFor,
  edgeMatchesPair,
  findNextUnusedCoastPair,
} from '../../../utils/studio/planarGraph';
import {
  buildClippedCoastPaths,
  syncAutoCoastTags,
} from '../../../utils/studio/splitCoasts';
import {
  clientToSvgPoint,
  isEditableTarget,
  type StudioCamera,
  zoomCameraTowardPoint,
} from '../../../utils/studio/studioCamera';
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
  selectedProvinceId,
  onSelectProvince,
  onCommitDraft,
  triggerToast,
}: UseStudioCanvasOptions) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [camera, setCamera] = useState<StudioCamera>({
    zoom: 1,
    pan: DEFAULT_PAN,
  });
  const [spaceHeld, setSpaceHeld] = useState(false);
  const { zoom, pan } = camera;
  const [drag, setDrag] = useState<DragTarget | null>(null);
  const [edgeSourceId, setEdgeSourceId] = useState<string | null>(null);
  const [pointerSvg, setPointerSvg] = useState<Point | null>(null);
  // Whether the drag in progress has recorded its one undo step.
  const dragRecordedRef = useRef(false);

  const startDrag = useCallback((next: DragTarget | null) => {
    dragRecordedRef.current = false;
    setDrag(next);
  }, []);

  // The first move that changes the draft records the state before the drag.
  const commitDrag = useCallback(
    (updater: (prev: StudioDraft) => StudioDraft) => {
      if (dragRecordedRef.current) {
        onCommitDraft(updater, { recordUndo: false });
        return;
      }
      if (JSON.stringify(updater(draft)) === JSON.stringify(draft)) return;
      dragRecordedRef.current = true;
      onCommitDraft(updater);
    },
    [draft, onCommitDraft],
  );

  useEffect(() => {
    setEdgeSourceId(null);
  }, [tool, stage]);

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
    setCamera({ zoom: 1, pan: DEFAULT_PAN });
  }, []);

  const zoomBy = useCallback(
    (delta: number, focalClient?: Point) => {
      const vb: MapViewBox = draft.manifest.viewBox;
      const bounds = {
        viewBoxWidth: vb.width,
        viewBoxHeight: vb.height,
        centerX: vb.x + vb.width / 2,
        centerY: vb.y + vb.height / 2,
        minZoom: 0.4,
        maxZoom: 4,
      };
      setCamera((prev) => {
        const nextZoom = Math.max(
          0.4,
          Math.min(4, Number((prev.zoom + delta).toFixed(4))),
        );
        const focalSvg = focalClient
          ? clientToSvgPoint(
              svgRef.current,
              vb,
              prev,
              focalClient.x,
              focalClient.y,
            )
          : null;
        const anchored = zoomCameraTowardPoint(vb, prev, nextZoom, focalSvg);
        const clamped = clampCamera(
          { x: anchored.pan.x, y: anchored.pan.y, zoom: anchored.zoom },
          bounds,
        );
        return { zoom: anchored.zoom, pan: { x: clamped.x, y: clamped.y } };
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
      const [a, b] = fromId < toId ? [fromId, toId] : [toId, fromId];
      if (draft.edges.some((e) => edgeMatchesPair(e, fromId, toId))) {
        const nextCoast = findNextUnusedCoastPair(
          draft.nodes.provinces[a],
          draft.nodes.provinces[b],
          draft.edges,
        );
        if (!nextCoast) {
          triggerToast?.(`Edge ${fromId} ↔ ${toId} already exists.`);
          return;
        }
        const suffix = [nextCoast.fromCoast, nextCoast.toCoast]
          .filter(Boolean)
          .join('_');
        const baseId = suffix ? `e_${a}_${b}_${suffix}` : `e_${a}_${b}_fleet`;
        const existingIds = new Set(draft.edges.map((e) => e.id));
        let edgeId = baseId;
        let n = 2;
        while (existingIds.has(edgeId)) edgeId = `${baseId}_${n++}`;
        onCommitDraft(
          (prev) => ({
            ...prev,
            edges: [
              ...prev.edges,
              {
                id: edgeId,
                from: a,
                to: b,
                mode: 'fleet',
                ...nextCoast,
              },
            ],
          }),
          { syncEdges: true },
        );
        return;
      }
      const mode = defaultEdgeModeFor(
        draft.nodes.provinces[fromId],
        draft.nodes.provinces[toId],
      );
      if (!mode) return;
      onCommitDraft(
        (prev) => ({
          ...prev,
          edges: [...prev.edges, { id: `e_${a}_${b}`, from: a, to: b, mode }],
        }),
        { syncEdges: true },
      );
    },
    [draft.edges, draft.nodes.provinces, onCommitDraft, triggerToast],
  );

  const handleSvgPointerDown = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      if (e.button === 1 || e.shiftKey || spaceHeld) {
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
    [clientToSvg, createProvinceAt, edgeSourceId, pan, spaceHeld, stage, tool],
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
        startDrag({ kind: 'node', provinceId, origin });
      }
    },
    [
      connectEdge,
      draft.nodePositions,
      edgeSourceId,
      onSelectProvince,
      removeProvince,
      stage,
      startDrag,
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
        setCamera((prev) => {
          const clamped = clampCamera(
            {
              x: drag.startPan.x - dx,
              y: drag.startPan.y - dy,
              zoom: prev.zoom,
            },
            {
              viewBoxWidth: vb.width,
              viewBoxHeight: vb.height,
              centerX: vb.x + vb.width / 2,
              centerY: vb.y + vb.height / 2,
              minZoom: 0.4,
              maxZoom: 4,
            },
          );
          return { zoom: prev.zoom, pan: { x: clamped.x, y: clamped.y } };
        });
        return;
      }

      if (drag.kind === 'node') {
        commitDrag((prev) => ({
          ...prev,
          nodePositions: { ...prev.nodePositions, [drag.provinceId]: pt },
        }));
        return;
      }

      if (drag.kind === 'marker') {
        commitDrag((prev) =>
          applyMarkerPositionInDraft(prev, drag.provinceId, drag.marker, pt),
        );
        return;
      }

      if (drag.kind === 'coast-marker') {
        commitDrag((prev) => {
          const pStyle = prev.style.provinces[drag.provinceId];
          const prov = prev.nodes.provinces[drag.provinceId];
          if (!pStyle) return prev;
          const nextCoasts = {
            ...(pStyle.coasts ?? {}),
            [drag.coast]: [pt.x, pt.y] as [number, number],
          };
          const nextProvStyles = {
            ...prev.style.provinces,
            [drag.provinceId]: {
              ...pStyle,
              coasts: nextCoasts,
            },
          };
          const geom = prev.geometry.provinces[drag.provinceId];
          const nextCoastPaths =
            geom?.path && prov && prov.coasts.length > 0
              ? buildClippedCoastPaths(geom.path, prov.coasts, nextCoasts)
              : undefined;
          return {
            ...prev,
            geometry:
              geom && nextCoastPaths
                ? {
                    ...prev.geometry,
                    provinces: {
                      ...prev.geometry.provinces,
                      [drag.provinceId]: {
                        ...geom,
                        coastPaths: nextCoastPaths,
                      },
                    },
                  }
                : prev.geometry,
            style: {
              ...prev.style,
              provinces: nextProvStyles,
              coastTags: syncAutoCoastTags(
                prev.style.coastTags,
                prev.nodes.provinces,
                nextProvStyles,
              ),
            },
          };
        });
        return;
      }

      if (drag.kind === 'label-angle') {
        const angle = Math.round(
          (Math.atan2(pt.y - drag.center.y, pt.x - drag.center.x) * 180) /
            Math.PI,
        );
        commitDrag((prev) => {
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
        });
      }
    },
    [clientToSvg, drag, draft.manifest.viewBox, commitDrag, zoom],
  );

  const handleSvgPointerUp = useCallback(() => setDrag(null), []);

  return {
    svgRef,
    clientToSvg,
    zoom,
    pan,
    edgeSourceId,
    pointerSvg,
    setDrag: startDrag,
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
