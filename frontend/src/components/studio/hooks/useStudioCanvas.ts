import { useCallback, useEffect, useRef, useState } from 'react';
import type { Point } from '../../../types/mapPack';
import {
  defaultEdgeModeFor,
  edgeMatchesPair,
} from '../../../utils/studio/planarGraph';
import {
  applyMarkerPositionInDraft,
  removeProvinceFromDraft,
} from '../../../utils/studio/studioDraftMutations';
import { splitProvinceByPolyline } from '../../../utils/studio/splitProvinceByLine';
import type {
  StudioDraft,
  StudioStage,
  StudioTool,
} from '../../../utils/studio/studioTypes';

export type DragTarget =
  | { kind: 'node'; provinceId: string; origin: Point }
  | {
      kind: 'marker';
      provinceId: string;
      marker: 'unit' | 'star' | 'dislodged' | 'name';
    }
  | { kind: 'coast-marker'; provinceId: string; coast: string }
  | { kind: 'label-angle'; provinceId: string; center: Point };

export interface MagneticStrokeHandlers {
  onStart: (pt: Point, altKey: boolean) => void;
  onMove: (pt: Point, altKey: boolean) => void;
  onEnd: (pt: Point | null, altKey: boolean) => void;
}

export interface UseStudioCanvasOptions {
  draft: StudioDraft;
  stage: StudioStage;
  tool: StudioTool;
  isMagneticDrawing?: boolean;
  magneticStrokeRef?: React.RefObject<MagneticStrokeHandlers | null>;
  clientToBoardRef?: React.RefObject<
    ((clientX: number, clientY: number) => Point) | null
  >;
  selectedProvinceId: string | null;
  onSelectProvince: (provinceId: string | null) => void;
  onToggleMultiSelect?: (provinceId: string) => void;
  onCommitDraft: (
    updater: (prev: StudioDraft) => StudioDraft,
    options?: { recordUndo?: boolean; syncEdges?: boolean },
  ) => void;
  triggerToast?: (msg: string) => void;
}

