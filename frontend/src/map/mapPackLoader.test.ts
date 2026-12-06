import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearMapPackCache, fetchMapPack } from './mapPackLoader';

describe('fetchMapPack', () => {
  afterEach(() => {
    clearMapPackCache();
    vi.restoreAllMocks();
  });

  it('loads all 4 layers, resolves SVG and image art assets, and caches by mapId', async () => {
    const manifest = {
      schemaVersion: 1,
      id: 'custom_test',
      version: '1.0.0',
      name: 'Custom Test',
      viewBox: { x: 0, y: 0, width: 800, height: 600 },
      victoryCenters: 2,
      startSeason: 'Spring',
      startYear: 1901,
      layers: {
        nodes: '/api/maps/custom_test/nodes',
        geometry: '/api/maps/custom_test/geometry',
        style: '/api/maps/custom_test/style',
        art: {
          background: {
            kind: 'image',
            asset: '/api/maps/custom_test/art/bg.png',
          },
          foreground: { kind: 'svg', asset: 'art/fg.svg' },
        },
      },
    };
    const nodes = {
      powers: [
        {
          id: 'FRANCE',
          name: 'France',
          shortName: 'France',
          adjective: 'French',
        },
      ],
      provinces: {
        PAR: {
          id: 'PAR',
          name: 'Paris',
          type: 'LAND',
          isSupplyCenter: true,
          homePower: 'FRANCE',
          coasts: [],
          armyAdj: [],
          fleetAdj: {},
        },
      },
      startingUnits: [],
    };
    const geometry = {
      provinces: { PAR: { path: 'M 10,10 L 50,10 L 50,50 Z' } },
      impassableShapes: [],
    };
    const style = {
      theme: {
        parchment: '#efd3b0',
        neutralFill: '#f4d7b5',
        neutralHoverFill: '#fffbeb',
        seaFill: '#9ec5d6',
        defaultFillOpacity: 0.48,
        defaultHoverOpacity: 0.68,
        defaultShiftOpacity: 0.54,
      },
      typography: {
        LAND: {
          fontStyle: 'normal',
          fontWeight: 700,
          uppercase: false,
          halo: true,
        },
        COAST: {
          fontStyle: 'normal',
          fontWeight: 700,
          uppercase: false,
          halo: true,
        },
        SEA: {
          fontStyle: 'italic',
          fontWeight: 400,
          uppercase: true,
          halo: false,
        },
        IMPASSABLE: {
          fontStyle: 'normal',
          fontWeight: 700,
          uppercase: false,
          halo: true,
        },
      },
      powers: {
        FRANCE: {
          color: '#34789e',
          fillColor: '#6aa9c9',
          borderColor: '#215473',
          lightBg: 'rgba(52, 120, 158, 0.16)',
          flag: { kind: 'svg', asset: 'art/flags/france.svg' },
        },
      },
      provinces: {
        PAR: {
          unit: [30, 30],
          star: [25, 25],
          name: { x: 30, y: 20, angle: 0, size: 14 },
        },
      },
      coastTags: [],
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/maps/custom_test')) {
        return new Response(JSON.stringify(manifest), { status: 200 });
      }
      if (url.endsWith('/nodes')) {
        return new Response(JSON.stringify(nodes), { status: 200 });
      }
      if (url.endsWith('/geometry')) {
        return new Response(JSON.stringify(geometry), { status: 200 });
      }
      if (url.endsWith('/style')) {
        return new Response(JSON.stringify(style), { status: 200 });
      }
      if (url.endsWith('/art/fg.svg')) {
        return new Response(
          '<svg viewBox="0 0 800 600"><path d="M0,0" /></svg>',
          {
            status: 200,
          },
        );
      }
      if (url.endsWith('/art/flags/france.svg')) {
        return new Response(
          '<svg viewBox="0 0 60 40"><rect width="60" height="40" /></svg>',
          {
            status: 200,
          },
        );
      }
      return new Response('Not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const pack = await fetchMapPack('custom_test');
    expect(pack.viewBoxString).toBe('0 0 800 600');
    expect(pack.art.background).toEqual({
      kind: 'image',
      url: '/api/maps/custom_test/art/bg.png',
    });
    expect(pack.art.foreground).toEqual({
      kind: 'svg',
      svg: '<svg viewBox="0 0 800 600"><path d="M0,0" /></svg>',
    });
    expect(pack.flags.FRANCE).toEqual({
      kind: 'svg',
      svg: '<svg viewBox="0 0 60 40"><rect width="60" height="40" /></svg>',
    });
    expect(pack.openings).toEqual([]);

    const callCount = fetchMock.mock.calls.length;
    const cached = await fetchMapPack('custom_test');
    expect(cached).toBe(pack);
    expect(fetchMock).toHaveBeenCalledTimes(callCount);
  });

  it("tags flags and relative art with the pack's version from the manifest", async () => {
    const v = 'abc123';
    const manifest = {
      schemaVersion: 1,
      id: 'versioned',
      version: '1.0.0',
      name: 'Versioned',
      viewBox: { x: 0, y: 0, width: 10, height: 10 },
      victoryCenters: 1,
      startSeason: 'Spring',
      startYear: 1901,
      layers: {
        nodes: `/api/maps/versioned/nodes?v=${v}`,
        geometry: `/api/maps/versioned/geometry?v=${v}`,
        style: `/api/maps/versioned/style?v=${v}`,
        art: {
          background: {
            kind: 'svg',
            asset: `/api/maps/versioned/art/bg.svg?v=${v}`,
          },
          foreground: { kind: 'svg', asset: 'art/fg.svg' },
        },
      },
    };
    const nodes = {
      powers: [
        {
          id: 'FRANCE',
          name: 'France',
          shortName: 'France',
          adjective: 'French',
        },
      ],
      provinces: {},
      startingUnits: [],
    };
    const style = {
      theme: {},
      typography: {},
      powers: {
        FRANCE: {
          color: '#000',
          fillColor: '#000',
          borderColor: '#000',
          lightBg: '#000',
          flag: { kind: 'svg', asset: 'art/flags/france.svg' },
        },
      },
      provinces: {},
      coastTags: [],
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://localhost');
      const body: Record<string, unknown> = {
        '/api/maps/versioned': manifest,
        '/api/maps/versioned/nodes': nodes,
        '/api/maps/versioned/geometry': { provinces: {}, impassableShapes: [] },
        '/api/maps/versioned/style': style,
      };
      if (url.pathname in body) {
        return new Response(JSON.stringify(body[url.pathname]), {
          status: 200,
        });
      }
      return new Response('<svg viewBox="0 0 1 1"></svg>', { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    await fetchMapPack('versioned');
    const urls = fetchMock.mock.calls.map(([input]) => String(input));
    expect(urls).toContainEqual(
      expect.stringMatching(/\/art\/flags\/france\.svg\?v=abc123$/),
    );
    expect(urls).toContainEqual(
      expect.stringMatching(/\/art\/fg\.svg\?v=abc123$/),
    );
    expect(urls).toContainEqual(
      expect.stringMatching(/\/art\/bg\.svg\?v=abc123$/),
    );
  });

  it('propagates HTTP errors when loading fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('Missing', { status: 404 })),
    );
    await expect(fetchMapPack('missing_pack')).rejects.toThrow(/404/);
  });
});
