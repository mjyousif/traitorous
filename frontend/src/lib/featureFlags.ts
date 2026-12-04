import { apiUrl } from './api';

export interface FeatureFlags {
  mapStudio: boolean;
}

export const DEFAULT_FEATURE_FLAGS: FeatureFlags = {
  mapStudio: false,
};

/** Fetches runtime feature flags from `/api/features`, failing closed on any error. */
export async function fetchFeatureFlags(): Promise<FeatureFlags> {
  try {
    const res = await fetch(apiUrl('/features'), { cache: 'no-store' });
    if (!res.ok) return { ...DEFAULT_FEATURE_FLAGS };
    const data = (await res.json()) as { map_studio?: unknown } | null;
    return {
      mapStudio: data?.map_studio === true,
    };
  } catch {
    return { ...DEFAULT_FEATURE_FLAGS };
  }
}
