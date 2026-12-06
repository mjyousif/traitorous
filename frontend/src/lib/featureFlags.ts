import { apiUrl } from './api';

/**
 * The DMCA designated agent registered with the US Copyright Office. The Terms of Service names
 * it so rights holders know where to send takedown notices. The server sends it only once both
 * values are configured, and hosted Map Studio stays off until then.
 */
export interface CopyrightAgent {
  email: string;
  /** The Copyright Office's designation number, e.g. `DMCA-1234567`. */
  designation: string;
}

export interface FeatureFlags {
  mapStudio: boolean;
  copyrightAgent: CopyrightAgent | null;
}

export const DEFAULT_FEATURE_FLAGS: FeatureFlags = {
  mapStudio: false,
  copyrightAgent: null,
};

function readCopyrightAgent(raw: unknown): CopyrightAgent | null {
  if (!raw || typeof raw !== 'object') return null;
  const { email, designation } = raw as Record<string, unknown>;
  if (typeof email !== 'string' || typeof designation !== 'string') return null;
  if (!email.includes('@') || !/^DMCA-\d+$/.test(designation)) return null;
  return { email, designation };
}

/** Fetches runtime feature flags from `/api/features`, failing closed on any error. */
export async function fetchFeatureFlags(): Promise<FeatureFlags> {
  try {
    const res = await fetch(apiUrl('/features'), { cache: 'no-store' });
    if (!res.ok) return { ...DEFAULT_FEATURE_FLAGS };
    const data = (await res.json()) as {
      map_studio?: unknown;
      copyright_agent?: unknown;
    } | null;
    return {
      mapStudio: data?.map_studio === true,
      copyrightAgent: readCopyrightAgent(data?.copyright_agent),
    };
  } catch {
    return { ...DEFAULT_FEATURE_FLAGS };
  }
}
