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
  it('reads map_studio=true from /api/features with no-store cache', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ map_studio: true }),
    });
    const flags = await fetchFeatureFlags();
    expect(flags).toEqual({
      mapStudio: true,
      mapArtUploads: false,
      aeroTheme: false,
      copyrightAgent: null,
    });
    expect(mockFetch).toHaveBeenCalledWith('/api/features', {
      cache: 'no-store',
    });
  });

  it('reads map_studio=false and rejects non-boolean payloads', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ map_studio: false }),
    });
    expect(await fetchFeatureFlags()).toEqual(DEFAULT_FEATURE_FLAGS);

    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ map_studio: 'true' }),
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
        map_art_uploads: true,
        copyright_agent: AGENT,
      }),
    });
    expect(await fetchFeatureFlags()).toEqual({
      mapStudio: true,
      mapArtUploads: true,
      aeroTheme: false,
      copyrightAgent: AGENT,
    });

    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        map_studio: false,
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
