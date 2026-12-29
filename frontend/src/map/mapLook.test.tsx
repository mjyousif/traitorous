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
const setMapLook = (look: string | null) => store.setMapLook(look);

const base = loadMapPackFromDisk('europe_1901', 'classic');
const manifest: MapManifest = {
  ...base.manifest,
  skins: [
    { id: 'classic', name: 'Classic' },
    { id: 'lamplit', name: 'Lamplit' },
    { id: 'ink', name: 'Ink' },
  ],
  defaultSkin: 'classic',
};
const asLook = (skin: string): LoadedMapPack => ({
  ...base,
  manifest,
  activeSkin: skin,
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('the look the store starts on', () => {
  it("is the player's saved pick, whatever their theme", async () => {
    const startWith = async (prefs: object) => {
      localStorage.setItem('traitorous_display_prefs', JSON.stringify(prefs));
      vi.resetModules();
      const fresh = await import('./mapPackStore');
      localStorage.clear();
      return fresh.getMapLook();
    };
    expect(await startWith({ theme: 'slate' })).toBeNull();
    expect(await startWith({ theme: 'slate', mapLook: 'ink' })).toBe('ink');
  });
});

describe('setMapLook', () => {
  beforeEach(() => {
    setMapLook(null);
    setLoadedMapPack(asLook('classic'));
    fetchMock.mockReset();
  });
  afterEach(async () => {
    fetchMock.mockResolvedValue(asLook('classic'));
    setMapLook(null);
    await flush();
    setLoadedMapPack(base);
  });

  it('loads the map in the look picked and swaps it in once ready', async () => {
    const lamplit = asLook('lamplit');
    fetchMock.mockResolvedValue(lamplit);
    setMapLook('lamplit');
    expect(store.getMapLook()).toBe('lamplit');
    expect(fetchMock).toHaveBeenCalledWith('europe_1901', 'lamplit');
    // The old look stays on screen until the new one has loaded
    expect(getLoadedMapPack().activeSkin).toBe('classic');
    await flush();
    expect(getLoadedMapPack()).toBe(lamplit);
  });

  it('does nothing for a pick drawn in the same look', () => {
    setMapLook('classic');
    // Another map's look: this map keeps its default
    setMapLook('marble');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps only the latest pick when looks load out of order', async () => {
    let finishLamplit: (pack: LoadedMapPack) => void = () => {};
    fetchMock.mockImplementationOnce(
      () => new Promise((resolve) => (finishLamplit = resolve)),
    );
    fetchMock.mockResolvedValueOnce(asLook('ink'));
    setMapLook('lamplit');
    setMapLook('ink');
    await flush();
    finishLamplit(asLook('lamplit'));
    await flush();
    expect(getLoadedMapPack().activeSkin).toBe('ink');
  });

  it('keeps the current look if the new one fails to load', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    fetchMock.mockRejectedValue(new Error('offline'));
    setMapLook('lamplit');
    await flush();
    expect(getLoadedMapPack().activeSkin).toBe('classic');
    expect(warn).toHaveBeenCalled();
  });
});
