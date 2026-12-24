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
const setMapTheme = (
  theme: '1901' | 'slate' | 'aero',
  look: string | null = null,
) => store.setMapTheme(theme, look);

const base = loadMapPackFromDisk('europe_1901', 'slate');
const manifest: MapManifest = {
  ...base.manifest,
  skins: [
    { id: 'classic', name: 'Classic' },
    { id: 'lamplit', name: 'Lamplit', themes: ['1901'] },
    { id: 'ink', name: 'Ink', themes: ['1901'] },
  ],
  defaultSkin: 'classic',
};
const asLook = (skin: string): LoadedMapPack => ({
  ...base,
  manifest,
  activeSkin: skin,
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('the theme the store starts on', () => {
  const startWith = async (theme: string) => {
    localStorage.setItem('traitorous_display_prefs', JSON.stringify({ theme }));
    vi.resetModules();
    const fresh = await import('./mapPackStore');
    localStorage.clear();
    return fresh.getMapTheme();
  };

  it('is the saved one, but never Aero before the server says it is on', async () => {
    expect(await startWith('slate')).toBe('slate');
    expect(await startWith('aero')).toBe('1901');
  });
});

describe('setMapTheme', () => {
  beforeEach(() => {
    setMapTheme('slate');
    setLoadedMapPack(asLook('classic'));
    fetchMock.mockReset();
  });
  afterEach(() => {
    setMapTheme('slate');
    setLoadedMapPack(base);
  });

  it('loads the map in the theme’s look and swaps it in once ready', async () => {
    const lamplit = asLook('lamplit');
    fetchMock.mockResolvedValue(lamplit);
    setMapTheme('1901');
    expect(store.getMapTheme()).toBe('1901');
    expect(fetchMock).toHaveBeenCalledWith('europe_1901', '1901', null);
    // The old look stays on screen until the new one has loaded
    expect(getLoadedMapPack().activeSkin).toBe('classic');
    await flush();
    expect(getLoadedMapPack()).toBe(lamplit);
  });

  it("loads the player's own pick among the theme's looks", async () => {
    fetchMock.mockResolvedValue(asLook('ink'));
    setMapTheme('1901', 'ink');
    expect(fetchMock).toHaveBeenCalledWith('europe_1901', '1901', 'ink');
    await flush();
    expect(getLoadedMapPack().activeSkin).toBe('ink');
    // A pick the theme does not offer draws its own look
    fetchMock.mockResolvedValue(asLook('lamplit'));
    setMapTheme('1901', 'gone');
    await flush();
    expect(getLoadedMapPack().activeSkin).toBe('lamplit');
  });

  it('does nothing for a theme drawn in the same look', () => {
    setMapTheme('aero');
    setMapTheme('slate');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps only the latest theme when looks load out of order', async () => {
    let finishLamplit: (pack: LoadedMapPack) => void = () => {};
    fetchMock.mockImplementationOnce(
      () => new Promise((resolve) => (finishLamplit = resolve)),
    );
    fetchMock.mockResolvedValueOnce(asLook('classic'));
    setMapTheme('1901');
    setMapTheme('slate');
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
