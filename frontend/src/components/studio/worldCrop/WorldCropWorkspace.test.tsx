// @vitest-environment jsdom
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GeoJsonFeatureCollection } from '../../../utils/studio/worldCrop/types';
import {
  WorldCropWorkspace,
  type WorldCropWorkspaceProps,
} from './WorldCropWorkspace';

const MOCK_LAND: GeoJsonFeatureCollection = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-5, 35],
            [20, 35],
            [20, 44],
            [-5, 44],
            [-5, 35],
          ],
        ],
      },
    },
  ],
};

const EMPTY_FC: GeoJsonFeatureCollection = {
  type: 'FeatureCollection',
  features: [],
};

function mockSvgRect(svg: Element) {
  vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: 1200,
    bottom: 900,
    width: 1200,
    height: 900,
    toJSON: () => ({}),
  });
}

function Workspace({
  onHandoffToStudio,
}: Pick<WorldCropWorkspaceProps, 'onHandoffToStudio'>) {
  const [phase, setPhase] = useState<'select' | 'author'>('select');
  return (
    <WorldCropWorkspace
      phase={phase}
      onPhaseChange={setPhase}
      onSilhouetteReadyChange={vi.fn()}
      triggerToast={vi.fn()}
      onHandoffToStudio={onHandoffToStudio}
    />
  );
}

