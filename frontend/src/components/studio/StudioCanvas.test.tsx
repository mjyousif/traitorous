// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeAegeanDraft } from '../../test/studioDraftFixtures';
import { buildStudioPreviewPack } from './hooks/studioPreviewPack';
import { StudioCanvas, type StudioCanvasProps } from './StudioCanvas';

afterEach(cleanup);

function renderCanvas(overrides: Partial<StudioCanvasProps> = {}) {
  const draft = makeAegeanDraft();
  const props: StudioCanvasProps = {
    draft,
    liveMapPack: buildStudioPreviewPack(draft),
    stage: 'provinces',
    tool: 'select',
    selectedProvinceId: null,
    layers: {
      graph: true,
      borders: true,
      art: true,
      markers: true,
      labels: true,
    },
    onToggleLayer: vi.fn(),
    svgRef: createRef<SVGSVGElement>(),
    zoom: 1,
    pan: { x: 0, y: 0 },
    edgeSourceId: null,
    pointerSvg: null,
    onSetDrag: vi.fn(),
    onZoomBy: vi.fn(),
    onFitView: vi.fn(),
    onSvgPointerDown: vi.fn(),
    onNodePointerDown: vi.fn((_id, e) => e.stopPropagation()),
    onSvgPointerMove: vi.fn(),
    onSvgPointerUp: vi.fn(),
    ...overrides,
  };
  render(<StudioCanvas {...props} />);
  return { props, svg: screen.getByTestId('studio-canvas-svg') };
}

describe('StudioCanvas pointer drags', () => {
  it('captures the pointer even when a node takes the press', () => {
    const { props, svg } = renderCanvas();
    svg.setPointerCapture = vi.fn();
    const id = Object.keys(props.draft.nodes.provinces)[0];
    fireEvent.pointerDown(screen.getByTestId(`studio-node-${id}`));
    expect(props.onNodePointerDown).toHaveBeenCalled();
    expect(svg.setPointerCapture).toHaveBeenCalled();
  });

  it('ends the drag on pointercancel', () => {
    const { props, svg } = renderCanvas();
    fireEvent.pointerCancel(svg);
    expect(props.onSvgPointerUp).toHaveBeenCalled();
  });
});

describe('StudioCanvas labels', () => {
  it('renders automatic two-line wraps in the preview', () => {
    const draft = makeAegeanDraft();
    draft.nodes.provinces.ATH.name = 'Alpha Beta';
    draft.style.provinces.ATH.name!.wrap = { after: 1, leading: 12 };
    const { svg } = renderCanvas({ draft });
    const lines = [...svg.querySelectorAll('text tspan')];

    expect(lines.map((line) => line.textContent)).toEqual(['Alpha', 'Beta']);
    expect(lines.map((line) => line.getAttribute('dy'))).toEqual(['-6', '12']);
  });
});

describe('StudioCanvas wheel zoom', () => {
  const wheel = (svg: Element, init: WheelEventInit) => {
    const event = new WheelEvent('wheel', {
      bubbles: true,
      cancelable: true,
      ...init,
    });
    svg.dispatchEvent(event);
    return event;
  };

  it('ignores a sideways swipe without scrolling the page', () => {
    const { props, svg } = renderCanvas();
    const event = wheel(svg, { deltaX: 30, deltaY: 0 });
    expect(props.onZoomBy).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(true);
  });

  it('steps by the size of the delta, at most one notch', () => {
    const { props, svg } = renderCanvas();
    wheel(svg, { deltaY: 100 });
    wheel(svg, { deltaY: -10 });
    wheel(svg, { deltaY: -900 });
    const steps = vi.mocked(props.onZoomBy).mock.calls.map(([d]) => d);
    expect(steps[0]).toBeCloseTo(-0.15);
    expect(steps[1]).toBeCloseTo(0.015);
    expect(steps[2]).toBeCloseTo(0.15);
  });
});
