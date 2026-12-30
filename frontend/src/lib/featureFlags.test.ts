import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_FEATURE_FLAGS, fetchFeatureFlags } from './featureFlags';

const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

const AGENT = {
  name: 'Copyright Agent',
  address: 'PO Box 1, Springfield, IL 62701, USA',
  phone: '+1 555 0100',
  email: 'copyright@example.com',
  designation: 'DMCA-1234567',
};

afterEach(() => {
  mockFetch.mockReset();
});

describe('fetchFeatureFlags', () => {
  it('reads map_studio and map_studio_publish from /api/features with no-store cache', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ map_studio: true, map_studio_publish: true }),
    });
    const flags = await fetchFeatureFlags();
    expect(flags).toEqual({
      mapStudio: true,
      mapStudioPublish: true,
      aeroTheme: false,
      copyrightAgent: null,
    });
    expect(mockFetch).toHaveBeenCalledWith('/api/features', {
      cache: 'no-store',
    });
  });

  it('keeps mapStudio public by default and fails mapStudioPublish closed on non-booleans', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ map_studio: false, map_studio_publish: false }),
    });
    expect(await fetchFeatureFlags()).toEqual({
      mapStudio: false,
      mapStudioPublish: false,
      aeroTheme: false,
      copyrightAgent: null,
    });

    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ map_studio: 'true', map_studio_publish: 'true' }),
    });
    expect(await fetchFeatureFlags()).toEqual(DEFAULT_FEATURE_FLAGS);
  });

  it('reads aero_theme strictly', async () => {
    for (const [sent, read] of [
      [true, true],
      [false, false],
      ['true', false],
    ]) {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ aero_theme: sent }),
      });
      expect((await fetchFeatureFlags()).aeroTheme).toBe(read);
    }
  });

  it('reads a well-formed copyright agent and drops a malformed one', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        map_studio: true,
        map_studio_publish: true,
        copyright_agent: AGENT,
      }),
    });
    expect(await fetchFeatureFlags()).toEqual({
      mapStudio: true,
      mapStudioPublish: true,
      aeroTheme: false,
      copyrightAgent: AGENT,
    });

    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        map_studio: true,
        map_studio_publish: false,
        copyright_agent: { ...AGENT, phone: 7 },
      }),
    });
    expect(await fetchFeatureFlags()).toEqual(DEFAULT_FEATURE_FLAGS);
  });

  it('fails closed on HTTP errors, invalid JSON, or network errors', async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 500 });
    expect(await fetchFeatureFlags()).toEqual(DEFAULT_FEATURE_FLAGS);

    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => {
        throw new SyntaxError('bad json');
      },
    });
    expect(await fetchFeatureFlags()).toEqual(DEFAULT_FEATURE_FLAGS);

    mockFetch.mockRejectedValueOnce(new Error('offline'));
    expect(await fetchFeatureFlags()).toEqual(DEFAULT_FEATURE_FLAGS);
  });
});