describe('WorldCropWorkspace', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request) => {
        const href = String(url);
        const body = href.includes('land') ? MOCK_LAND : EMPTY_FC;
        return new Response(JSON.stringify(body), { status: 200 });
      }),
    );
    vi.stubGlobal('URL', {
      createObjectURL: vi.fn(() => 'blob:mock'),
      revokeObjectURL: vi.fn(),
    });
  });

  it('crops region, classifies land/sea nodes, toggles SC & impassable, supports undo/redo, and hands off nodes', async () => {
    const user = userEvent.setup();
    const onHandoffToStudio = vi.fn();

    render(<Workspace onHandoffToStudio={onHandoffToStudio} />);

    // Wait for Natural Earth vector land to load
    await waitFor(() =>
      expect(
        screen.getByTestId('world-generate-silhouette-btn'),
      ).not.toBeDisabled(),
    );

    // Toggle Select Map Region mode (locks pan)
    await user.click(screen.getByRole('button', { name: 'Select Map Region' }));
    expect(
      screen.getByTestId('world-selector-svg').getAttribute('data-mode'),
    ).toBe('select-region');

    // Uncheck starter kit to test manual blank-canvas node placement
    await user.click(screen.getByTestId('world-use-starter-kit'));

    // Generate normalized silhouette
    await user.click(screen.getByTestId('world-generate-silhouette-btn'));
    const authorSvg = await screen.findByTestId('silhouette-author-svg');
    mockSvgRect(authorSvg);

    // Place land node (center of mock polygon inside default med bbox)
    fireEvent.pointerDown(authorSvg, { clientX: 480, clientY: 420, button: 0 });
    const n1 = screen.getByTestId('silhouette-node-NAA');
    expect(n1.getAttribute('data-node-type')).toBe('land');

    // Toggle supply center on land node
    await user.click(screen.getByTestId('silhouette-node-sc-checkbox'));
    expect(n1.getAttribute('data-supply-center')).toBe('true');

    // Place sea node (top-left corner outside mock polygon)
    fireEvent.pointerDown(authorSvg, { clientX: 60, clientY: 60, button: 0 });
    const n2 = screen.getByTestId('silhouette-node-NAB');
    expect(n2.getAttribute('data-node-type')).toBe('sea');

    // Place two more nodes
    fireEvent.pointerDown(authorSvg, { clientX: 60, clientY: 420, button: 0 });
    fireEvent.pointerDown(authorSvg, { clientX: 480, clientY: 60, button: 0 });
    const n4 = screen.getByTestId('silhouette-node-NAD');

    // Override N04 manually to impassable
    await user.selectOptions(
      screen.getByTestId('silhouette-node-type-select'),
      'impassable',
    );
    expect(n4.getAttribute('data-node-type')).toBe('impassable');

    // Toggle Voronoi province overlay
    await user.click(screen.getByTestId('silhouette-underlay-voronoi'));
    expect(screen.getByTestId('silhouette-voronoi-layer')).toBeInTheDocument();

    // No pre-border edge tools in World Crop
    expect(
      screen.queryByTestId('silhouette-tool-draw-edge'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('silhouette-generate-edges-btn'),
    ).not.toBeInTheDocument();

    // Export JSON & SVG triggers cleanly inside Developer Export disclosure
    await user.click(screen.getByText('Developer Export'));
    const writeText = vi.fn(async (_text: string) => {});
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    await user.click(screen.getByTestId('silhouette-copy-json-btn'));
    expect(writeText).toHaveBeenCalledTimes(1);
    const copied = JSON.parse(writeText.mock.calls[0][0]);
    expect(copied.viewBox).toEqual({ x: 0, y: 0, width: 1200, height: 556 });
    expect(copied.nodes).toHaveLength(4);
    expect(copied.edges).toEqual([]);

    // Undo reverts N04 back from impassable to sea, Redo restores it
    await user.click(screen.getByTestId('silhouette-undo-btn'));
    expect(
      screen.getByTestId('silhouette-node-NAD').getAttribute('data-node-type'),
    ).toBe('sea');
    await user.click(screen.getByTestId('silhouette-redo-btn'));
    expect(
      screen.getByTestId('silhouette-node-NAD').getAttribute('data-node-type'),
    ).toBe('impassable');

    // Live resolution switching in author stage keeps placed nodes intact
    await user.selectOptions(
      screen.getByTestId('world-resolution-select'),
      '10m',
    );
    await waitFor(() =>
      expect(screen.getByTestId('world-resolution-select')).toHaveValue('10m'),
    );
    expect(screen.getByTestId('silhouette-node-NAD')).toBeInTheDocument();

    // Back to World Map offers Return to Current Silhouette without losing nodes
    await user.click(screen.getByTestId('silhouette-back-btn'));
    expect(
      screen.getByTestId('world-return-silhouette-btn'),
    ).toBeInTheDocument();
    await user.click(screen.getByTestId('world-return-silhouette-btn'));
    expect(screen.getByTestId('silhouette-node-NAD')).toBeInTheDocument();

    const send = screen.getByTestId('silhouette-send-to-studio-btn');
    await waitFor(() => expect(send).toBeEnabled());
    await user.click(send);
    expect(onHandoffToStudio).toHaveBeenCalledTimes(1);
    const payload = onHandoffToStudio.mock.calls[0][0];
    expect(payload.nodes).toHaveLength(4);
    expect(payload.crop).toEqual({
      bbox: payload.silhouette.bbox,
      resolution: '10m',
      maxVertices: 3600,
      layers: ['rivers', 'borders', 'admin1'],
    });
    expect(payload.silhouette.viewBox).toEqual({
      x: 0,
      y: 0,
      width: 1200,
      height: 556,
    });
  });

  it('keeps a minus sign typed into each emptied bounding box field', async () => {
    const user = userEvent.setup();
    render(<Workspace onHandoffToStudio={vi.fn()} />);

    for (const label of ['Min Lon', 'Max Lon', 'Min Lat', 'Max Lat']) {
      const box = screen.getByLabelText(label);
      await user.clear(box);
      expect(box).toHaveValue(null);
      await user.type(box, '-12');
      expect(box).toHaveValue(-12);
    }
    expect(screen.getByTestId('world-bbox-readout')).toHaveTextContent(
      '[-12.0, -12.0] → [-12.0, -12.0]',
    );
  });

  it('zooms both crop canvases on vertical wheel only, and never the page', async () => {
    const user = userEvent.setup();
    render(<Workspace onHandoffToStudio={vi.fn()} />);
    const checkWheel = (svg: Element, readout: () => string | null) => {
      const wheel = (init: WheelEventInit) => {
        const event = new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          ...init,
        });
        act(() => {
          svg.dispatchEvent(event);
        });
        expect(event.defaultPrevented).toBe(true);
      };
      wheel({ deltaY: -100 });
      expect(readout()).toBe('115%');
      wheel({ deltaX: 60, deltaY: 0 });
      expect(readout()).toBe('115%');
      wheel({ deltaY: -5, ctrlKey: true });
      expect(readout()).toBe('121%');
    };
    const percent = () => screen.getByText(/^\d+%$/).textContent;

    checkWheel(screen.getByTestId('world-selector-svg'), percent);

    const generate = screen.getByTestId('world-generate-silhouette-btn');
    await waitFor(() => expect(generate).toBeEnabled());
    await user.click(generate);
    checkWheel(await screen.findByTestId('silhouette-author-svg'), percent);
  });
});
