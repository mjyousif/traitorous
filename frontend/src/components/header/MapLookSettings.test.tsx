// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getLoadedMapPack, setLoadedMapPack } from '../../map/mapPackStore';
import type { LoadedMapPack, MapSkin } from '../../types/mapPack';
import { DEFAULT_DISPLAY_PREFS } from '../../utils/displayPrefs';
import { MapLookSettings } from './MapLookSettings';

const LOOKS: MapSkin[] = [
  { id: 'classic', name: 'Classic' },
  { id: 'dusk', name: 'Dusk', themes: ['1901'] },
  { id: 'dawn', name: 'Dawn', themes: ['1901'] },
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

  it("offers the theme's looks and saves the pick, or nothing for the theme's own", async () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <MapLookSettings prefs={DEFAULT_DISPLAY_PREFS} onChange={onChange} />,
    );
    expect(screen.getByRole('radio', { name: 'Dusk' })).toBeChecked();
    await userEvent.click(screen.getByRole('radio', { name: 'Dawn' }));
    expect(onChange).toHaveBeenLastCalledWith({ mapLook: 'dawn' });

    rerender(
      <MapLookSettings
        prefs={{ ...DEFAULT_DISPLAY_PREFS, mapLook: 'dawn' }}
        onChange={onChange}
      />,
    );
    expect(screen.getByRole('radio', { name: 'Dawn' })).toBeChecked();
    await userEvent.click(screen.getByRole('radio', { name: 'Dusk' }));
    expect(onChange).toHaveBeenLastCalledWith({ mapLook: null });
  });

  it('stays out of the way when there is nothing to choose', () => {
    render(
      <MapLookSettings
        prefs={{ ...DEFAULT_DISPLAY_PREFS, theme: 'slate' }}
        onChange={vi.fn()}
      />,
    );
    expect(screen.queryByTestId('map-look-settings')).not.toBeInTheDocument();
  });
});
