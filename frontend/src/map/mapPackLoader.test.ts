// @vitest-environment jsdom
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
      svg: '<svg viewBox="0 0 800 600"><path d="M0,0"/></svg>',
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
          light: { kind: 'image', asset: 'art/light.webp', tileSize: 256 },
          snowSpring: { kind: 'image', asset: 'art/snow.webp' },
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

    const pack = await fetchMapPack('versioned');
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
    // A painted look's pictures are not fetched with the pack, only named
    expect(pack.art.light).toEqual({
      kind: 'image',
      url: expect.stringMatching(/\/art\/light\.webp\?v=abc123$/),
      tileSize: 256,
    });
    expect(pack.art.snowSpring).toMatchObject({
      url: expect.stringMatching(/\/art\/snow\.webp\?v=abc123$/),
    });
    expect(urls.some((url) => url.includes('.webp'))).toBe(false);
  });

  it('fetches flags in parallel with layers when manifest.layers.flags is present', async () => {
    const manifest = {
      schemaVersion: 1,
      id: 'parallel_test',
      version: '1.0.0',
      name: 'Parallel Test',
      viewBox: { x: 0, y: 0, width: 100, height: 100 },
      victoryCenters: 1,
      startSeason: 'Spring',
      startYear: 1901,
      layers: {
        nodes: '/api/maps/parallel_test/nodes?v=v1',
        geometry: '/api/maps/parallel_test/geometry?v=v1',
        style: '/api/maps/parallel_test/style?v=v1',
        art: {},
        flags: {
          FRANCE: {
            kind: 'svg',
            asset: '/api/maps/parallel_test/art/flags/france.svg?v=v1',
          },
        },
      },
    };
    let resolveGeometry!: (r: Response) => void;
    const geometryDeferred = new Promise<Response>((resolve) => {
      resolveGeometry = resolve;
    });
    const startedUrls: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        startedUrls.push(url);
        if (url.endsWith('/maps/parallel_test')) {
          return new Response(JSON.stringify(manifest), { status: 200 });
        }
        if (url.includes('/geometry')) {
          return geometryDeferred;
        }
        if (url.includes('/nodes')) {
          return new Response(
            JSON.stringify({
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
            }),
            { status: 200 },
          );
        }
        if (url.includes('/style')) {
          return new Response(
            JSON.stringify({
              theme: {},
              typography: {},
              powers: {
                FRANCE: {
                  color: '#000',
                  fillColor: '#000',
                  borderColor: '#000',
                  lightBg: '#000',
                },
              },
              provinces: {},
              coastTags: [],
            }),
            { status: 200 },
          );
        }
        return new Response('<svg viewBox="0 0 1 1"></svg>', { status: 200 });
      }),
    );

    const packPromise = fetchMapPack('parallel_test');
    // Wait until geometry and flag fetches have both started before geometry resolves.
    await vi.waitFor(() => {
      expect(startedUrls.some((u) => u.includes('/art/flags/france.svg'))).toBe(
        true,
      );
    });
    expect(startedUrls.some((u) => u.includes('/geometry'))).toBe(true);

    resolveGeometry(
      new Response(JSON.stringify({ provinces: {}, impassableShapes: [] }), {
        status: 200,
      }),
    );
    const pack = await packPromise;
    expect(pack.flags.FRANCE?.kind).toBe('svg');
  });

  it('propagates HTTP errors when loading fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('Missing', { status: 404 })),
    );
    await expect(fetchMapPack('missing_pack')).rejects.toThrow(/404/);
  });
});
