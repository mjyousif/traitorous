// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fakeAnimationFrames,
  makeMapSvg,
  readTransform,
} from '../../../test/mapDom';
import { CAMERA_TWEEN_MS } from '../../../utils/cameraTween';
import {
  DEFAULT_CAMERA,
  MAP_CENTER_X,
  MAP_CENTER_Y,
  zoomAtPoint,
} from '../../../utils/mapCameraHelpers';
import { type UseMapCameraOptions, useMapCamera } from './useMapCamera';

/** Smooth zoom (#678): the zoom and Fit Map buttons ease between cameras. */
function setup(smoothZoom = true) {
  const box = makeMapSvg();
  const onZoomChange = vi.fn();
  const props: UseMapCameraOptions = {
    svgRef: box.svgRef,
    cameraGroupRef: box.cameraGroupRef,
    compact: false,
    activePower: 'FRANCE',
    startPoint: null,
    onZoomChange,
    onCameraSync: vi.fn(),
    smoothZoom,
  };
  const hook = renderHook(() => useMapCamera(props));
  onZoomChange.mockClear();
  return { ...box, ...hook, onZoomChange };
}

const centre = { x: MAP_CENTER_X, y: MAP_CENTER_Y };
const frames = (n: number) => act(() => vi.advanceTimersByTime(17 * n));
const finish = () => frames(Math.ceil(CAMERA_TWEEN_MS / 17) + 2);

function mockReducedMotion(reduce: boolean) {
  vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: reduce }));
}

beforeEach(() => {
  fakeAnimationFrames();
  mockReducedMotion(false);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('useMapCamera smooth zoom', () => {
  it('eases to the zoom, then reports it once when it settles', () => {
    const { result, group, onZoomChange } = setup();
    const target = zoomAtPoint(DEFAULT_CAMERA, centre, 1.4);

    act(() => result.current.scaleZoom(1.4));
    // Nothing jumps on the click itself.
    expect(result.current.cameraRef.current).toEqual(DEFAULT_CAMERA);

    frames(3);
    const mid = readTransform(group);
    expect(mid?.zoom).toBeGreaterThan(1);
    expect(mid?.zoom).toBeLessThan(1.4);
    expect(onZoomChange).not.toHaveBeenCalled();

    finish();
    expect(result.current.cameraRef.current).toEqual(target);
    expect(onZoomChange).toHaveBeenCalledExactlyOnceWith(140);
  });

  it('adds quick clicks up from where the zoom is headed', () => {
    const { result } = setup();
    act(() => result.current.scaleZoom(1.4));
    frames(2);
    act(() => result.current.scaleZoom(1.4));
    finish();
    expect(result.current.cameraRef.current.zoom).toBeCloseTo(1.96);
  });

  it('eases Fit Map home too', () => {
    const { result } = setup();
    act(() => result.current.scaleZoom(1.4));
    finish();
    act(() => result.current.resetCamera());
    frames(2);
    expect(result.current.cameraRef.current).not.toEqual(DEFAULT_CAMERA);
    finish();
    expect(result.current.cameraRef.current).toEqual(DEFAULT_CAMERA);
  });

  it("stops where it is when the player's own gesture moves the camera", () => {
    const { result } = setup();
    act(() => result.current.scaleZoom(1.8));
    frames(2);
    const dragged = { ...result.current.cameraRef.current, x: 42 };
    result.current.cameraRef.current = dragged;
    finish();
    expect(result.current.cameraRef.current).toBe(dragged);
  });

  it('jumps when smooth zoom is off', () => {
    const { result, onZoomChange } = setup(false);
    act(() => result.current.scaleZoom(1.4));
    expect(result.current.cameraRef.current).toEqual(
      zoomAtPoint(DEFAULT_CAMERA, centre, 1.4),
    );
    expect(onZoomChange).toHaveBeenCalledExactlyOnceWith(140);
  });

  it('jumps while the system asks for reduced motion', () => {
    mockReducedMotion(true);
    const { result } = setup();
    act(() => result.current.scaleZoom(1.5));
    expect(result.current.cameraRef.current.zoom).toBe(1.5);
  });
});
