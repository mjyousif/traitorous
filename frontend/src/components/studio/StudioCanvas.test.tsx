// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAegeanStarterDraft } from '../../utils/studio/studioTemplates';
import { buildStudioPreviewPack } from './hooks/studioPreviewPack';
import { StudioCanvas, type StudioCanvasProps } from './StudioCanvas';

afterEach(cleanup);

function renderCanvas(overrides: Partial<StudioCanvasProps> = {}) {
  const draft = createAegeanStarterDraft();
  const props: StudioCanvasProps = {
    draft,
    liveMapPack: buildStudioPreviewPack(draft, {}),
    stage: 'nodes',
    tool: 'select',
    vertexEditMode: false,
    selectedProvinceId: null,
    layers: {
      graph: true,
      borders: true,
      art: true,
      markers: true,
      labels: true,
    },
    onToggleLayer: vi.fn(),
    svgRef: { current: null },
    zoom: 1,
    pan: { x: 0, y: 0 },
    edgeSourceId: null,
    pointerSvg: null,
    crossingFlashIds: [],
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
