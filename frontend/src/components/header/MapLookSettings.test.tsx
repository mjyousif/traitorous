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
} from '../../utils/displayPrefs';
import { MapLookSettings } from './MapLookSettings';

const LOOKS: MapSkin[] = [
  { id: 'classic', name: 'Classic' },
  { id: 'dusk', name: 'Dusk', themes: ['1901'] },
  { id: 'dawn', name: 'Dawn', themes: ['1901'] },
  { id: 'foam', name: 'Foam', themes: ['aero'] },
];

describe('MapLookSettings', () => {
  let original: LoadedMapPack;
  beforeEach(() => {
    original = getLoadedMapPack();
    setLoadedMapPack({
      ...original,
      manifest: { ...original.manifest, skins: LOOKS },
    });
  });
  afterEach(() => setLoadedMapPack(original));

  const draw = (
    prefs: Partial<DisplayPrefs>,
    aeroThemeEnabled = false,
    onChange = vi.fn(),
  ) => {
    cleanup();
    render(
      <MapLookSettings
        prefs={{ ...DEFAULT_DISPLAY_PREFS, ...prefs }}
        aeroThemeEnabled={aeroThemeEnabled}
        onChange={onChange}
      />,
    );
    return onChange;
  };
  const names = () =>
    screen
      .getAllByRole('radio')
      .map((radio) => radio.closest('label')?.textContent);

  it('offers every look with any theme, and starts matched to the theme', async () => {
    for (const theme of ['1901', 'slate'] as const) {
      const onChange = draw({ theme });
      expect(names()).toEqual(['Match theme', 'Classic', 'Dusk', 'Dawn']);
      expect(screen.getByRole('radio', { name: 'Match theme' })).toBeChecked();
      await userEvent.click(screen.getByRole('radio', { name: 'Dawn' }));
      expect(onChange).toHaveBeenLastCalledWith({ mapLook: 'dawn' });
    }
  });

  it('draws each look in its own colours, whichever is on the board', () => {
    const classicSea = () =>
      document
        .querySelector('label:nth-child(2) [data-map-look="classic"] rect')
        ?.getAttribute('fill');
    const onBoard = (theme: string) => {
      setLoadedMapPack(loadMapPackFromDisk('europe_1901', theme));
      draw({});
      return classicSea();
    };
    expect(onBoard('1901')).toBe('#9ec5d6');
    expect(onBoard('default')).toBe('#9ec5d6');
  });

  it('goes back to matching the theme', async () => {
    const onChange = draw({ mapLook: 'dawn' });
    expect(screen.getByRole('radio', { name: 'Dawn' })).toBeChecked();
    await userEvent.click(screen.getByRole('radio', { name: 'Match theme' }));
    expect(onChange).toHaveBeenLastCalledWith({ mapLook: null });
  });

  it('offers the look of a theme that is switched off only to a player who has it', () => {
    draw({}, true);
    expect(names()).toContain('Foam');
    draw({ mapLook: 'foam' });
    expect(screen.getByRole('radio', { name: 'Foam' })).toBeChecked();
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
