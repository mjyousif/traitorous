// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fakeAnimationFrames,
  makeMapSvg,
  nextFrame,
  PHONE_BOX,
  readTransform,
} from '../../../test/mapDom';
import type { Power } from '../../../types/diplomacy';
import {
  COMPACT_MAX_ZOOM,
  DEFAULT_CAMERA,
  elementPointToViewBox,
  getPhoneDefaultCamera,
  getViewportFit,
  getWideHomeCamera,
  MAP_CENTER_X,
  MAP_CENTER_Y,
  MAP_VIEWBOX_HEIGHT,
  MAP_VIEWBOX_WIDTH,
  MAX_ZOOM,
  WIDE_CAMERA_OPTIONS,
  zoomAtPoint,
} from '../../../utils/mapCameraHelpers';
import { SETTLE_BAKE_MS } from './useCameraStage';
import {
  type UseMapCameraOptions,
  useKeepSelectionInView,
  useMapCamera,
} from './useMapCamera';
import { REHOME_SETTLE_MS } from './useRehomeOnResize';

const PARIS = { x: 560, y: 760 };
const MOSCOW = { x: 1210, y: 330 };

function setup(
  overrides: Partial<UseMapCameraOptions> = {},
  box = makeMapSvg(),
) {
  const onZoomChange = vi.fn();
  const onCameraSync = vi.fn();
  const initialProps: UseMapCameraOptions = {
    svgRef: box.svgRef,
    cameraGroupRef: box.cameraGroupRef,
    compact: false,
    activePower: 'FRANCE',
    startPoint: PARIS,
    onZoomChange,
    onCameraSync,
    ...overrides,
  };
  const hook = renderHook((props: UseMapCameraOptions) => useMapCamera(props), {
    initialProps,
  });
  return { ...box, ...hook, onZoomChange, onCameraSync, initialProps };
}

