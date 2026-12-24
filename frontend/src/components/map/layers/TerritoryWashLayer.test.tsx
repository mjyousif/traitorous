// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getLoadedMapPack, setLoadedMapPack } from '../../../map/mapPackStore';
import { FRANCE_PROVINCES } from '../../../test/mapFixtures';
import type { Power } from '../../../types/diplomacy';
import { TerritoryWashLayer } from './TerritoryWashLayer';
import { paintTerritoryWash } from './territoryWash';

vi.mock('./territoryWash', () => ({ paintTerritoryWash: vi.fn() }));

const paint = vi.mocked(paintTerritoryWash);
const BASE = getLoadedMapPack();
const WASH = { width: 12, opacity: 0.8 };

function useWash(washColor?: string) {
  const pack = structuredClone(BASE);
  pack.style.theme.territoryWash = WASH;
  pack.powerStyles.FRANCE = { ...pack.powerStyles.FRANCE, washColor };
  setLoadedMapPack(pack);
}

const layer = (ownership: Record<string, Power>) => (
  <svg>
    <title>map</title>
    <TerritoryWashLayer provinces={FRANCE_PROVINCES} ownership={ownership} />
  </svg>
);

beforeEach(() => {
  paint.mockReset().mockReturnValue({
    toBlob: (done: BlobCallback) => done(new Blob(['wash'])),
  } as HTMLCanvasElement);
  let n = 0;
  URL.createObjectURL = vi.fn(() => `blob:wash-${++n}`);
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => setLoadedMapPack(BASE));

describe('TerritoryWashLayer', () => {
  it('draws nothing for a look without a wash', () => {
    render(layer({ PAR: 'FRANCE' }));
    expect(paint).not.toHaveBeenCalled();
    expect(screen.queryByTestId('territory-wash')).toBeNull();
  });

  it("paints each power's provinces together in its wash colour", async () => {
    useWash('#123456');
    render(layer({ PAR: 'FRANCE', BUR: 'FRANCE' }));
    const image = await screen.findByTestId('territory-wash');
    expect(image).toHaveAttribute('opacity', '0.8');
    expect(image).toHaveAttribute('pointer-events', 'none');
    const [territories, bounds, wash] = paint.mock.calls[0];
    expect(territories).toHaveLength(1);
    expect(territories[0].color).toBe('#123456');
    expect(territories[0].paths).toHaveLength(2);
    expect(bounds).toEqual(BASE.manifest.viewBox);
    expect(wash).toEqual(WASH);
  });

  it("falls back to the power's land colour", async () => {
    useWash();
    render(layer({ PAR: 'FRANCE' }));
    await screen.findByTestId('territory-wash');
    expect(paint.mock.calls[0][0][0].color).toBe(
      BASE.powerStyles.FRANCE.fillColor,
    );
  });

  it('paints again only when land changes hands, and lets the old image go', async () => {
    useWash();
    const { rerender } = render(layer({ PAR: 'FRANCE' }));
    await screen.findByTestId('territory-wash');
    rerender(layer({ PAR: 'FRANCE' }));
    expect(paint).toHaveBeenCalledTimes(1);

    rerender(layer({ PAR: 'FRANCE', BUR: 'GERMANY' }));
    await waitFor(() =>
      expect(screen.getByTestId('territory-wash')).toHaveAttribute(
        'href',
        'blob:wash-2',
      ),
    );
    expect(paint).toHaveBeenCalledTimes(2);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:wash-1');
  });

  it('draws nothing when the browser cannot paint it', () => {
    useWash();
    paint.mockReturnValue(null);
    render(layer({ PAR: 'FRANCE' }));
    expect(screen.queryByTestId('territory-wash')).toBeNull();
  });
});
