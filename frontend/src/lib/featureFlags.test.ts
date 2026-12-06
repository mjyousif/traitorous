import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_FEATURE_FLAGS, fetchFeatureFlags } from './featureFlags';

const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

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
    expect(flags).toEqual({ mapStudio: true });
    expect(mockFetch).toHaveBeenCalledWith('/api/features', {
      cache: 'no-store',
    });
  });

  it('reads map_studio=false and rejects non-boolean payloads', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ map_studio: false }),
    });
    expect(await fetchFeatureFlags()).toEqual({ mapStudio: false });

    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ map_studio: 'true' }),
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
