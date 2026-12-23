import type React from 'react';
import { useEffect, useRef } from 'react';
import type { Point } from '../../../types/mapPack';
import {
  type CameraState,
  keepPointInView,
} from '../../../utils/mapCameraHelpers';
import type { MapCamera } from './useMapCamera';

/** On a phone, a selected unit is kept at least this far (px) from the edges of the uncovered map. */
const SELECTION_VIEW_MARGIN = 80;

export interface KeepSelectionInViewOptions {
  svgRef: React.RefObject<HTMLElement | SVGElement | null>;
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
  const { cameraRef, cameraOptionsRef, bakeCamera, syncCameraDOM } = camera;
  const commitCamera = bakeCamera ?? syncCameraDOM;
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
        commitCamera();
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
    commitCamera();
  }, [compact, selectedUnitId, selectedBuildProv]);
}
