import type React from 'react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useMapPack } from '../../../map/mapPackStore';
import type { Power } from '../../../types/diplomacy';
import type { Point } from '../../../types/mapPack';
import { prefersReducedMotion } from '../../../utils/cameraTween';
import {
  type CameraBoundsOptions,
  type CameraState,
  COMPACT_MAX_ZOOM,
  DEFAULT_CAMERA,
  elementPointToViewBox,
  getPhoneDefaultCamera,
  getPhoneFitCamera,
  getViewportFit,
  getWideHomeCamera,
  keepPointInView,
  WIDE_CAMERA_OPTIONS,
  zoomAtPoint,
} from '../../../utils/mapCameraHelpers';
import type { ScrollAction } from '../../../utils/wheelIntent';
import { useMapZoomReport } from '../../pieces/ZoomPieceScaleProvider';
import { useMapOptions } from '../mapOptions';
import { readMapInsets } from './mapInsets';
import { useCameraTween } from './useCameraTween';
import { useMapWheel } from './useMapWheel';

/** How long the zoom must stay still before a phone's tap targets are resized for it. */
const TOUCH_TARGET_SETTLE_MS = 150;

/** On a phone, a selected unit is kept at least this far (px) from the edges of the uncovered map. */
const SELECTION_VIEW_MARGIN = 80;

export interface UseMapCameraOptions {
  svgRef: React.RefObject<SVGSVGElement | null>;
  cameraGroupRef: React.RefObject<SVGGElement | null>;
  /** The phone layout raises the zoom ceiling and starts the camera around the player's units. */
  compact: boolean;
  /** Switching powers on a phone moves the camera home to the new power's units. */
  activePower: Power;
  /** The board point a phone's camera starts on: open home centres in winter, or the units. */
  startPoint: Point | null;
  onZoomChange?: (zoomPercent: number) => void;
  /** Runs after every camera write, so anything placed in screen space (the floating unit menu) follows. */
  onCameraSync: () => void;
  /** What a two-finger scroll does (Display Settings). A pinch always zooms. */
  scrollAction?: ScrollAction;
  /** Ease between zoom levels on the buttons (#678). Defaults to the player's map option. */
  smoothZoom?: boolean;
}

export interface MapCamera {
  /** The camera, in a ref for zero-re-render 60fps+ pan & zoom. Written to the DOM, never rendered. */
  cameraRef: React.RefObject<CameraState>;
  cameraOptionsRef: React.RefObject<CameraBoundsOptions | undefined>;
  /** Set by the gestures while two fingers are down: a pinch reports its zoom once they lift. */
  pinchingRef: React.RefObject<boolean>;
  /** Phone: screen pixels per board unit once the zoom settles, which sizes the tap targets. */
  touchPxPerUnit: number;
  /** Screen pixels per board unit once the zoom settles (desktop and phone), used for minimum label sizing. */
  pxPerUnit: number;
  syncCameraDOM: () => void;
  scheduleCameraSync: () => void;
  reportZoom: () => void;
  clientToViewBox: (pt: Point) => Point;
  zoomAboutCentre: (newZoom: number) => void;
  /** Multiplies the zoom about the middle of the view (a phone's buttons). */
  scaleZoom: (factor: number) => void;
  stepZoom: (delta: number) => void;
  resetCamera: () => void;
}

/**
 * The map's camera: pan and zoom held in a ref and written straight to the camera group's
 * transform once per animation frame, the wheel, the zoom buttons, where the camera starts,
 * and the zoom figure App shows.
 */
