// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GeoJsonFeatureCollection } from '../../utils/studio/worldCrop/types';
import { MapStudioPage } from './MapStudioPage';

const MOCK_LAND: GeoJsonFeatureCollection = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-5, 34],
            [25, 34],
            [25, 45],
            [-5, 45],
            [-5, 34],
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
    bottom: 556,
    width: 1200,
    height: 556,
    toJSON: () => ({}),
  });
}

function clickCanvas(svg: Element, clientX: number, clientY: number) {
  fireEvent.pointerDown(svg, { clientX, clientY, button: 0, pointerId: 1 });
  fireEvent.pointerUp(svg, { clientX, clientY, button: 0, pointerId: 1 });
}

describe('Map Studio Magnetic Border Drawing', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/studio-geo/')) {
          const body = url.includes('land') ? MOCK_LAND : EMPTY_FC;
          return new Response(JSON.stringify(body), { status: 200 });
        }
        return new Response(JSON.stringify({ myMaps: [], templates: [] }), {
          status: 200,
        });
      }),
    );
  });

  it('hands off a 0-node silhouette directly to Provinces and creates provinces when magnetic points connect', async () => {
    const user = userEvent.setup();
    render(
      <MapStudioPage
        authUser={{
          id: 'u_alice',
          user_id: 'u_alice',
          displayName: 'Alice',
          email: null,
        }}
        onOpenAuth={vi.fn()}
        onPlaytestMap={vi.fn(async () => {})}
        onHostWithMap={vi.fn()}
        triggerToast={vi.fn()}
      />,
    );

    const generate = await screen.findByTestId('world-generate-silhouette-btn');
    await waitFor(() => expect(generate).toBeEnabled());
    await user.click(generate);

    // Continue to Provinces hands the coastline straight to the unified step
    // Opens directly on Provinces with Draw Land active and coastline backdrop visible
    await waitFor(() =>
      expect(
        screen.getByTestId('studio-provinces-inspector'),
      ).toBeInTheDocument(),
    );
    expect(screen.getByTestId('studio-tool-draw-land')).toHaveAttribute(
      'data-active',
      'true',
    );
    expect(screen.getByTestId('studio-coastline-backdrop')).toBeInTheDocument();

    const svg = screen.getByTestId('studio-canvas-svg');
    mockSvgRect(svg);

    // Place 4 points on land and test Undo Pt before re-placing and closing
    clickCanvas(svg, 250, 180);
    clickCanvas(svg, 500, 180);
    clickCanvas(svg, 500, 380);
    expect(screen.getByTestId('studio-magnetic-active-bar')).toHaveTextContent(
      '3 points placed',
    );
    await user.click(screen.getByTestId('studio-magnetic-undo-pt-btn'));
    expect(screen.getByTestId('studio-magnetic-active-bar')).toHaveTextContent(
      '2 points placed',
    );

    clickCanvas(svg, 500, 380);
    clickCanvas(svg, 250, 380);
    // Connect back to the starting dot (250, 180) to close and create LAA
    clickCanvas(svg, 252, 182);

    expect(
      screen.queryByTestId('studio-magnetic-active-bar'),
    ).not.toBeInTheDocument();
    expect(svg.querySelector('[data-studio-prov="LAA"]')).not.toBeNull();
    expect(
      screen.getByTestId('studio-selected-province-card'),
    ).toHaveTextContent('LAA');

    // Mark as Supply Center and rename right from the Borders inspector
    await user.click(screen.getByTestId('studio-prov-sc-checkbox'));
    await user.clear(screen.getByLabelText('Display Name'));
    await user.type(screen.getByLabelText('Display Name'), 'Iberia');
    expect(screen.getByLabelText('Display Name')).toHaveValue('Iberia');

    // Draw an adjacent Sea province and close via the Close button (mobile/touch parity)
    await user.click(screen.getByTestId('studio-tool-draw-sea'));
    clickCanvas(svg, 20, 120);
    clickCanvas(svg, 200, 120);
    clickCanvas(svg, 200, 420);
    clickCanvas(svg, 20, 420);
    await user.click(screen.getByTestId('studio-magnetic-close-btn'));

    expect(svg.querySelector('[data-studio-prov="SAA"]')).not.toBeNull();

    // Undo removes SAA cleanly; Redo restores it
    await user.click(screen.getByTitle('Undo (Ctrl+Z)'));
    expect(svg.querySelector('[data-studio-prov="SAA"]')).toBeNull();
    await user.click(screen.getByTitle('Redo (Ctrl+Y)'));
    expect(svg.querySelector('[data-studio-prov="SAA"]')).not.toBeNull();
  });

  it('auto-drops a trail of magnetic points during click-and-hold drag and closes on release over start', async () => {
    const user = userEvent.setup();
    render(
      <MapStudioPage
        authUser={{
          id: 'u_alice',
          user_id: 'u_alice',
          displayName: 'Alice',
          email: null,
        }}
        onOpenAuth={vi.fn()}
        onPlaytestMap={vi.fn(async () => {})}
        onHostWithMap={vi.fn()}
        triggerToast={vi.fn()}
      />,
    );

    const generate = await screen.findByTestId('world-generate-silhouette-btn');
    await waitFor(() => expect(generate).toBeEnabled());
    await user.click(generate);

    await waitFor(() =>
      expect(
        screen.getByTestId('studio-provinces-inspector'),
      ).toBeInTheDocument(),
    );

    const svg = screen.getByTestId('studio-canvas-svg');
    mockSvgRect(svg);

    // Press and hold at (300, 160), then drag around a rectangle without releasing
    fireEvent.pointerDown(svg, {
      clientX: 300,
      clientY: 160,
      button: 0,
      pointerId: 1,
    });
    const dragTrail: [number, number][] = [
      [340, 160],
      [380, 160],
      [430, 160],
      [430, 210],
      [430, 270],
      [370, 270],
      [310, 270],
      [300, 215],
    ];
    for (const [clientX, clientY] of dragTrail) {
      fireEvent.pointerMove(svg, { clientX, clientY, pointerId: 1 });
    }

    // Multiple points were dropped automatically from a single pointerDown
    expect(screen.getByTestId('studio-canvas-lasso-hud')).toHaveTextContent(
      /[5-9] pts/,
    );

    // Releasing midway keeps the trail open, and switching to Select preserves it for panning
    fireEvent.pointerUp(svg, {
      clientX: 300,
      clientY: 215,
      button: 0,
      pointerId: 1,
    });
    await user.click(screen.getByTestId('studio-tool-select'));
    expect(
      screen.getByTestId('studio-magnetic-active-bar'),
    ).toBeInTheDocument();

    // Switch back to Draw Land and drag onto the start dot (300, 160) + release to close
    await user.click(screen.getByTestId('studio-tool-draw-land'));
    fireEvent.pointerDown(svg, {
      clientX: 300,
      clientY: 200,
      button: 0,
      pointerId: 1,
    });
    fireEvent.pointerMove(svg, { clientX: 301, clientY: 161, pointerId: 1 });
    fireEvent.pointerUp(svg, {
      clientX: 301,
      clientY: 161,
      button: 0,
      pointerId: 1,
    });

    expect(svg.querySelector('[data-studio-prov="LAA"]')).not.toBeNull();
    expect(
      screen.queryByTestId('studio-magnetic-active-bar'),
    ).not.toBeInTheDocument();
  });
});