export function useStudioCanvas({
  draft,
  stage,
  tool,
  isMagneticDrawing = false,
  magneticStrokeRef,
  clientToBoardRef,
  selectedProvinceId,
  onSelectProvince,
  onToggleMultiSelect,
  onCommitDraft,
  triggerToast,
}: UseStudioCanvasOptions) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [drag, setDrag] = useState<DragTarget | null>(null);
  const [edgeSourceId, setEdgeSourceId] = useState<string | null>(null);
  const [pointerSvg, setPointerSvg] = useState<Point | null>(null);
  const [splitPoints, setSplitPoints] = useState<Point[]>([]);
  // Whether the drag in progress has recorded its one undo step.
  const dragRecordedRef = useRef(false);
  const activeMagneticPointerRef = useRef(false);
  const bgPointerDownRef = useRef<Point | null>(null);
  const splitPointsRef = useRef<Point[]>([]);
  splitPointsRef.current = splitPoints;
  const spaceHeldRef = useRef(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      spaceHeldRef.current = true;
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') spaceHeldRef.current = false;
    };
    const onBlur = () => {
      spaceHeldRef.current = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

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

  const clientToSvg = useCallback(
    (clientX: number, clientY: number): Point => {
      if (clientToBoardRef?.current) {
        return clientToBoardRef.current(clientX, clientY);
      }
      const svg = svgRef.current;
      if (!svg) return { x: 0, y: 0 };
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
    [clientToBoardRef, draft.manifest.viewBox],
  );

  const commitSplit = useCallback(
    (pts: Point[]) => {
      if (pts.length < 2) {
        setSplitPoints([]);
        return;
      }
      const res = splitProvinceByPolyline(draft, pts, selectedProvinceId);
      setSplitPoints([]);
      if (res.ok) {
        onCommitDraft(() => res.draft, { recordUndo: true, syncEdges: true });
        onSelectProvince(res.createdId);
        triggerToast?.(
          `Split ${res.keptId} into ${res.keptId} & ${res.createdId}.`,
        );
      } else {
        triggerToast?.(res.reason);
      }
    },
    [draft, onCommitDraft, onSelectProvince, selectedProvinceId, triggerToast],
  );

  useEffect(() => {
    if (stage !== 'provinces' || tool !== 'split') {
      if (splitPointsRef.current.length > 0) setSplitPoints([]);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (splitPointsRef.current.length === 0) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        commitSplit(splitPointsRef.current);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        setSplitPoints((prev) => prev.slice(0, -1));
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setSplitPoints([]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [stage, tool, commitSplit]);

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
      const [a, b] = fromId < toId ? [fromId, toId] : [toId, fromId];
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

  /**
   * Returns true if Studio consumed the pointer press (magnetic stroke or edge cancel);
   * returns false so `useMapGestures` can pan or pinch-zoom with the game camera.
   */
  const handleSvgPointerDown = useCallback(
    (e: React.PointerEvent<SVGSVGElement>): boolean => {
      if (e.button === 1 || e.shiftKey || spaceHeldRef.current) {
        return false;
      }
      if (e.button !== 0) return false;
      const pt = clientToSvg(e.clientX, e.clientY);
      if (stage === 'provinces' && isMagneticDrawing) {
        activeMagneticPointerRef.current = true;
        magneticStrokeRef?.current?.onStart(pt, e.altKey);
        return true;
      }
      if (stage === 'provinces' && tool === 'draw-edge' && edgeSourceId) {
        setEdgeSourceId(null);
        return true;
      }
      if (stage === 'provinces' && tool === 'select' && selectedProvinceId) {
        bgPointerDownRef.current = { x: e.clientX, y: e.clientY };
      } else {
        bgPointerDownRef.current = null;
      }
      return false;
    },
    [
      clientToSvg,
      edgeSourceId,
      isMagneticDrawing,
      magneticStrokeRef,
      selectedProvinceId,
      stage,
      tool,
    ],
  );

  const handleNodePointerDown = useCallback(
    (
      provinceId: string,
      e: React.PointerEvent,
      options?: { fromPolygon?: boolean },
    ) => {
      e.stopPropagation();
      if (stage === 'provinces' && tool === 'split') {
        return;
      }
      if (stage === 'provinces' && tool === 'delete') {
        removeProvince(provinceId);
        return;
      }
      if (stage === 'provinces' && tool === 'draw-edge') {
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
      if (
        stage === 'provinces' &&
        tool === 'select' &&
        e.shiftKey &&
        onToggleMultiSelect
      ) {
        onToggleMultiSelect(provinceId);
        return;
      }
      onSelectProvince(provinceId);
      if (
        stage === 'provinces' &&
        tool === 'select' &&
        !options?.fromPolygon
      ) {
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
    (e: React.PointerEvent<SVGSVGElement>): boolean => {
      const pt = clientToSvg(e.clientX, e.clientY);
      setPointerSvg(pt);
      if (activeMagneticPointerRef.current) {
        magneticStrokeRef?.current?.onMove(pt, e.altKey);
        return true;
      }
      if (!drag) return false;

      if (drag.kind === 'node') {
        commitDrag((prev) => ({
          ...prev,
          nodePositions: { ...prev.nodePositions, [drag.provinceId]: pt },
        }));
        return true;
      }

      if (drag.kind === 'marker') {
        commitDrag((prev) =>
          applyMarkerPositionInDraft(prev, drag.provinceId, drag.marker, pt),
        );
        return true;
      }

      if (drag.kind === 'coast-marker') {
        commitDrag((prev) => {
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
        });
        return true;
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
        return true;
      }
      return false;
    },
    [clientToSvg, drag, commitDrag, magneticStrokeRef],
  );

  const handleSvgPointerUp = useCallback(
    (e?: React.PointerEvent<SVGSVGElement>) => {
      setDrag(null);
      if (activeMagneticPointerRef.current) {
        activeMagneticPointerRef.current = false;
        if (e?.type === 'pointercancel') {
          magneticStrokeRef?.current?.onEnd(null, false);
          return;
        }
        const pt = e ? clientToSvg(e.clientX, e.clientY) : null;
        magneticStrokeRef?.current?.onEnd(pt, Boolean(e?.altKey));
        return;
      }
      const down = bgPointerDownRef.current;
      bgPointerDownRef.current = null;
      if (down && e && e.type !== 'pointercancel') {
        const dx = e.clientX - down.x;
        const dy = e.clientY - down.y;
        if (dx * dx + dy * dy < 25) {
          onSelectProvince(null);
        }
      }
    },
    [clientToSvg, magneticStrokeRef, onSelectProvince],
  );

  return {
    svgRef,
    clientToSvg,
    edgeSourceId,
    pointerSvg,
    splitPoints,
    isDraggingItem: Boolean(drag),
    setDrag: startDrag,
    removeProvince,
    connectEdge,
    handleSvgPointerDown,
    handleNodePointerDown,
    handleSvgPointerMove,
    handleSvgPointerUp,
  };
}
