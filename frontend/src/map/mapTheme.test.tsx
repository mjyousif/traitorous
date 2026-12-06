// @vitest-environment jsdom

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

vi.mock('./mapPackLoader', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./mapPackLoader')>()),
  fetchMapPack: vi.fn(),
}));

// The test setup has already loaded the store with the real loader, so take a fresh copy of
// the store that uses the mocked one.
let store: typeof import('./mapPackStore');
let fetchMock: ReturnType<
  typeof vi.mocked<typeof import('./mapPackLoader').fetchMapPack>
>;
beforeAll(async () => {
  vi.resetModules();
  store = await import('./mapPackStore');
  fetchMock = vi.mocked((await import('./mapPackLoader')).fetchMapPack);
});
const getLoadedMapPack = () => store.getLoadedMapPack();
const setLoadedMapPack = (pack: LoadedMapPack) => store.setLoadedMapPack(pack);
const setMapTheme = (theme: 'default' | 'aero' | '1901') =>
  store.setMapTheme(theme);

const base = loadMapPackFromDisk('europe_1901', 'default');
const manifest: MapManifest = {
  ...base.manifest,
  skins: [
    { id: 'classic', name: 'Classic' },
    { id: 'lamplit', name: 'Lamplit', themes: ['1901'] },
  ],
  defaultSkin: 'classic',
};
const asLook = (skin: string): LoadedMapPack => ({
  ...base,
  manifest,
  activeSkin: skin,
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('setMapTheme', () => {
  beforeEach(() => {
    setMapTheme('default');
    setLoadedMapPack(asLook('classic'));
    fetchMock.mockReset();
  });
  afterEach(() => {
    setMapTheme('default');
    setLoadedMapPack(base);
  });

  it('loads the map in the theme’s look and swaps it in once ready', async () => {
    const lamplit = asLook('lamplit');
    fetchMock.mockResolvedValue(lamplit);
    setMapTheme('1901');
    expect(store.getMapTheme()).toBe('1901');
    expect(fetchMock).toHaveBeenCalledWith('europe_1901', '1901');
    // The old look stays on screen until the new one has loaded
    expect(getLoadedMapPack().activeSkin).toBe('classic');
    await flush();
    expect(getLoadedMapPack()).toBe(lamplit);
  });

  it('does nothing for a theme drawn in the same look', () => {
    setMapTheme('aero');
    setMapTheme('default');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps only the latest theme when looks load out of order', async () => {
    let finishLamplit: (pack: LoadedMapPack) => void = () => {};
    fetchMock.mockImplementationOnce(
      () => new Promise((resolve) => (finishLamplit = resolve)),
    );
    fetchMock.mockResolvedValueOnce(asLook('classic'));
    setMapTheme('1901');
    setMapTheme('default');
    await flush();
    finishLamplit(asLook('lamplit'));
    await flush();
    expect(getLoadedMapPack().activeSkin).toBe('classic');
  });

  it('keeps the current look if the new one fails to load', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    fetchMock.mockRejectedValue(new Error('offline'));
    setMapTheme('1901');
    await flush();
    expect(getLoadedMapPack().activeSkin).toBe('classic');
    expect(warn).toHaveBeenCalled();
  });
});
