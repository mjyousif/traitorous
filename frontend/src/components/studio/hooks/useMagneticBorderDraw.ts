import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Point } from '../../../types/mapPack';
import {
  applyDrawnProvinceToDraft,
  type DrawnProvinceTerrain,
} from '../../../utils/studio/applyDrawnProvince';
import {
  buildMagneticGraph,
  flattenMagneticSegments,
  type SnapMagneticResult,
  snapMagneticPoint,
  traceMagneticSegment,
} from '../../../utils/studio/magneticLasso';
import { splitProvinceByPolyline } from '../../../utils/studio/splitProvinceByLine';
import type {
  BorderOverlapMode,
  StudioDraft,
  StudioReferenceUnderlayVisibility,
  StudioStage,
  StudioTool,
} from '../../../utils/studio/studioTypes';

export interface UseMagneticBorderDrawOptions {
  draft: StudioDraft;
  stage: StudioStage;
  tool: StudioTool;
  zoom: number;
  pointerSvg: Point | null;
  selectedProvinceId?: string | null;
  onSelectProvince: (id: string | null) => void;
  onCommitDraft: (
    updater: (prev: StudioDraft) => StudioDraft,
    options?: { recordUndo?: boolean; syncEdges?: boolean },
  ) => void;
  triggerToast?: (msg: string) => void;
}

function toolToTerrain(tool: StudioTool): DrawnProvinceTerrain | null {
  if (tool === 'draw-land') return 'LAND';
  if (tool === 'draw-sea') return 'SEA';
  if (tool === 'draw-impassable') return 'IMPASSABLE';
  return null;
}