beforeEach(() => {
  fakeAnimationFrames();
});

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('useMapCamera', () => {
  it('starts on the default camera, untouched, and tells App its zoom', () => {
    const { result, group, onZoomChange } = setup();
    expect(result.current.cameraRef.current).toEqual(DEFAULT_CAMERA);
    // The wide layout's first render already draws DEFAULT_CAMERA, so nothing is rewritten.
    expect(readTransform(group)).toBeNull();
    expect(onZoomChange).toHaveBeenCalledExactlyOnceWith(100);
  });

  it('zooms about the middle of the view and reports each new figure once', () => {
    const { result, group, onZoomChange, onCameraSync } = setup();
    onZoomChange.mockClear();

    act(() => result.current.scaleZoom(1.2));
    const expected = zoomAtPoint(
      DEFAULT_CAMERA,
      { x: MAP_CENTER_X, y: MAP_CENTER_Y },
      1.2,
    );
    expect(readTransform(group)).toEqual(expected);
    expect(onZoomChange).toHaveBeenCalledExactlyOnceWith(120);
    // The floating menu is placed in screen space, so it follows every camera write.
    expect(onCameraSync).toHaveBeenCalledTimes(1);

    act(() => result.current.scaleZoom(1.002));
    expect(onZoomChange).toHaveBeenCalledTimes(1);
  });

  it('caps the zoom, higher on a phone', () => {
    const wide = setup();
    act(() => wide.result.current.scaleZoom(20));
    expect(wide.result.current.cameraRef.current.zoom).toBe(MAX_ZOOM);

    const phone = setup({ compact: true }, makeMapSvg(PHONE_BOX));
    act(() => phone.result.current.scaleZoom(20));
    expect(phone.result.current.cameraRef.current.zoom).toBe(COMPACT_MAX_ZOOM);
  });

  it('zooms toward the cursor on the wheel and draws once per frame', () => {
    const { result, svg, group, onZoomChange } = setup();
    onZoomChange.mockClear();
    const wheel = (deltaY: number) => {
      const e = new WheelEvent('wheel', {
        deltaY,
        clientX: 310,
        clientY: 420,
        cancelable: true,
      });
      svg.dispatchEvent(e);
      return e;
    };

    expect(wheel(-200).defaultPrevented).toBe(true);
    wheel(-200);
    // Nothing is drawn until the frame, and then once.
    expect(readTransform(group)).toBeNull();
    act(nextFrame);

    const cursor = elementPointToViewBox({ x: 300, y: 400 }, 980, 860);
    // A mouse notch (a whole 200px) zooms, unrounded, so small steps are never lost.
    const once = zoomAtPoint(
      DEFAULT_CAMERA,
      cursor,
      DEFAULT_CAMERA.zoom * Math.exp(0.28),
    );
    const twice = zoomAtPoint(once, cursor, once.zoom * Math.exp(0.28));
    const near = (c: { x: number; y: number; zoom: number } | null) => ({
      x: c?.x.toFixed(6),
      y: c?.y.toFixed(6),
      zoom: c?.zoom.toFixed(9),
    });
    expect(near(readTransform(group))).toEqual(near(twice));
    expect(onZoomChange).toHaveBeenCalledExactlyOnceWith(
      Math.round(twice.zoom * 100),
    );
    expect(near(result.current.cameraRef.current)).toEqual(near(twice));
  });

  it('adds up a trackpad pinch made of many tiny steps', () => {
    const { result, svg } = setup();
    const pinch = (deltaY: number) =>
      svg.dispatchEvent(
        new WheelEvent('wheel', {
          deltaY,
          ctrlKey: true,
          clientX: 310,
          clientY: 420,
          cancelable: true,
        }),
      );
    const zooms: number[] = [];
    for (let i = 0; i < 20; i += 1) {
      pinch(-2);
      zooms.push(result.current.cameraRef.current.zoom);
    }
    for (let i = 1; i < zooms.length; i += 1) {
      expect(zooms[i]).toBeGreaterThan(zooms[i - 1]);
    }
    expect(zooms.at(-1)).toBeCloseTo(DEFAULT_CAMERA.zoom * Math.exp(0.4), 6);
  });

  it('pans on a two-finger trackpad scroll instead of zooming', () => {
    const { result, svg } = setup();
    // Zoomed in, there is room to pan.
    act(() => result.current.zoomAboutCentre(2));
    const before = { ...result.current.cameraRef.current };
    svg.dispatchEvent(
      new WheelEvent('wheel', {
        deltaX: 12.5,
        deltaY: 8.25,
        clientX: 310,
        clientY: 420,
        cancelable: true,
      }),
    );
    const after = result.current.cameraRef.current;
    expect(after.zoom).toBe(before.zoom);
    expect(after.x).toBeLessThan(before.x);
    expect(after.y).toBeLessThan(before.y);
  });

  it('zooms on a Safari pinch gesture', () => {
    const { result, svg } = setup();
    const gesture = (type: string, scale: number) => {
      const e = new Event(type, { cancelable: true });
      Object.assign(e, { scale, clientX: 310, clientY: 420 });
      svg.dispatchEvent(e);
      return e;
    };
    expect(gesture('gesturestart', 1).defaultPrevented).toBe(true);
    gesture('gesturechange', 1.2);
    gesture('gesturechange', 1.5);
    gesture('gestureend', 1.5);
    expect(result.current.cameraRef.current.zoom).toBeCloseTo(
      DEFAULT_CAMERA.zoom * 1.5,
      6,
    );
  });

  it('cancels an in-progress smooth zoom tween on wheel or Safari gesture', () => {
    const { result, svg } = setup({ smoothZoom: true });
    act(() => result.current.scaleZoom(2));
    // First frame moves partway toward 2.0 while the tween is active.
    act(nextFrame);
    const partway = result.current.cameraRef.current.zoom;
    expect(partway).toBeGreaterThan(DEFAULT_CAMERA.zoom);
    expect(partway).toBeLessThan(2);

    svg.dispatchEvent(
      new WheelEvent('wheel', {
        deltaY: -2,
        ctrlKey: true,
        clientX: 310,
        clientY: 420,
        cancelable: true,
      }),
    );
    const afterPinch = result.current.cameraRef.current.zoom;
    expect(afterPinch).toBeCloseTo(partway * Math.exp(0.02), 6);
    // Advancing frames must not resume the cancelled tween.
    act(() => {
      for (let i = 0; i < 10; i += 1) nextFrame();
    });
    expect(result.current.cameraRef.current.zoom).toBeCloseTo(afterPinch, 6);
  });

  it('holds the zoom report while a pinch is in progress', () => {
    const { result, onZoomChange } = setup();
    onZoomChange.mockClear();
    result.current.pinchingRef.current = true;
    act(() => {
      result.current.cameraRef.current = { ...DEFAULT_CAMERA, zoom: 2 };
      result.current.scheduleCameraSync();
    });
    act(nextFrame);
    expect(onZoomChange).not.toHaveBeenCalled();

    result.current.pinchingRef.current = false;
    act(() => result.current.reportZoom());
    expect(onZoomChange).toHaveBeenCalledExactlyOnceWith(200);
  });

  it('turns client coordinates into board coordinates across the letterbox', () => {
    const { result } = setup();
    expect(result.current.clientToViewBox({ x: 510, y: 450 })).toEqual(
      elementPointToViewBox({ x: 500, y: 430 }, 980, 860),
    );
  });

  it('goes home to the default camera on a wide screen', () => {
    const { result } = setup();
    act(() => result.current.scaleZoom(1.6));
    act(() => result.current.resetCamera());
    expect(result.current.cameraRef.current).toEqual(DEFAULT_CAMERA);
  });

  it('frames the board between the floating sidebars, and stays put when one collapses', () => {
    const box = makeMapSvg();
    box.svg.style.setProperty('--map-inset-left', '200px');
    box.svg.style.setProperty('--map-inset-right', '44px');
    const { result, rerender, initialProps } = setup({}, box);
    const home = getWideHomeCamera(980, 860, 200, 44, WIDE_CAMERA_OPTIONS);
    expect(result.current.cameraRef.current).toEqual(home);

    // Collapsing the left sidebar only uncovers more map: the camera doesn't move.
    box.svg.style.setProperty('--map-inset-left', '44px');
    rerender({ ...initialProps });
    expect(result.current.cameraRef.current).toEqual(home);
  });

  const resizeTo = (svg: SVGSVGElement, width: number, height: number) => {
    svg.getBoundingClientRect = () =>
      ({ left: 0, top: 0, x: 0, y: 0, width, height }) as DOMRect;
    act(() => {
      window.dispatchEvent(new Event('resize'));
      vi.advanceTimersByTime(REHOME_SETTLE_MS);
    });
  };

  it('frames the board again when the window is resized or the phone rotated (#975)', () => {
    const box = makeMapSvg();
    box.svg.style.setProperty('--map-inset-right', '300px');
    const wide = setup({}, box);
    resizeTo(box.svg, 700, 640);
    expect(wide.result.current.cameraRef.current).toEqual(
      getWideHomeCamera(700, 640, 0, 300, WIDE_CAMERA_OPTIONS),
    );

    const phone = makeMapSvg({ left: 0, top: 48, width: 844, height: 300 });
    const { result } = setup({ compact: true }, phone);
    resizeTo(phone.svg, PHONE_BOX.width, PHONE_BOX.height);
    expect(result.current.cameraRef.current).toEqual(
      getPhoneDefaultCamera(PHONE_BOX.width, PHONE_BOX.height, PARIS, {
        maxZoom: COMPACT_MAX_ZOOM,
      }),
    );
  });

  it('leaves the phone board alone when only its height changes, as when the sheet is raised', () => {
    const { result, svg } = setup({ compact: true }, makeMapSvg(PHONE_BOX));
    const home = result.current.cameraRef.current;
    resizeTo(svg, PHONE_BOX.width, PHONE_BOX.height - 120);
    expect(result.current.cameraRef.current).toBe(home);
  });

  it('keeps a view the player chose through a resize, until Fit Map', () => {
    const { result, svg } = setup();
    act(() => result.current.scaleZoom(1.5));
    const chosen = result.current.cameraRef.current;
    resizeTo(svg, 700, 640);
    expect(result.current.cameraRef.current).toBe(chosen);

    svg.style.setProperty('--map-inset-right', '300px');
    act(() => result.current.resetCamera());
    resizeTo(svg, 800, 640);
    expect(result.current.cameraRef.current).toEqual(
      getWideHomeCamera(800, 640, 0, 300, WIDE_CAMERA_OPTIONS),
    );
  });

  it('says when the zoom is at either end of its range (#981)', () => {
    const { result } = setup();
    expect(result.current.zoomLimit).toBeNull();
    act(() => result.current.scaleZoom(20));
    expect(result.current.zoomLimit).toBe('max');
    act(() => result.current.scaleZoom(1 / 1.5));
    expect(result.current.zoomLimit).toBeNull();
    act(() => result.current.scaleZoom(1 / 20));
    expect(result.current.zoomLimit).toBe('min');
  });

  it("starts a phone around the player's own units, and follows a change of power", () => {
    const { result, group, rerender, initialProps } = setup(
      {},
      makeMapSvg(PHONE_BOX),
    );
    const phoneHome = (centre: typeof PARIS) =>
      getPhoneDefaultCamera(PHONE_BOX.width, PHONE_BOX.height, centre, {
        maxZoom: COMPACT_MAX_ZOOM,
      });

    rerender({ ...initialProps, compact: true });
    expect(readTransform(group)).toEqual(phoneHome(PARIS));

    rerender({
      ...initialProps,
      compact: true,
      activePower: 'RUSSIA' as Power,
      startPoint: MOSCOW,
    });
    expect(result.current.cameraRef.current).toEqual(phoneHome(MOSCOW));

    // Back on a wide screen, the camera goes back to the default.
    rerender({ ...initialProps });
    expect(result.current.cameraRef.current).toEqual(DEFAULT_CAMERA);
  });

  it('fits the whole board on a phone when Fit is tapped, not just the height (#731)', () => {
    const { result, rerender, initialProps } = setup({}, makeMapSvg(PHONE_BOX));
    rerender({ ...initialProps, compact: true });
    act(() => result.current.scaleZoom(1.5));
    act(() => result.current.resetCamera());
    const cam = result.current.cameraRef.current;
    const { scale, offsetX, offsetY } = getViewportFit(
      PHONE_BOX.width,
      PHONE_BOX.height,
    );
    // Every corner of the board lands inside the map element.
    for (const [bx, by] of [
      [0, 0],
      [MAP_VIEWBOX_WIDTH, MAP_VIEWBOX_HEIGHT],
    ]) {
      const sx =
        offsetX +
        (MAP_CENTER_X + (bx - MAP_CENTER_X) * cam.zoom + cam.x) * scale;
      const sy =
        offsetY +
        (MAP_CENTER_Y + (by - MAP_CENTER_Y) * cam.zoom + cam.y) * scale;
      expect(sx).toBeGreaterThanOrEqual(-0.5);
      expect(sx).toBeLessThanOrEqual(PHONE_BOX.width + 0.5);
      expect(sy).toBeGreaterThanOrEqual(-0.5);
      expect(sy).toBeLessThanOrEqual(PHONE_BOX.height + 0.5);
    }
  });

  it("doesn't move the camera when the phone re-renders for the same power", () => {
    const { result, rerender, initialProps } = setup(
      { compact: true },
      makeMapSvg(PHONE_BOX),
    );
    act(() => result.current.scaleZoom(1.5));
    const zoomed = result.current.cameraRef.current;
    rerender({ ...initialProps, compact: true, startPoint: MOSCOW });
    expect(result.current.cameraRef.current).toBe(zoomed);
  });

  it("sizes a phone's tap targets once the zoom has settled", () => {
    const { result } = setup({ compact: true }, makeMapSvg(PHONE_BOX));
    const scale = getViewportFit(PHONE_BOX.width, PHONE_BOX.height).scale;
    act(() => vi.advanceTimersByTime(150));
    const settled = result.current.touchPxPerUnit;
    expect(settled).toBeCloseTo(scale * result.current.cameraRef.current.zoom);

    act(() => result.current.scaleZoom(2));
    act(() => vi.advanceTimersByTime(149));
    expect(result.current.touchPxPerUnit).toBe(settled);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current.touchPxPerUnit).toBeCloseTo(
      scale * result.current.cameraRef.current.zoom,
    );
  });

  it('leaves tap targets alone on a wide screen', () => {
    const { result } = setup();
    act(() => result.current.scaleZoom(2));
    act(() => vi.advanceTimersByTime(1000));
    expect(result.current.touchPxPerUnit).toBe(0);
  });
});