export function useMapCamera({
  svgRef,
  cameraGroupRef,
  compact,
  activePower,
  startPoint,
  onZoomChange,
  onCameraSync,
  scrollAction = 'auto',
  smoothZoom,
}: UseMapCameraOptions): MapCamera {
  const mapOptions = useMapOptions();
  const smoothZoomRef = useRef(false);
  smoothZoomRef.current = smoothZoom ?? mapOptions.smoothZoom;
  // Camera state stored in a mutable ref for zero-re-render 60fps+ pan & zoom via requestAnimationFrame
  const cameraRef = useRef<CameraState>({
    ...DEFAULT_CAMERA,
  });
  const pinchingRef = useRef(false);
  const rafIdRef = useRef<number | null>(null);
  const { manifest, centerX, centerY } = useMapPack();
  const viewBoxWidth = manifest.viewBox.width;
  const viewBoxHeight = manifest.viewBox.height;

  // Read through refs so the wheel listener and the rAF callback always see the current values.
  const cameraOptions = useMemo<CameraBoundsOptions>(
    () => ({
      ...(compact ? { maxZoom: COMPACT_MAX_ZOOM } : WIDE_CAMERA_OPTIONS),
      viewBoxWidth,
      viewBoxHeight,
      centerX,
      centerY,
    }),
    [compact, viewBoxWidth, viewBoxHeight, centerX, centerY],
  );
  const cameraOptionsRef = useRef(cameraOptions);
  cameraOptionsRef.current = cameraOptions;
  const onZoomChangeRef = useRef(onZoomChange);
  onZoomChangeRef.current = onZoomChange;
  const mapZoomReport = useMapZoomReport();
  const mapZoomReportRef = useRef(mapZoomReport);
  mapZoomReportRef.current = mapZoomReport;
  const reportedZoomRef = useRef<number | null>(null);
  const onCameraSyncRef = useRef(onCameraSync);
  onCameraSyncRef.current = onCameraSync;

  // Apply camera transform & floating menu position directly to DOM
  const syncCameraDOM = useCallback(() => {
    const { x, y, zoom: z } = cameraRef.current;
    if (cameraGroupRef.current) {
      cameraGroupRef.current.setAttribute(
        'transform',
        `translate(${x}, ${y}) scale(${z})`,
      );
    }
    onCameraSyncRef.current();
  }, [cameraGroupRef]);

  // Screen pixels per board unit once the zoom settles, used to size phone tap targets and keep
  // past-turn outcome labels legible when zoomed out. It updates after zoom settles, never during pan.
  const [pxPerUnit, setPxPerUnit] = useState(0);
  const [touchPxPerUnit, setTouchPxPerUnit] = useState(0);
  const touchSettleTimerRef = useRef<number | null>(null);
  const compactRef = useRef(compact);
  compactRef.current = compact;
  const settleTouchTargets = useCallback(() => {
    if (touchSettleTimerRef.current !== null)
      window.clearTimeout(touchSettleTimerRef.current);
    touchSettleTimerRef.current = window.setTimeout(() => {
      touchSettleTimerRef.current = null;
      const rect = svgRef.current?.getBoundingClientRect();
      if (!rect || rect.width === 0 || rect.height === 0) return;
      const next =
        getViewportFit(rect.width, rect.height, cameraOptionsRef.current)
          .scale * cameraRef.current.zoom;
      setPxPerUnit((prev) => (Math.abs(prev - next) < 0.01 ? prev : next));
      if (compactRef.current) {
        setTouchPxPerUnit(next);
      }
    }, TOUCH_TARGET_SETTLE_MS);
  }, [svgRef]);

  useEffect(() => {
    settleTouchTargets();
    window.addEventListener('resize', settleTouchTargets);
    return () => {
      window.removeEventListener('resize', settleTouchTargets);
      if (touchSettleTimerRef.current !== null)
        window.clearTimeout(touchSettleTimerRef.current);
    };
  }, [settleTouchTargets]);

  // Tells App the zoom, but only when the rounded figure changes, so a wheel spin or a pinch
  // doesn't re-render the whole app on every frame.
  const reportZoom = useCallback(() => {
    const percent = Math.round(cameraRef.current.zoom * 100);
    if (percent === reportedZoomRef.current) return;
    reportedZoomRef.current = percent;
    onZoomChangeRef.current?.(percent);
    mapZoomReportRef.current?.(percent);
    settleTouchTargets();
  }, [settleTouchTargets]);

  const scheduleCameraSync = useCallback(() => {
    if (rafIdRef.current !== null) return;
    rafIdRef.current = requestAnimationFrame(() => {
      rafIdRef.current = null;
      syncCameraDOM();
      // A pinch reports once the fingers lift.
      if (!pinchingRef.current) reportZoom();
    });
  }, [syncCameraDOM, reportZoom]);

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
      }
    };
  }, []);

  // The svg's box, kept current by a ResizeObserver, so a burst of wheel events (a trackpad sends
  // dozens a second) does not force a layout read each.
  const svgRectRef = useRef<DOMRect | null>(null);
  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const measure = () => {
      svgRectRef.current = svgEl.getBoundingClientRect();
    };
    measure();
    window.addEventListener('resize', measure);
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(measure);
    observer?.observe(svgEl);
    return () => {
      window.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, [svgRef]);

  // A pinch or a wheel spin already moves smoothly; only the buttons jump, so only they ease.
  const tween = useCameraTween(cameraRef, syncCameraDOM, reportZoom);
  const { animateTo, cancel: cancelTween, targetRef: tweenTargetRef } = tween;

  /** Where the camera is headed: the end of a smooth zoom under way, or where it is. */
  const headingCamera = useCallback(
    () => tweenTargetRef.current ?? cameraRef.current,
    [tweenTargetRef],
  );

  /** Moves the camera for a button: eased when the player wants smooth zoom, else at once. */
  const moveCamera = useCallback(
    (next: CameraState) => {
      if (smoothZoomRef.current && !prefersReducedMotion()) {
        animateTo(next);
        return;
      }
      cancelTween();
      cameraRef.current = next;
      syncCameraDOM();
      reportZoom();
    },
    [animateTo, cancelTween, syncCameraDOM, reportZoom],
  );

  /** A client-space point in viewBox units, allowing for the letterbox around the board. */
  const clientToViewBox = useCallback(
    (pt: Point): Point => {
      const rect =
        svgRectRef.current ?? svgRef.current?.getBoundingClientRect();
      const W = rect?.width || 980;
      const H = rect?.height || 860;
      return elementPointToViewBox(
        { x: pt.x - (rect?.left ?? 0), y: pt.y - (rect?.top ?? 0) },
        W,
        H,
        cameraOptionsRef.current,
      );
    },
    [svgRef],
  );

  const scrollActionRef = useRef(scrollAction);
  scrollActionRef.current = scrollAction;

  useMapWheel({
    svgRef,
    svgRectRef,
    cameraRef,
    cameraOptionsRef,
    scrollActionRef,
    clientToViewBox,
    scheduleCameraSync,
    cancelTween,
  });

  /**
   * Zooms about the middle of the view, so whatever is in the middle stays there. On a wide
   * screen that is the middle of the strip between the sidebars, which float over the map.
   */
  const zoomAboutCentre = useCallback(
    (newZoom: number) => {
      const svg = svgRef.current;
      const rect = svg?.getBoundingClientRect();
      const insets = readMapInsets(svg);
      const anchor = {
        x:
          rect && rect.width > 0 && rect.height > 0
            ? clientToViewBox({
                x:
                  rect.left +
                  insets.left +
                  (rect.width - insets.left - insets.right) / 2,
                y: rect.top + rect.height / 2,
              }).x
            : centerX,
        y: centerY,
      };
      moveCamera(
        zoomAtPoint(headingCamera(), anchor, newZoom, cameraOptionsRef.current),
      );
    },
    [svgRef, clientToViewBox, moveCamera, headingCamera, centerX, centerY],
  );

  // Both read the zoom a smooth zoom is headed for, so quick clicks add up.
  const stepZoom = useCallback(
    (delta: number) => {
      zoomAboutCentre(Number((headingCamera().zoom + delta).toFixed(2)));
    },
    [zoomAboutCentre, headingCamera],
  );

  const scaleZoom = useCallback(
    (factor: number) => zoomAboutCentre(headingCamera().zoom * factor),
    [zoomAboutCentre, headingCamera],
  );

  const startPointRef = useRef(startPoint);
  startPointRef.current = startPoint;

  const getHomeCamera = useCallback(() => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!compact) {
      const insets = readMapInsets(svgRef.current);
      return getWideHomeCamera(
        rect?.width ?? 0,
        rect?.height ?? 0,
        insets.left,
        insets.right,
        cameraOptionsRef.current,
      );
    }
    return getPhoneDefaultCamera(
      rect?.width ?? 0,
      rect?.height ?? 0,
      startPointRef.current,
      cameraOptionsRef.current,
    );
  }, [compact, svgRef]);

  /**
   * Fit Map, eased like the zoom buttons. A wide screen goes home; a phone shows the whole
   * board, since its home fills the height and crops the sides (#731).
   */
  const resetCamera = useCallback(() => {
    moveCamera(
      compact ? getPhoneFitCamera(cameraOptionsRef.current) : getHomeCamera(),
    );
  }, [compact, getHomeCamera, moveCamera]);

  const jumpHome = useCallback(() => {
    cancelTween();
    cameraRef.current = getHomeCamera();
    syncCameraDOM();
    reportZoom();
  }, [getHomeCamera, cancelTween, syncCameraDOM, reportZoom]);

  // Opening the map, entering or leaving the phone layout, or switching powers on a phone, moves
  // the camera home, at once. On a wide screen home frames the board between the sidebars, which float
  // over the map; opening or collapsing one later never moves the camera (#272).
  const cameraHomeKeyRef = useRef<string | null>(null);
  useLayoutEffect(() => {
    const key = compact ? `compact:${activePower}` : 'wide';
    if (key === cameraHomeKeyRef.current) return;
    cameraHomeKeyRef.current = key;
    // A camera already at home (the first render draws DEFAULT_CAMERA) is left untouched.
    const home = getHomeCamera();
    const current = cameraRef.current;
    if (
      home.x === current.x &&
      home.y === current.y &&
      home.zoom === current.zoom
    )
      return;
    jumpHome();
  }, [compact, activePower, getHomeCamera, jumpHome]);

  useEffect(() => {
    // Tell App the starting zoom. Later reports read onZoomChange through its ref, so a new
    // callback is used from the next change on.
    reportedZoomRef.current = null;
    reportZoom();
  }, [reportZoom]);

  return {
    cameraRef,
    cameraOptionsRef,
    pinchingRef,
    touchPxPerUnit,
    pxPerUnit,
    syncCameraDOM,
    scheduleCameraSync,
    reportZoom,
    clientToViewBox,
    zoomAboutCentre,
    scaleZoom,
    stepZoom,
    resetCamera,
  };
}