export function useMagneticBorderDraw({
  draft,
  stage,
  tool,
  zoom,
  pointerSvg,
  selectedProvinceId = null,
  onSelectProvince,
  onCommitDraft,
  triggerToast,
}: UseMagneticBorderDrawOptions) {
  const [overlapMode, setOverlapMode] = useState<BorderOverlapMode>('flush');
  const [straightToggle, setStraightToggle] = useState(false);
  const [altHeld, setAltHeld] = useState(false);
  const [underlays, setUnderlays] = useState<StudioReferenceUnderlayVisibility>(
    {
      coastline: true,
      rivers: true,
      borders: true,
      admin1: true,
    },
  );
  const [anchors, setAnchors] = useState<Point[]>([]);
  const [segments, setSegments] = useState<Point[][]>([]);
  const [lastActiveTerrain, setLastActiveTerrain] =
    useState<DrawnProvinceTerrain>('LAND');

  const anchorsRef = useRef<Point[]>([]);
  const segmentsRef = useRef<Point[][]>([]);
  const strokeActiveRef = useRef(false);
  const leftStartZoneRef = useRef(false);
  const lastMoveRef = useRef<{ x: number; y: number; t: number } | null>(null);

  const setLoopState = useCallback(
    (nextAnchors: Point[], nextSegments: Point[][]) => {
      anchorsRef.current = nextAnchors;
      segmentsRef.current = nextSegments;
      setAnchors(nextAnchors);
      setSegments(nextSegments);
    },
    [],
  );

  const activeTerrain = stage === 'provinces' ? toolToTerrain(tool) : null;
  useEffect(() => {
    if (activeTerrain) setLastActiveTerrain(activeTerrain);
  }, [activeTerrain]);

  const isDrawingTool =
    activeTerrain !== null ||
    (stage === 'provinces' && tool === 'split' && Boolean(selectedProvinceId));
  const effectiveTerrain = activeTerrain ?? lastActiveTerrain;
  const straight = straightToggle || altHeld;

  const clampedZoom = Math.max(0.4, zoom);
  const baseSnapRadius = Math.max(1.5, Math.min(26, 14 / clampedZoom));
  // Split cuts mostly traverse open interiors, so use a gentler magnetic pull
  // to avoid snapping awkwardly onto the province's own outer edges.
  const snapRadius = tool === 'split' ? baseSnapRadius * 0.4 : baseSnapRadius;
  const closeRadius = Math.max(2, Math.min(26, 14 / clampedZoom));
  const autoDropSpacing = Math.max(1.5, Math.min(42, 18 / clampedZoom));
  const releaseTailMin = Math.max(0.8, Math.min(16, 5 / clampedZoom));

  const magneticGraph = useMemo(() => {
    if (stage !== 'provinces' || (!isDrawingTool && anchors.length === 0)) {
      return null;
    }
    return buildMagneticGraph(draft, { underlays });
  }, [anchors.length, draft, isDrawingTool, stage, underlays]);

  const cancelLoop = useCallback(() => {
    strokeActiveRef.current = false;
    leftStartZoneRef.current = false;
    setLoopState([], []);
  }, [setLoopState]);

  const undoPoint = useCallback(() => {
    const curA = anchorsRef.current;
    const curS = segmentsRef.current;
    if (curA.length <= 1) {
      setLoopState([], []);
      return;
    }
    setLoopState(curA.slice(0, -1), curS.slice(0, -1));
  }, [setLoopState]);

  // Leaving the Provinces stage clears any unfinished loop; switching to Select keeps
  // placed points intact so creators can pan/inspect and resume drawing.
  useEffect(() => {
    if (stage !== 'provinces') {
      strokeActiveRef.current = false;
      leftStartZoneRef.current = false;
      setLoopState([], []);
    }
  }, [setLoopState, stage]);

  const closeLoop = useCallback(
    (forceStraight = false) => {
      strokeActiveRef.current = false;
      leftStartZoneRef.current = false;
      const curAnchors = anchorsRef.current;
      const curSegments = segmentsRef.current;
      if (tool === 'split') {
        if (curAnchors.length < 2) {
          triggerToast?.(
            'Place at least 2 points across a province to split it.',
          );
          return;
        }
        const pts =
          curSegments.length > 0
            ? flattenMagneticSegments(curSegments)
            : curAnchors;
        const res = splitProvinceByPolyline(draft, pts, selectedProvinceId);
        setLoopState([], []);
        if (res.ok) {
          onCommitDraft(() => res.draft, {
            recordUndo: true,
            syncEdges: true,
          });
          onSelectProvince(res.createdId);
          triggerToast?.(
            `Split ${res.keptId} into ${res.keptId} & ${res.createdId}.`,
          );
        } else {
          triggerToast?.(res.reason);
        }
        return;
      }
      if (curAnchors.length < 3) {
        triggerToast?.('Place at least 3 points before closing a province.');
        return;
      }
      const lastPt = curAnchors[curAnchors.length - 1];
      const firstPt = curAnchors[0];
      const closingSeg = magneticGraph
        ? traceMagneticSegment(magneticGraph, lastPt, firstPt, {
            straight: straight || forceStraight,
            snapRadius,
          })
        : [lastPt, firstPt];
      const ring = flattenMagneticSegments([...curSegments, closingSeg]);
      const result = applyDrawnProvinceToDraft(draft, ring, {
        terrain: effectiveTerrain,
        overlapMode,
      });
      if (!result.ok) {
        triggerToast?.(result.reason);
        return;
      }
      onCommitDraft(() => result.draft);
      setLoopState([], []);
      onSelectProvince(result.provinceId);
      const created = result.draft.nodes.provinces[result.provinceId];
      triggerToast?.(
        `Created ${created?.name ?? result.provinceId} (${created?.type ?? effectiveTerrain}).`,
      );
    },
    [
      draft,
      effectiveTerrain,
      magneticGraph,
      onCommitDraft,
      onSelectProvince,
      overlapMode,
      selectedProvinceId,
      setLoopState,
      snapRadius,
      straight,
      tool,
      triggerToast,
    ],
  );

  const appendAnchor = useCallback(
    (nextPt: Point, useStraight: boolean) => {
      if (!magneticGraph) return;
      const curAnchors = anchorsRef.current;
      const curSegments = segmentsRef.current;
      if (curAnchors.length > 0) {
        const last = curAnchors[curAnchors.length - 1];
        if (
          Math.hypot(nextPt.x - last.x, nextPt.y - last.y) <
          Math.max(0.3, 1 / clampedZoom)
        ) {
          return;
        }
        const traced = traceMagneticSegment(magneticGraph, last, nextPt, {
          straight: useStraight,
          snapRadius,
        });
        setLoopState([...curAnchors, nextPt], [...curSegments, traced]);
      } else {
        setLoopState([nextPt], []);
      }
    },
    [magneticGraph, setLoopState, snapRadius],
  );

  const startStroke = useCallback(
    (rawPt: Point, altKey = false) => {
      if (!isDrawingTool || !magneticGraph) return;
      const useStraight = straight || altKey;
      const curAnchors = anchorsRef.current;
      const canCloseImmediately = tool !== 'split' && curAnchors.length >= 3;
      const snapped = snapMagneticPoint(magneticGraph, rawPt, {
        snapRadius,
        closeTarget: canCloseImmediately ? curAnchors[0] : null,
        closeRadius,
        straight: useStraight,
      });

      if (snapped.closingLoop && canCloseImmediately) {
        closeLoop(altKey);
        return;
      }

      const startedEmpty = curAnchors.length === 0;
      appendAnchor(snapped.point, useStraight);
      strokeActiveRef.current = true;
      leftStartZoneRef.current = !startedEmpty;
      lastMoveRef.current = { x: rawPt.x, y: rawPt.y, t: performance.now() };
    },
    [
      appendAnchor,
      closeLoop,
      closeRadius,
      isDrawingTool,
      magneticGraph,
      snapRadius,
      straight,
      tool,
    ],
  );

  const continueStroke = useCallback(
    (rawPt: Point, altKey = false) => {
      if (!strokeActiveRef.current || !isDrawingTool || !magneticGraph) return;
      const curAnchors = anchorsRef.current;
      if (curAnchors.length === 0) return;

      const first = curAnchors[0];
      if (
        !leftStartZoneRef.current &&
        Math.hypot(rawPt.x - first.x, rawPt.y - first.y) > closeRadius * 1.6
      ) {
        leftStartZoneRef.current = true;
      }

      const useStraight = straight || altKey;
      const canClose =
        tool !== 'split' &&
        leftStartZoneRef.current &&
        curAnchors.length >= 3;
      const snapped = snapMagneticPoint(magneticGraph, rawPt, {
        snapRadius,
        closeTarget: canClose ? first : null,
        closeRadius,
        straight: useStraight,
      });

      // Hovering over start while dragging previews loop closure for pointer-up.
      if (snapped.closingLoop) return;

      const now = performance.now();
      const prevMove = lastMoveRef.current;
      let speedScale = 1;
      if (prevMove) {
        const dt = Math.max(4, now - prevMove.t);
        const screenDist =
          Math.hypot(rawPt.x - prevMove.x, rawPt.y - prevMove.y) *
          Math.max(1, zoom);
        const speed = screenDist / dt;
        // Slow careful tracing (<= 0.15 px/ms) -> 0.25x spacing (ultra-fine detail).
        // Fast sweeping (>= 1.2 px/ms) -> 2.4x spacing (sparser, smoother).
        const t = Math.max(0, Math.min(1, (speed - 0.15) / (1.2 - 0.15)));
        speedScale = 0.25 + t * (2.4 - 0.25);
      }
      lastMoveRef.current = { x: rawPt.x, y: rawPt.y, t: now };

      const last = curAnchors[curAnchors.length - 1];
      if (
        Math.hypot(snapped.point.x - last.x, snapped.point.y - last.y) >=
        autoDropSpacing * speedScale
      ) {
        appendAnchor(snapped.point, useStraight);
      }
    },
    [
      appendAnchor,
      autoDropSpacing,
      closeRadius,
      isDrawingTool,
      magneticGraph,
      snapRadius,
      straight,
      zoom,
    ],
  );

  const endStroke = useCallback(
    (rawPt: Point | null, altKey = false) => {
      if (!strokeActiveRef.current) return;
      strokeActiveRef.current = false;
      lastMoveRef.current = null;
      if (!isDrawingTool || !magneticGraph || !rawPt) return;

      const curAnchors = anchorsRef.current;
      if (curAnchors.length === 0) return;

      const useStraight = straight || altKey;
      const canClose =
        tool !== 'split' &&
        leftStartZoneRef.current &&
        curAnchors.length >= 3;
      const snapped = snapMagneticPoint(magneticGraph, rawPt, {
        snapRadius,
        closeTarget: canClose ? curAnchors[0] : null,
        closeRadius,
        straight: useStraight,
      });

      if (snapped.closingLoop && canClose) {
        closeLoop(altKey);
        return;
      }

      const last = curAnchors[curAnchors.length - 1];
      if (
        Math.hypot(snapped.point.x - last.x, snapped.point.y - last.y) >=
        releaseTailMin
      ) {
        appendAnchor(snapped.point, useStraight);
      }
    },
    [
      appendAnchor,
      closeLoop,
      closeRadius,
      isDrawingTool,
      magneticGraph,
      releaseTailMin,
      snapRadius,
      straight,
      tool,
    ],
  );

  const hoverSnap: SnapMagneticResult | null = useMemo(() => {
    if (!isDrawingTool || !magneticGraph || !pointerSvg) return null;
    const canClose =
      anchors.length >= 3 &&
      (!strokeActiveRef.current || leftStartZoneRef.current);
    return snapMagneticPoint(magneticGraph, pointerSvg, {
      snapRadius,
      closeTarget: canClose ? anchors[0] : null,
      closeRadius,
      straight,
    });
  }, [
    anchors,
    closeRadius,
    isDrawingTool,
    magneticGraph,
    pointerSvg,
    snapRadius,
    straight,
  ]);

  const previewSegment: Point[] | null = useMemo(() => {
    if (
      !isDrawingTool ||
      !magneticGraph ||
      anchors.length === 0 ||
      !hoverSnap
    ) {
      return null;
    }
    const last = anchors[anchors.length - 1];
    return traceMagneticSegment(magneticGraph, last, hoverSnap.point, {
      straight,
      snapRadius,
    });
  }, [anchors, hoverSnap, isDrawingTool, magneticGraph, snapRadius, straight]);

  useEffect(() => {
    if (stage !== 'provinces' || (!isDrawingTool && anchors.length === 0))
      return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Alt') {
        setAltHeld(true);
        return;
      }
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
      if (anchorsRef.current.length === 0) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        cancelLoop();
      } else if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        undoPoint();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        closeLoop(e.altKey);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Alt') setAltHeld(false);
    };
    const onBlur = () => {
      setAltHeld(false);
      strokeActiveRef.current = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [anchors.length, cancelLoop, closeLoop, isDrawingTool, stage, undoPoint]);

  const toggleUnderlay = useCallback(
    (key: keyof StudioReferenceUnderlayVisibility) => {
      setUnderlays((prev) => ({ ...prev, [key]: !prev[key] }));
    },
    [],
  );

  return {
    tool,
    isDrawingTool,
    activeTerrain:
      activeTerrain ?? (anchors.length > 0 ? lastActiveTerrain : null),
    overlapMode,
    setOverlapMode,
    straight,
    straightToggle,
    setStraightToggle,
    underlays,
    toggleUnderlay,
    anchors,
    segments,
    hoverSnap,
    previewSegment,
    startStroke,
    continueStroke,
    endStroke,
    undoPoint,
    closeLoop,
    cancelLoop,
  };
}
