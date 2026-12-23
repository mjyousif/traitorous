// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GeoJsonFeatureCollection } from '../../../utils/studio/worldCrop/types';
import { WorldCropWorkspace } from './WorldCropWorkspace';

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

  it('crops region, classifies land/sea nodes, toggles SC & impassable, blocks crossing edges, and exports', async () => {
    const user = userEvent.setup();
    const triggerToast = vi.fn();

    const onHandoffToStudio = vi.fn();

    render(
      <WorldCropWorkspace
        triggerToast={triggerToast}
        onHandoffToStudio={onHandoffToStudio}
      />,
    );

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

    // Generate normalized silhouette
    await user.click(screen.getByTestId('world-generate-silhouette-btn'));
    expect(screen.getByTestId('silhouette-author-svg')).toBeInTheDocument();

    const authorSvg = screen.getByTestId('silhouette-author-svg');
    mockSvgRect(authorSvg);

    // Place land node (center of mock polygon inside default med bbox)
    fireEvent.pointerDown(authorSvg, { clientX: 480, clientY: 420, button: 0 });
    const n1 = screen.getByTestId('silhouette-node-N01');
    expect(n1.getAttribute('data-node-type')).toBe('land');

    // Toggle supply center on land node
    await user.click(screen.getByTestId('silhouette-node-sc-checkbox'));
    expect(n1.getAttribute('data-supply-center')).toBe('true');

    // Place sea node (top-left corner outside mock polygon)
    fireEvent.pointerDown(authorSvg, { clientX: 60, clientY: 60, button: 0 });
    const n2 = screen.getByTestId('silhouette-node-N02');
    expect(n2.getAttribute('data-node-type')).toBe('sea');

    // Place two more nodes to form a crossing pair test
    fireEvent.pointerDown(authorSvg, { clientX: 60, clientY: 420, button: 0 });
    fireEvent.pointerDown(authorSvg, { clientX: 480, clientY: 60, button: 0 });
    const n3 = screen.getByTestId('silhouette-node-N03');
    const n4 = screen.getByTestId('silhouette-node-N04');

    // Override N04 manually to impassable
    await user.selectOptions(
      screen.getByTestId('silhouette-node-type-select'),
      'impassable',
    );
    expect(n4.getAttribute('data-node-type')).toBe('impassable');

    // Toggle Voronoi province overlay
    await user.click(screen.getByTestId('silhouette-underlay-voronoi'));
    expect(screen.getByTestId('silhouette-voronoi-layer')).toBeInTheDocument();

    // Draw non-crossing diagonal N01-N02, then attempt crossing diagonal N03-N04
    await user.click(screen.getByTestId('silhouette-tool-draw-edge'));
    fireEvent.pointerDown(n1, { button: 0 });
    fireEvent.pointerDown(n2, { button: 0 });
    expect(authorSvg.querySelectorAll('[data-edge-pair]').length).toBe(1);

    fireEvent.pointerDown(n3, { button: 0 });
    fireEvent.pointerDown(n4, { button: 0 });
    // Crossing edge blocked -> still 1 edge
    expect(authorSvg.querySelectorAll('[data-edge-pair]').length).toBe(1);
    expect(triggerToast).toHaveBeenCalledWith(
      expect.stringContaining('Blocked crossing edge'),
    );

    // Export JSON & SVG triggers cleanly
    const writeText = vi.fn(async (_text: string) => {});
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    await user.click(screen.getByTestId('silhouette-copy-json-btn'));
    expect(writeText).toHaveBeenCalledTimes(1);
    const copied = JSON.parse(writeText.mock.calls[0][0]);
    expect(copied.viewBox).toEqual({ x: 0, y: 0, width: 1200, height: 900 });
    expect(copied.nodes).toHaveLength(4);
    expect(copied.edges).toEqual([['N01', 'N02']]);

    await user.click(screen.getByTestId('silhouette-send-to-studio-btn'));
    expect(onHandoffToStudio).toHaveBeenCalledTimes(1);
    const payload = onHandoffToStudio.mock.calls[0][0];
    expect(payload.nodes).toHaveLength(4);
    expect(payload.edges).toEqual([['N01', 'N02']]);
    expect(payload.silhouette.viewBox).toEqual({
      x: 0,
      y: 0,
      width: 1200,
      height: 900,
    });
  });
});
