// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as featureFlagsLib from '../lib/featureFlags';
import { useFeatureFlags } from './useFeatureFlags';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useFeatureFlags', () => {
  it('starts fail-closed before resolving to the server flags', async () => {
    let resolveFlags!: (flags: featureFlagsLib.FeatureFlags) => void;
    vi.spyOn(featureFlagsLib, 'fetchFeatureFlags').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFlags = resolve;
        }),
    );

    const { result } = renderHook(() => useFeatureFlags());
    expect(result.current).toEqual({
      flags: {
        mapStudio: false,
        mapArtUploads: false,
        aeroTheme: false,
        copyrightAgent: null,
      },
      ready: false,
    });

    resolveFlags({
      mapStudio: true,
      mapArtUploads: false,
      aeroTheme: false,
      copyrightAgent: null,
    });
    await waitFor(() =>
      expect(result.current).toEqual({
        flags: {
          mapStudio: true,
          mapArtUploads: false,
          aeroTheme: false,
          copyrightAgent: null,
        },
        ready: true,
      }),
    );
  });

  it('ignores resolution if unmounted before the request settles', async () => {
    let resolveFlags!: (flags: featureFlagsLib.FeatureFlags) => void;
    vi.spyOn(featureFlagsLib, 'fetchFeatureFlags').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFlags = resolve;
        }),
    );

    const { unmount } = renderHook(() => useFeatureFlags());
    unmount();
    resolveFlags({
      mapStudio: true,
      mapArtUploads: false,
      aeroTheme: false,
      copyrightAgent: null,
    });
    await Promise.resolve();
  });
});