describe('useKeepSelectionInView', () => {
  interface Props {
    compact: boolean;
    anchor: { x: number; y: number } | null;
    selectedUnitId: string | null;
  }

  function setupSelection(barHeight: number) {
    const box = makeMapSvg(PHONE_BOX);
    const container = document.createElement('div');
    container.style.setProperty('--docked-bar-h', `${barHeight}px`);
    const containerRef = { current: container as HTMLDivElement | null };
    const hook = renderHook(
      ({ compact, anchor, selectedUnitId }: Props) => {
        const camera = useMapCamera({
          svgRef: box.svgRef,
          cameraGroupRef: box.cameraGroupRef,
          compact,
          activePower: 'FRANCE',
          startPoint: PARIS,
          onCameraSync: () => {},
        });
        useKeepSelectionInView(camera, {
          svgRef: box.svgRef,
          containerRef,
          compact,
          anchor,
          selectedUnitId,
          selectedBuildProv: null,
        });
        return camera;
      },
      {
        initialProps: {
          compact: true,
          anchor: null,
          selectedUnitId: null,
        } as Props,
      },
    );
    return { ...box, ...hook };
  }

  /** Where a board point lands on the phone's map, in pixels from its top-left corner. */
  function onScreen(
    camera: { x: number; y: number; zoom: number },
    pt: { x: number; y: number },
  ) {
    const { scale, offsetX, offsetY } = getViewportFit(
      PHONE_BOX.width,
      PHONE_BOX.height,
    );
    return {
      x:
        offsetX +
        (MAP_CENTER_X + (pt.x - MAP_CENTER_X) * camera.zoom + camera.x) * scale,
      y:
        offsetY +
        (MAP_CENTER_Y + (pt.y - MAP_CENTER_Y) * camera.zoom + camera.y) * scale,
    };
  }

  it('pans a unit selected off screen into the part of the map the docked bar leaves free', () => {
    const { result, rerender } = setupSelection(120);
    const before = result.current.cameraRef.current;
    expect(onScreen(before, MOSCOW).x).toBeGreaterThan(PHONE_BOX.width);

    rerender({ compact: true, anchor: MOSCOW, selectedUnitId: 'RUS_A_MOS' });
    const pt = onScreen(result.current.cameraRef.current, MOSCOW);
    expect(pt.x).toBeGreaterThanOrEqual(80);
    expect(pt.x).toBeLessThanOrEqual(PHONE_BOX.width - 80);
    expect(pt.y).toBeGreaterThanOrEqual(80);
    expect(pt.y).toBeLessThanOrEqual(PHONE_BOX.height - 120 - 80);
  });

  it('lifts a unit hidden behind the docked bar clear of it', () => {
    const { result, rerender } = setupSelection(120);
    const camera = result.current.cameraRef.current;
    // The board point 90px above the phone map's bottom edge: under the 120px bar, though
    // inside the margin of a map with no bar at all.
    const { scale, offsetX, offsetY } = getViewportFit(
      PHONE_BOX.width,
      PHONE_BOX.height,
    );
    const toBoard = (
      screen: number,
      offset: number,
      centre: number,
      pan: number,
    ) => ((screen - offset) / scale - pan - centre) / camera.zoom + centre;
    const hidden = {
      x: toBoard(PHONE_BOX.width / 2, offsetX, MAP_CENTER_X, camera.x),
      y: toBoard(PHONE_BOX.height - 90, offsetY, MAP_CENTER_Y, camera.y),
    };

    rerender({ compact: true, anchor: hidden, selectedUnitId: 'FRA_F_BRE' });
    // Toward the middle of the free map, as far as the camera's bounds allow.
    const pt = onScreen(result.current.cameraRef.current, hidden);
    expect(pt.y).toBeLessThanOrEqual(PHONE_BOX.height - 120 - 80);
  });

  it('leaves the camera alone for a unit already in view, and after the player pans away', () => {
    const { result, rerender } = setupSelection(120);
    const home = result.current.cameraRef.current;
    rerender({ compact: true, anchor: PARIS, selectedUnitId: 'FRA_A_PAR' });
    expect(result.current.cameraRef.current).toBe(home);

    // The same selection re-rendered does not pull the camera back.
    const panned = { ...home, x: home.x - 900 };
    result.current.cameraRef.current = panned;
    rerender({ compact: true, anchor: PARIS, selectedUnitId: 'FRA_A_PAR' });
    expect(result.current.cameraRef.current).toBe(panned);
  });

  it('never pans on a wide screen', () => {
    const { result, rerender } = setupSelection(0);
    rerender({ compact: false, anchor: null, selectedUnitId: null });
    const wide = result.current.cameraRef.current;
    rerender({ compact: false, anchor: MOSCOW, selectedUnitId: 'RUS_A_MOS' });
    expect(result.current.cameraRef.current).toBe(wide);
  });

  it('applies live GPU delta on cameraStageRef during wheel zoom, then bakes into <g> once settled', () => {
    const stage = document.createElement('div');
    const cameraStageRef = { current: stage as HTMLElement | null };
    const { result, svg, group } = setup({ cameraStageRef });

    svg.dispatchEvent(
      new WheelEvent('wheel', {
        deltaY: -200,
        clientX: 310,
        clientY: 420,
        cancelable: true,
      }),
    );
    act(nextFrame);

    // During motion, <g> stays untouched while the outer stage carries the GPU delta.
    expect(readTransform(group)).toBeNull();
    expect(stage.style.transform).toContain('translate3d(');
    expect(stage.style.transform).not.toBe('translate3d(0px, 0px, 0) scale(1)');

    // Once settled, the transform bakes into <g> and the stage resets to identity.
    act(() => {
      vi.advanceTimersByTime(SETTLE_BAKE_MS);
    });
    expect(readTransform(group)).toEqual(result.current.cameraRef.current);
    expect(stage.style.transform).toBe('translate3d(0px, 0px, 0px) scale(1)');
  });

  it('keeps <g> unbaked during pan at zoom <= 1 so WebKit does zero SVG repaints', () => {
    const stage = document.createElement('div');
    const cameraStageRef = { current: stage as HTMLElement | null };
    const { svg, group } = setup({ cameraStageRef });

    svg.dispatchEvent(
      new WheelEvent('wheel', {
        deltaX: 24,
        deltaY: 12,
        clientX: 310,
        clientY: 420,
        cancelable: true,
      }),
    );
    act(nextFrame);
    act(() => {
      vi.advanceTimersByTime(SETTLE_BAKE_MS * 2);
    });

    // At zoom <= 1, `<g>` stays untouched at DEFAULT_CAMERA and the GPU stage holds the pan.
    expect(readTransform(group)).toBeNull();
    expect(stage.style.transform).toContain('translate3d(');
    expect(stage.style.transform).not.toBe(
      'translate3d(0px, 0px, 0px) scale(1)',
    );
  });
});
