// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getLoadedMapPack, setLoadedMapPack } from '../../map/mapPackStore';
import { loadMapPackFromDisk } from '../../test/loadMapPackFromDisk';
import type { LoadedMapPack, MapSkin } from '../../types/mapPack';
import {
  DEFAULT_DISPLAY_PREFS,
  type DisplayPrefs,
  THEMES,
} from '../../utils/displayPrefs';
import { MapLookSettings } from './MapLookSettings';

const LOOKS: MapSkin[] = [
  { id: 'classic', name: 'Classic' },
  { id: 'dusk', name: 'Dusk' },
  { id: 'dawn', name: 'Dawn' },
];

describe('MapLookSettings', () => {
  let original: LoadedMapPack;
  beforeEach(() => {
    original = getLoadedMapPack();
    setLoadedMapPack({
      ...original,
      manifest: { ...original.manifest, skins: LOOKS, defaultSkin: 'dusk' },
    });
  });
  afterEach(() => setLoadedMapPack(original));

  const draw = (prefs: Partial<DisplayPrefs>, onChange = vi.fn()) => {
    cleanup();
    render(
      <MapLookSettings
        prefs={{ ...DEFAULT_DISPLAY_PREFS, ...prefs }}
        onChange={onChange}
      />,
    );
    return onChange;
  };
  const names = () =>
    screen
      .getAllByRole('radio')
      .map((radio) => radio.closest('label')?.textContent);

  it('offers the same looks and starts on the same one, whatever the theme', async () => {
    for (const theme of THEMES) {
      const onChange = draw({ theme });
      expect(names()).toEqual(['Classic', 'Dusk', 'Dawn']);
      expect(screen.getByRole('radio', { name: 'Dusk' })).toBeChecked();
      await userEvent.click(screen.getByRole('radio', { name: 'Dawn' }));
      expect(onChange).toHaveBeenLastCalledWith({ mapLook: 'dawn' });
    }
  });

  it("shows the player's pick, or the default for one this map does not have", () => {
    draw({ mapLook: 'dawn' });
    expect(screen.getByRole('radio', { name: 'Dawn' })).toBeChecked();
    draw({ mapLook: 'marble' });
    expect(screen.getByRole('radio', { name: 'Dusk' })).toBeChecked();
  });

  it('draws each look in its own colours, whichever is on the board', () => {
    const classicSea = () =>
      document
        .querySelector('[data-map-look="classic"] rect')
        ?.getAttribute('fill');
    const onBoard = (look: string) => {
      setLoadedMapPack(loadMapPackFromDisk('europe_1901', look));
      draw({});
      return classicSea();
    };
    expect(onBoard('table')).toBe('#9ec5d6');
    expect(onBoard('classic')).toBe('#9ec5d6');
  });

  it('stays out of the way on a map with one look', () => {
    setLoadedMapPack({
      ...original,
      manifest: { ...original.manifest, skins: LOOKS.slice(0, 1) },
    });
    draw({});
    expect(screen.queryByTestId('map-look-settings')).not.toBeInTheDocument();
  });
});
