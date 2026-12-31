import type React from 'react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useOptionalMapPack } from '../../../map/mapPackStore';
import type { Power } from '../../../types/diplomacy';
import type { MapViewBox, Point } from '../../../types/mapPack';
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
  getZoomLimit,
  WIDE_CAMERA_OPTIONS,
  type ZoomLimit,
  zoomAtPoint,
} from '../../../utils/mapCameraHelpers';
import type { ScrollAction } from '../../../utils/wheelIntent';
import { useMapZoomReport } from '../../pieces/ZoomPieceScaleProvider';
import { useMapOptions } from '../mapOptions';
import { readMapInsets } from './mapInsets';
import { useCameraStage } from './useCameraStage';
import { useCameraTween } from './useCameraTween';
import { useMapWheel } from './useMapWheel';
import { useRehomeOnResize } from './useRehomeOnResize';

/** How long the zoom must stay still before a phone's tap targets are resized for it. */
const TOUCH_TARGET_SETTLE_MS = 150;

export { useKeepSelectionInView } from './useKeepSelectionInView';

export interface UseMapCameraOptions {
  svgRef: React.RefObject<HTMLElement | SVGElement | null>;
  /** GPU-composited HTML wrapper around `<svg>` that takes live delta transforms during motion. */
  cameraStageRef?: React.RefObject<HTMLElement | null>;
  /** Inner SVG `<g>` that holds the crisp settled `translate(x, y) scale(z)` transform. */
  cameraGroupRef: React.RefObject<HTMLElement | SVGElement | null>;
  /** The phone layout raises the zoom ceiling and starts the camera around the player's units. */
  compact: boolean;
  /** Switching powers on a phone moves the camera home to the new power's units. */
  activePower: Power;
  /** The board point a phone's camera starts on: open home centers in winter, or the units. */
  startPoint: Point | null;
  onZoomChange?: (zoomPercent: number) => void;
  /** Runs after every camera write, so anything placed in screen space (the floating unit menu) follows. */
  onCameraSync: () => void;
  /** What a two-finger scroll does (Display Settings). A pinch always zooms. */
  scrollAction?: ScrollAction;
  /** Smooth zoom option override; defaults to the player's map option. */
  smoothZoom?: boolean;
  /** Optional board viewBox override for views outside `MapPackProvider` (such as Map Studio). */
  viewBox?: MapViewBox;
  /** Optional zoom ceiling override (e.g. World Cropper's full-earth selector). */
  maxZoom?: number;
  /** Optional zoom floor override. */
  minZoom?: number;
}

export interface MapCamera {
  /** The camera, in a ref for zero-re-render 60fps+ pan & zoom. Written to the DOM, never rendered. */
  cameraRef: React.RefObject<CameraState>;
  /** The transform currently baked into the inner SVG `<g>` (used on React re-renders so live deltas aren't doubled). */
  bakedCameraRef: React.RefObject<CameraState>;
  /** Cached viewport rect kept current by ResizeObserver so drag-pan avoids per-move layout reads. */
  svgRectRef: React.RefObject<DOMRect | null>;
  cameraOptionsRef: React.RefObject<CameraBoundsOptions | undefined>;
  /** Set by the gestures while two fingers are down: a pinch reports its zoom once they lift. */
  pinchingRef: React.RefObject<boolean>;
  /** Phone: screen pixels per board unit once the zoom settles, which sizes the tap targets. */
  touchPxPerUnit: number;
  syncCameraDOM: () => void;
  bakeCamera: () => void;
  scheduleCameraSync: () => void;
  reportZoom: () => void;
  clientToViewBox: (pt: Point) => Point;
  zoomAboutCenter: (newZoom: number) => void;
  /** Multiplies the zoom about the middle of the view, so every press feels the same size. */
  scaleZoom: (factor: number) => void;
  /** Moves the camera to a target state (eased when smooth zoom is enabled). */
  moveCamera: (next: CameraState) => void;
  /** The end of the zoom range the camera is at, where a zoom button has nothing left to do. */
  zoomLimit: ZoomLimit;
  resetCamera: () => void;
}

/**
 * The map's camera: pan and zoom held in a ref and written straight to the camera group's
 * transform once per animation frame, the wheel, the zoom buttons, where the camera starts,
 * and the zoom figure App shows.
 */
