// @vitest-environment jsdom
import { act, render, screen, waitFor } from '@testing-library/react';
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
  });

  it('crops a region and hands its coastline and crop straight to Provinces', async () => {
    const user = userEvent.setup();
    const onHandoffToStudio = vi.fn();
    render(
      <WorldCropWorkspace
        triggerToast={vi.fn()}
        onHandoffToStudio={onHandoffToStudio}
      />,
    );

    const go = screen.getByTestId('world-generate-silhouette-btn');
    await waitFor(() => expect(go).toBeEnabled());
    expect(go).toHaveTextContent('Continue to Provinces');

    await user.click(screen.getByRole('button', { name: 'Select Map Region' }));
    expect(
      screen.getByTestId('world-selector-svg').getAttribute('data-mode'),
    ).toBe('select-region');

    await user.click(go);
    await waitFor(() => expect(onHandoffToStudio).toHaveBeenCalledTimes(1));
    const payload = onHandoffToStudio.mock.calls[0][0];
    expect(payload.silhouette.viewBox).toEqual({
      x: 0,
      y: 0,
      width: 1200,
      height: 556,
    });
    expect(payload.crop).toEqual({
      bbox: payload.silhouette.bbox,
      resolution: '50m',
      maxVertices: 3600,
      layers: ['rivers', 'borders', 'admin1'],
    });
    expect(payload).not.toHaveProperty('nodes');
  });

  it('offers a way back to the current draft', async () => {
    const user = userEvent.setup();
    const onReturnToDraft = vi.fn();
    render(
      <WorldCropWorkspace
        hasActiveDraft
        onReturnToDraft={onReturnToDraft}
        triggerToast={vi.fn()}
        onHandoffToStudio={vi.fn()}
      />,
    );
    await user.click(screen.getByTestId('world-return-provinces-btn'));
    expect(onReturnToDraft).toHaveBeenCalled();
  });

  it('keeps a minus sign typed into each emptied bounding box field', async () => {
    const user = userEvent.setup();
    render(
      <WorldCropWorkspace triggerToast={vi.fn()} onHandoffToStudio={vi.fn()} />,
    );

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

  it('zooms the crop canvas on vertical wheel only, and never the page', async () => {
    render(
      <WorldCropWorkspace triggerToast={vi.fn()} onHandoffToStudio={vi.fn()} />,
    );
    const svg = screen.getByTestId('world-selector-svg');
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
    const percent = () => screen.getByText(/^\d+%$/).textContent;
    wheel({ deltaY: -100 });
    expect(percent()).toBe('115%');
    wheel({ deltaX: 60, deltaY: 0 });
    expect(percent()).toBe('115%');
    wheel({ deltaY: -5, ctrlKey: true });
    expect(percent()).toBe('121%');
  });
});
