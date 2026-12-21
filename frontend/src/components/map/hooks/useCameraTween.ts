import type React from 'react';
import { useCallback, useEffect, useRef } from 'react';
import {
  CAMERA_TWEEN_MS,
  easeOutCubic,
  tweenCamera,
} from '../../../utils/cameraTween';
import type { CameraState } from '../../../utils/mapCameraHelpers';

const FRAME_MS = 1000 / 60;

export interface CameraTween {
  /** Eases the camera to `target`, replacing any smooth zoom already under way. */
  animateTo: (target: CameraState) => void;
  /** Stops a smooth zoom where it is. */
  cancel: () => void;
  /** Where the smooth zoom under way will end, or null: a further click zooms on from there. */
  targetRef: React.RefObject<CameraState | null>;
}

/**
 * Smooth zoom (#678): writes a camera per animation frame between where it is and the target.
 * Anything else that moves the camera meanwhile (the wheel, a drag, a pinch, keeping a selection
 * in view) puts a new object in `cameraRef`; the next frame sees that and stops, so the player's
 * own gesture always wins.
 */
export function useCameraTween(
  cameraRef: React.RefObject<CameraState>,
  syncCameraDOM: () => void,
  onSettle: () => void,
): CameraTween {
  const frameRef = useRef<number | null>(null);
  const targetRef = useRef<CameraState | null>(null);
  const onSettleRef = useRef(onSettle);
  onSettleRef.current = onSettle;

  const cancel = useCallback(() => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
    targetRef.current = null;
  }, []);

  const animateTo = useCallback(
    (target: CameraState) => {
      cancel();
      const from = cameraRef.current;
      // Timed by the frames' own clock. The first frame already counts as one frame in, so a
      // click moves the map on the very next paint.
      let start: number | null = null;
      let written = from;
      targetRef.current = target;

      const step = (now: number) => {
        frameRef.current = null;
        if (cameraRef.current !== written) {
          // Something else moved the camera: leave it where that put it.
          targetRef.current = null;
          onSettleRef.current();
          return;
        }
        if (start === null) start = now - FRAME_MS;
        const t = Math.min(1, Math.max(0, (now - start) / CAMERA_TWEEN_MS));
        written = t >= 1 ? target : tweenCamera(from, target, easeOutCubic(t));
        cameraRef.current = written;
        syncCameraDOM();
        if (t < 1) {
          frameRef.current = requestAnimationFrame(step);
        } else {
          targetRef.current = null;
          onSettleRef.current();
        }
      };
      frameRef.current = requestAnimationFrame(step);
    },
    [cameraRef, syncCameraDOM, cancel],
  );

  useEffect(() => cancel, [cancel]);

  return { animateTo, cancel, targetRef };
}