interface KeepSelectionInViewOptions {
  svgRef: React.RefObject<SVGSVGElement | null>;
  /** The map's container, which carries the docked bar's space as --docked-bar-h. */
  containerRef: React.RefObject<HTMLDivElement | null>;
  compact: boolean;
  /** The selected unit's or build slot's point on the board, or null. */
  anchor: Point | null;
  selectedUnitId: string | null;
  selectedBuildProv: string | null;
}

/**
 * Phone: whatever was just selected, from the map or from its card in the order sheet, is
 * panned clear of the docked bar with room around it for the provinces to tap. When the
 * docked bar closes, the camera returns to where it was before the automatic pan unless
 * the player manually panned or zoomed in the meantime.
 */
export function useKeepSelectionInView(
  camera: MapCamera,
  {
    svgRef,
    containerRef,
    compact,
    anchor,
    selectedUnitId,
    selectedBuildProv,
  }: KeepSelectionInViewOptions,
): void {
  const selectionAnchorRef = useRef<Point | null>(null);
  selectionAnchorRef.current = anchor;
  const savedCameraRef = useRef<CameraState | null>(null);
  const autoAppliedRef = useRef<CameraState | null>(null);
  const { cameraRef, cameraOptionsRef, syncCameraDOM } = camera;
  useEffect(() => {
    if (!compact) {
      savedCameraRef.current = null;
      autoAppliedRef.current = null;
      return;
    }

    const movedManually =
      autoAppliedRef.current !== null &&
      cameraRef.current !== autoAppliedRef.current;
    if (movedManually) {
      savedCameraRef.current = null;
      autoAppliedRef.current = null;
    }

    const anchor = selectionAnchorRef.current;
    const svg = svgRef.current;
    if (!anchor || !svg) {
      if (savedCameraRef.current !== null) {
        cameraRef.current = savedCameraRef.current;
        syncCameraDOM();
      }
      savedCameraRef.current = null;
      autoAppliedRef.current = null;
      return;
    }

    const rect = svg.getBoundingClientRect();
    // The dock ref has already put the bar's space on the map by the time effects run.
    const barSpace =
      parseFloat(
        containerRef.current?.style.getPropertyValue('--docked-bar-h') ?? '',
      ) || 0;
    const next = keepPointInView(
      cameraRef.current,
      anchor,
      rect.width,
      rect.height,
      { top: 0, bottom: rect.height - barSpace },
      SELECTION_VIEW_MARGIN,
      cameraOptionsRef.current,
    );
    if (next === cameraRef.current) return;
    if (savedCameraRef.current === null) {
      savedCameraRef.current = cameraRef.current;
    }
    autoAppliedRef.current = next;
    cameraRef.current = next;
    syncCameraDOM();
  }, [compact, selectedUnitId, selectedBuildProv]);
}
