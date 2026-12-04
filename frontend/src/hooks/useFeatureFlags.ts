import { useEffect, useState } from 'react';
import {
  DEFAULT_FEATURE_FLAGS,
  type FeatureFlags,
  fetchFeatureFlags,
} from '../lib/featureFlags';

export interface UseFeatureFlagsResult {
  flags: FeatureFlags;
  ready: boolean;
}

/** Loads runtime server feature flags on mount (fail-closed until resolved). */
export function useFeatureFlags(): UseFeatureFlagsResult {
  const [state, setState] = useState<UseFeatureFlagsResult>({
    flags: DEFAULT_FEATURE_FLAGS,
    ready: false,
  });

  useEffect(() => {
    let cancelled = false;
    void fetchFeatureFlags().then((flags) => {
      if (!cancelled) {
        setState({ flags, ready: true });
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return state;
}
