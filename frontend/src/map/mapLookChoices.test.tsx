// @vitest-environment jsdom

import { fireEvent, render, screen } from '@testing-library/react';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { loadMapPackFromDisk } from '../test/loadMapPackFromDisk';
import type { LoadedMapPack, MapManifest } from '../types/mapPack';
import { DEFAULT_DISPLAY_PREFS } from '../utils/displayPrefs';

vi.mock('./mapPackLoader', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./mapPackLoader')>()),
  fetchMapPack: vi.fn(),
}));

// The test setup has already loaded the store with the real loader, so take fresh copies of
// the store and the setting that use the mocked one.
let store: typeof import('./mapPackStore');
let MapLookSetting: typeof import('../components/header/MapLookSetting').MapLookSetting;
let fetchMock: ReturnType<
  typeof vi.mocked<typeof import('./mapPackLoader').fetchMapPack>
>;
beforeAll(async () => {
  vi.resetModules();
  store = await import('./mapPackStore');
  ({ MapLookSetting } = await import('../components/header/MapLookSetting'));
  fetchMock = vi.mocked((await import('./mapPackLoader')).fetchMapPack);
});
const getLoadedMapPack = () => store.getLoadedMapPack();
const setLoadedMapPack = (pack: LoadedMapPack) => store.setLoadedMapPack(pack);
const setMapLookChoices = (choices: Record<string, string>) =>
  store.setMapLookChoices(choices);

const base = loadMapPackFromDisk('europe_1901', 'classic');
const manifest: MapManifest = {
  ...base.manifest,
  skins: [
    { id: 'classic', name: 'Classic' },
    { id: 'survey', name: 'Survey' },
  ],
  defaultSkin: 'classic',
};
const asLook = (skin: string): LoadedMapPack => ({
  ...base,
  manifest,
  activeSkin: skin,
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('setMapLookChoices', () => {
  beforeEach(() => {
    setMapLookChoices({});
    setLoadedMapPack(asLook('classic'));
    fetchMock.mockReset();
  });
  afterEach(() => {
    setMapLookChoices({});
    setLoadedMapPack(base);
  });

  it('loads a map in its new look and swaps it in once ready', async () => {
    const survey = asLook('survey');
    fetchMock.mockResolvedValue(survey);
    setMapLookChoices({ europe_1901: 'survey' });
    expect(fetchMock).toHaveBeenCalledWith('europe_1901', 'survey');
    // The old look stays on screen until the new one has loaded
    expect(getLoadedMapPack().activeSkin).toBe('classic');
    await flush();
    expect(getLoadedMapPack()).toBe(survey);
  });

  it('does nothing when the look shown does not change', () => {
    setMapLookChoices({ europe_1901: 'classic' });
    setMapLookChoices({ europe_1901: 'classic', other_map: 'survey' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps only the latest pick when looks load out of order', async () => {
    let finishSurvey: (pack: LoadedMapPack) => void = () => {};
    fetchMock.mockImplementationOnce(
      () => new Promise((resolve) => (finishSurvey = resolve)),
    );
    fetchMock.mockResolvedValueOnce(asLook('classic'));
    setMapLookChoices({ europe_1901: 'survey' });
    setMapLookChoices({ europe_1901: 'classic' });
    await flush();
    finishSurvey(asLook('survey'));
    await flush();
    expect(getLoadedMapPack().activeSkin).toBe('classic');
  });

  it('keeps the current look if the new one fails to load', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    fetchMock.mockRejectedValue(new Error('offline'));
    setMapLookChoices({ europe_1901: 'survey' });
    await flush();
    expect(getLoadedMapPack().activeSkin).toBe('classic');
    expect(warn).toHaveBeenCalled();
  });
});

describe('MapLookSetting', () => {
  afterEach(() => setLoadedMapPack(base));

  it('is hidden while the open map has a single look', () => {
    setLoadedMapPack({
      ...base,
      manifest: {
        ...base.manifest,
        skins: [{ id: 'classic', name: 'Classic' }],
        defaultSkin: 'classic',
      },
    });
    render(
      <MapLookSetting prefs={DEFAULT_DISPLAY_PREFS} onChange={() => {}} />,
    );
    expect(screen.queryByTestId('display-map-look')).toBeNull();
  });

  it('lists the map’s looks, marks the default, and saves a pick for this map only', () => {
    setLoadedMapPack(asLook('classic'));
    const onChange = vi.fn();
    render(
      <MapLookSetting
        prefs={{ ...DEFAULT_DISPLAY_PREFS, mapLooks: { other_map: 'x' } }}
        onChange={onChange}
      />,
    );
    expect(screen.getByRole('radio', { name: 'Classic' })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: 'Survey' }));
    expect(onChange).toHaveBeenCalledWith({
      mapLooks: { other_map: 'x', europe_1901: 'survey' },
    });
  });
});
