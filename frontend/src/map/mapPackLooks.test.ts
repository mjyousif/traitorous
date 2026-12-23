// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadMapPackFromDisk } from '../test/loadMapPackFromDisk';
import { clearMapPackCache, fetchMapPack } from './mapPackLoader';

const europe = loadMapPackFromDisk('europe_1901');

const manifest = {
  ...europe.manifest,
  id: 'looks_test',
  layers: {
    nodes: '/api/maps/looks_test/nodes',
    geometry: '/api/maps/looks_test/geometry',
    style: '/api/maps/looks_test/style',
    art: {
      background: { kind: 'svg', asset: '/api/maps/looks_test/art/bg.svg' },
      foreground: { kind: 'svg', asset: '/api/maps/looks_test/art/fg.svg' },
    },
  },
  skins: [
    { id: 'classic', name: 'Classic' },
    {
      id: 'survey',
      name: 'Survey',
      themes: ['1901'],
      art: {
        background: {
          kind: 'svg',
          asset: '/api/maps/looks_test/art/skins/survey/bg.svg',
        },
      },
      style: { theme: { seaFill: '#a7b7b9' } },
    },
  ],
  defaultSkin: 'classic',
};
// Flags are not what these tests are about
const style = {
  ...europe.style,
  powers: Object.fromEntries(
    Object.entries(europe.style.powers).map(([id, p]) => [
      id,
      { ...p, flag: undefined },
    ]),
  ),
};

function stubBackend() {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const json = (body: unknown) =>
      new Response(JSON.stringify(body), { status: 200 });
    if (url.endsWith('/maps/looks_test')) return json(manifest);
    if (url.endsWith('/nodes')) return json(europe.nodes);
    if (url.endsWith('/geometry')) return json(europe.geometry);
    if (url.endsWith('/style')) return json(style);
    if (url.endsWith('/skins/survey/bg.svg'))
      return new Response('<svg id="survey-bg"/>', { status: 200 });
    if (url.endsWith('/art/bg.svg'))
      return new Response('<svg id="classic-bg"/>', { status: 200 });
    if (url.endsWith('/art/fg.svg'))
      return new Response('<svg id="fg"/>', { status: 200 });
    return new Response('Not found', { status: 404 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('fetchMapPack with looks', () => {
  afterEach(() => {
    clearMapPackCache();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('loads the default look for a theme no look names', async () => {
    stubBackend();
    const pack = await fetchMapPack('looks_test', 'aero');
    expect(pack.activeSkin).toBe('classic');
    expect(pack.art.background).toEqual({
      kind: 'svg',
      svg: '<svg id="classic-bg"/>',
    });
    expect(pack.style.theme.seaFill).toBe(europe.style.theme.seaFill);
  });

  it('applies the theme’s look: its art and style, keeping the slots it leaves out', async () => {
    stubBackend();
    const pack = await fetchMapPack('looks_test', '1901');
    expect(pack.activeSkin).toBe('survey');
    expect(pack.art.background).toEqual({
      kind: 'svg',
      svg: '<svg id="survey-bg"/>',
    });
    expect(pack.art.foreground).toEqual({ kind: 'svg', svg: '<svg id="fg"/>' });
    expect(pack.style.theme.seaFill).toBe('#a7b7b9');
    expect(pack.layout).toEqual(europe.layout);
  });

  it('caches each theme’s look separately, so switching back costs no requests', async () => {
    const fetchMock = stubBackend();
    const classic = await fetchMapPack('looks_test', 'default');
    const survey = await fetchMapPack('looks_test', '1901');
    const calls = fetchMock.mock.calls.length;
    expect(await fetchMapPack('looks_test', 'default')).toBe(classic);
    expect(await fetchMapPack('looks_test', '1901')).toBe(survey);
    expect(fetchMock).toHaveBeenCalledTimes(calls);
  });

  it('falls back to the default look without a theme', async () => {
    stubBackend();
    expect((await fetchMapPack('looks_test')).activeSkin).toBe('classic');
  });
});