export function useMapCamera({
  svgRef,
  cameraStageRef,
  cameraGroupRef,
  compact,
  activePower,
  startPoint,
  onZoomChange,
  onCameraSync,
  scrollAction = 'auto',
  smoothZoom,
  viewBox: viewBoxOverride,
  maxZoom: maxZoomOverride,
  minZoom: minZoomOverride,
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
  const pack = useOptionalMapPack();
  if (!pack && !viewBoxOverride) {
    throw new Error('useMapCamera requires either MapPackProvider or viewBox.');
  }
  const viewBoxWidth = viewBoxOverride
    ? viewBoxOverride.width
    : pack!.manifest.viewBox.width;
  const viewBoxHeight = viewBoxOverride
    ? viewBoxOverride.height
    : pack!.manifest.viewBox.height;
  const centerX = viewBoxOverride ? viewBoxWidth / 2 : pack!.centerX;
  const centerY = viewBoxOverride ? viewBoxHeight / 2 : pack!.centerY;

  // Read through refs so the wheel listener and the rAF callback always see the current values.
  const cameraOptions = useMemo<CameraBoundsOptions>(
    () => ({
      ...(compact ? { maxZoom: COMPACT_MAX_ZOOM } : WIDE_CAMERA_OPTIONS),
      ...(minZoomOverride !== undefined ? { minZoom: minZoomOverride } : {}),
      ...(maxZoomOverride !== undefined ? { maxZoom: maxZoomOverride } : {}),
      viewBoxWidth,
      viewBoxHeight,
      centerX,
      centerY,
    }),
    [
      compact,
      minZoomOverride,
      maxZoomOverride,
      viewBoxWidth,
      viewBoxHeight,
      centerX,
      centerY,
    ],
  );
  const cameraOptionsRef = useRef(cameraOptions);
  cameraOptionsRef.current = cameraOptions;
  const onZoomChangeRef = useRef(onZoomChange);
  onZoomChangeRef.current = onZoomChange;
  const mapZoomReportRef = useRef(useMapZoomReport());
  mapZoomReportRef.current = useMapZoomReport();
  const reportedZoomRef = useRef<number | null>(null);
  const settledZoomRef = useRef<number | null>(null);
  const onCameraSyncRef = useRef(onCameraSync);
  onCameraSyncRef.current = onCameraSync;
  const reportSettledZoomRef = useRef(() => {});
  reportSettledZoomRef.current = () => {
    const percent = Math.round(cameraRef.current.zoom * 100);
    if (percent === settledZoomRef.current) return;
    settledZoomRef.current = percent;
    mapZoomReportRef.current?.(percent);
  };

  // The viewport's box, kept current by a ResizeObserver, so a burst of wheel events (a trackpad
  // sends dozens a second) does not force a layout read each.
  const svgRectRef = useRef<DOMRect | null>(null);
  const { bakedCameraRef, bakeCamera, syncCameraDOM } = useCameraStage({
    svgRef,
    svgRectRef,
    cameraStageRef,
    cameraGroupRef,
    cameraRef,
    cameraOptionsRef,
    centerX,
    centerY,
    onCameraSyncRef,
    onBakeRef: reportSettledZoomRef,
  });

  // Phone: screen pixels per board unit once the zoom settles, which sizes the tap targets.
  // It updates after the zoom stops changing, not on every frame of a pinch.
  const [touchPxPerUnit, setTouchPxPerUnit] = useState(0);
  const touchSettleTimerRef = useRef<number | null>(null);
  const compactRef = useRef(compact);
  compactRef.current = compact;
  const settleTouchTargets = useCallback(() => {
    if (!compactRef.current) return;
    if (touchSettleTimerRef.current !== null)
      window.clearTimeout(touchSettleTimerRef.current);
    touchSettleTimerRef.current = window.setTimeout(() => {
      touchSettleTimerRef.current = null;
      const rect = svgRef.current?.getBoundingClientRect();
      if (!rect) return;
      setTouchPxPerUnit(
        getViewportFit(rect.width, rect.height, cameraOptionsRef.current)
          .scale * cameraRef.current.zoom,
      );
    }, TOUCH_TARGET_SETTLE_MS);
  }, [svgRef]);

  useEffect(() => {
    if (!compact) return;
    settleTouchTargets();
    window.addEventListener('resize', settleTouchTargets);
    return () => {
      window.removeEventListener('resize', settleTouchTargets);
      if (touchSettleTimerRef.current !== null)
        window.clearTimeout(touchSettleTimerRef.current);
    };
  }, [compact, settleTouchTargets]);

  // Tells App the zoom, but only when the rounded figure changes, so a wheel spin or a pinch
  // doesn't re-render the whole app on every frame. When `cameraStageRef` is mounted, piece
  // zoom-damping (`ZoomPieceScaleProvider`) waits for `bakeCamera` so active zooming causes zero
  // React re-renders.
  const [zoomLimit, setZoomLimit] = useState<ZoomLimit>(null);
  const reportZoom = useCallback(() => {
    // Set only when it flips, so zooming between the limits renders nothing.
    setZoomLimit(
      getZoomLimit(cameraRef.current.zoom, cameraOptionsRef.current),
    );
    const percent = Math.round(cameraRef.current.zoom * 100);
    if (percent === reportedZoomRef.current) return;
    reportedZoomRef.current = percent;
    onZoomChangeRef.current?.(percent);
    if (!cameraStageRef?.current) mapZoomReportRef.current?.(percent);
    settleTouchTargets();
  }, [cameraStageRef, settleTouchTargets]);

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
      if (rafIdRef.current !== null) cancelAnimationFrame(rafIdRef.current);
    };
  }, []);

  const measure = useCallback(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;
    svgRectRef.current = svgEl.getBoundingClientRect();
    const { x, y, zoom } = cameraRef.current;
    if (
      x !== DEFAULT_CAMERA.x ||
      y !== DEFAULT_CAMERA.y ||
      zoom !== DEFAULT_CAMERA.zoom
    ) {
      syncCameraDOM();
    }
  }, [svgRef, syncCameraDOM]);

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;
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
  }, [svgRef, measure]);

  // A pinch or a wheel spin already moves smoothly; only the buttons jump, so only they ease.
  const handleTweenSettle = useCallback(() => {
    if (cameraStageRef?.current) bakeCamera();
    reportZoom();
  }, [cameraStageRef, bakeCamera, reportZoom]);
  const tween = useCameraTween(cameraRef, syncCameraDOM, handleTweenSettle);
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
      bakeCamera();
      reportZoom();
    },
    [animateTo, cancelTween, bakeCamera, reportZoom],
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
  const zoomAboutCenter = useCallback(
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

  // Reads the zoom a smooth zoom is headed for, so quick clicks add up.
  const scaleZoom = useCallback(
    (factor: number) => zoomAboutCenter(headingCamera().zoom * factor),
    [zoomAboutCenter, headingCamera],
  );

  const startPointRef = useRef(startPoint);
  startPointRef.current = startPoint;

  // The home camera last applied, so a resize can tell whether the player has moved it since.
  const homeCameraRef = useRef<CameraState | null>(null);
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
    if (compact) {
      moveCamera(getPhoneFitCamera(cameraOptionsRef.current));
      return;
    }
    homeCameraRef.current = getHomeCamera();
    moveCamera(homeCameraRef.current);
  }, [compact, getHomeCamera, moveCamera]);

  const jumpHome = useCallback(() => {
    cancelTween();
    homeCameraRef.current = getHomeCamera();
    cameraRef.current = homeCameraRef.current;
    bakeCamera();
    reportZoom();
  }, [getHomeCamera, cancelTween, bakeCamera, reportZoom]);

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
    homeCameraRef.current = home;
    const current = cameraRef.current;
    if (
      home.x === current.x &&
      home.y === current.y &&
      home.zoom === current.zoom
    )
      return;
    jumpHome();
  }, [compact, activePower, getHomeCamera, jumpHome]);

  useRehomeOnResize({ svgRef, cameraRef, homeCameraRef, jumpHome, compact });

  useEffect(() => {
    // Tell App the starting zoom. Later reports read onZoomChange through its ref, so a new
    // callback is used from the next change on.
    reportedZoomRef.current = null;
    settledZoomRef.current = null;
    reportZoom();
    reportSettledZoomRef.current();
  }, [reportZoom]);

  return {
    cameraRef,
    bakedCameraRef,
    svgRectRef,
    cameraOptionsRef,
    pinchingRef,
    touchPxPerUnit,
    syncCameraDOM,
    bakeCamera,
    scheduleCameraSync,
    reportZoom,
    clientToViewBox,
    zoomAboutCenter,
    scaleZoom,
    moveCamera,
    zoomLimit,
    resetCamera,
  };
}
