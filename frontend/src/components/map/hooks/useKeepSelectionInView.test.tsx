// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import type React from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  type CameraBoundsOptions,
  type CameraState,
  COMPACT_MAX_ZOOM,
  getPhoneDefaultCamera,
} from '../../../utils/mapCameraHelpers';
import { type MapCamera, useKeepSelectionInView } from './useMapCamera';

const OPTIONS: CameraBoundsOptions = { maxZoom: COMPACT_MAX_ZOOM };

function makeCameraHarness(initial: CameraState) {
  const cameraRef = { current: initial };
  const syncCameraDOM = vi.fn();
  const camera = {
    cameraRef,
    cameraOptionsRef: { current: OPTIONS },
    syncCameraDOM,
  } as unknown as MapCamera;

  const svgEl = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  vi.spyOn(svgEl, 'getBoundingClientRect').mockReturnValue({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: 390,
    bottom: 600,
    width: 390,
    height: 600,
    toJSON: () => ({}),
  });
  const containerEl = document.createElement('div');
  containerEl.style.setProperty('--docked-bar-h', '180');

  return {
    camera,
    cameraRef,
    syncCameraDOM,
    svgRef: { current: svgEl } as React.RefObject<SVGSVGElement | null>,
    containerRef: {
      current: containerEl,
    } as React.RefObject<HTMLDivElement | null>,
  };
}

describe('useKeepSelectionInView (#778)', () => {
  const initialCamera = getPhoneDefaultCamera(
    390,
    600,
    { x: 560, y: 760 },
    OPTIONS,
  );
  // Low on the board (Marseilles-ish), hidden behind the 180px docked bar.
  const bottomPoint = { x: 560, y: 1200 };
  const middlePoint = { x: 560, y: 760 };

  it('auto-pans when a bottom unit is selected and restores the prior camera when cleared', () => {
    const { camera, cameraRef, syncCameraDOM, svgRef, containerRef } =
      makeCameraHarness(initialCamera);

    const { rerender } = renderHook(
      ({
        compact = true,
        anchor,
        selectedUnitId,
      }: {
        compact?: boolean;
        anchor: { x: number; y: number } | null;
        selectedUnitId: string | null;
      }) =>
        useKeepSelectionInView(camera, {
          svgRef,
          containerRef,
          compact,
          anchor,
          selectedUnitId,
          selectedBuildProv: null,
        }),
      {
        initialProps: {
          anchor: null as { x: number; y: number } | null,
          selectedUnitId: null as string | null,
        },
      },
    );

    expect(cameraRef.current).toBe(initialCamera);
    expect(syncCameraDOM).not.toHaveBeenCalled();

    rerender({ anchor: bottomPoint, selectedUnitId: 'FRA_A_MAR' });
    const panned = cameraRef.current;
    expect(panned.y).toBeLessThan(initialCamera.y);
    expect(syncCameraDOM).toHaveBeenCalledTimes(1);

    rerender({ anchor: null, selectedUnitId: null });
    expect(cameraRef.current).toBe(initialCamera);
    expect(syncCameraDOM).toHaveBeenCalledTimes(2);
  });

  it('respects a manual pan or zoom while the bar is open and does not snap back on cancel', () => {
    const { camera, cameraRef, syncCameraDOM, svgRef, containerRef } =
      makeCameraHarness(initialCamera);

    const { rerender } = renderHook(
      ({
        anchor,
        selectedUnitId,
      }: {
        anchor: { x: number; y: number } | null;
        selectedUnitId: string | null;
      }) =>
        useKeepSelectionInView(camera, {
          svgRef,
          containerRef,
          compact: true,
          anchor,
          selectedUnitId,
          selectedBuildProv: null,
        }),
      {
        initialProps: {
          anchor: null as { x: number; y: number } | null,
          selectedUnitId: null as string | null,
        },
      },
    );

    rerender({ anchor: bottomPoint, selectedUnitId: 'FRA_A_MAR' });
    expect(cameraRef.current).not.toBe(initialCamera);

    // Simulate user manually panning/zooming while the bar is open.
    const userCamera: CameraState = { x: 42, y: -15, zoom: 2.2 };
    cameraRef.current = userCamera;
    syncCameraDOM.mockClear();

    rerender({ anchor: null, selectedUnitId: null });
    expect(cameraRef.current).toBe(userCamera);
    expect(syncCameraDOM).not.toHaveBeenCalled();
  });

  it('restores the original pre-selection camera when switching units before cancelling', () => {
    const { camera, cameraRef, syncCameraDOM, svgRef, containerRef } =
      makeCameraHarness(initialCamera);

    const { rerender } = renderHook(
      ({
        anchor,
        selectedUnitId,
      }: {
        anchor: { x: number; y: number } | null;
        selectedUnitId: string | null;
      }) =>
        useKeepSelectionInView(camera, {
          svgRef,
          containerRef,
          compact: true,
          anchor,
          selectedUnitId,
          selectedBuildProv: null,
        }),
      {
        initialProps: {
          anchor: bottomPoint as { x: number; y: number } | null,
          selectedUnitId: 'FRA_A_MAR' as string | null,
        },
      },
    );

    const afterFirstPan = cameraRef.current;
    expect(afterFirstPan).not.toBe(initialCamera);

    // Switch directly to a unit already in view, then cancel.
    rerender({ anchor: middlePoint, selectedUnitId: 'FRA_A_PAR' });
    expect(cameraRef.current).toBe(afterFirstPan);

    rerender({ anchor: null, selectedUnitId: null });
    expect(cameraRef.current).toBe(initialCamera);
    expect(syncCameraDOM).toHaveBeenCalledTimes(2);
  });

  it('never pans or restores in desktop mode (compact: false)', () => {
    const { camera, cameraRef, syncCameraDOM, svgRef, containerRef } =
      makeCameraHarness(initialCamera);

    const { rerender } = renderHook(
      ({
        anchor,
        selectedUnitId,
      }: {
        anchor: { x: number; y: number } | null;
        selectedUnitId: string | null;
      }) =>
        useKeepSelectionInView(camera, {
          svgRef,
          containerRef,
          compact: false,
          anchor,
          selectedUnitId,
          selectedBuildProv: null,
        }),
      {
        initialProps: {
          anchor: bottomPoint as { x: number; y: number } | null,
          selectedUnitId: 'FRA_A_MAR' as string | null,
        },
      },
    );

    expect(cameraRef.current).toBe(initialCamera);
    rerender({ anchor: null, selectedUnitId: null });
    expect(cameraRef.current).toBe(initialCamera);
    expect(syncCameraDOM).not.toHaveBeenCalled();
  });
});
