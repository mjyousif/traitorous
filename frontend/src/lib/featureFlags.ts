import { apiUrl } from './api';

/**
 * The DMCA designated agent registered with the US Copyright Office. The Terms of Service names
 * it so rights holders know where to send takedown notices. The server sends it only once both
 * values are configured, and a hosted server refuses Map Studio art uploads until then.
 */
export interface CopyrightAgent {
  name: string;
  /** Postal address, as registered. */
  address: string;
  phone: string;
  email: string;
  /** The Copyright Office's designation number, e.g. `DMCA-1234567`. */
  designation: string;
}

export interface FeatureFlags {
  mapStudio: boolean;
  /** Whether Map Studio may upload art (layers, defs, flags). Off when hosted with no DMCA agent. */
  mapArtUploads: boolean;
  /** Whether players may pick the Frutiger Aero theme (`utils/themeFlags.ts`). */
  aeroTheme: boolean;
  copyrightAgent: CopyrightAgent | null;
}

export const DEFAULT_FEATURE_FLAGS: FeatureFlags = {
  mapStudio: false,
  mapArtUploads: false,
  aeroTheme: false,
  copyrightAgent: null,
};

function readCopyrightAgent(raw: unknown): CopyrightAgent | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const fields = ['name', 'address', 'phone', 'email', 'designation'] as const;
  if (!fields.every((key) => typeof record[key] === 'string' && record[key])) {
    return null;
  }
  const agent = Object.fromEntries(
    fields.map((key) => [key, record[key]]),
  ) as unknown as CopyrightAgent;
  if (!agent.email.includes('@') || !/^DMCA-\d+$/.test(agent.designation)) {
    return null;
  }
  return agent;
}

/** Fetches runtime feature flags from `/api/features`, failing closed on any error. */
export async function fetchFeatureFlags(): Promise<FeatureFlags> {
  try {
    const res = await fetch(apiUrl('/features'), { cache: 'no-store' });
    if (!res.ok) return { ...DEFAULT_FEATURE_FLAGS };
    const data = (await res.json()) as {
      map_studio?: unknown;
      map_art_uploads?: unknown;
      aero_theme?: unknown;
      copyright_agent?: unknown;
    } | null;
    return {
      mapStudio: data?.map_studio === true,
      mapArtUploads: data?.map_art_uploads === true,
      aeroTheme: data?.aero_theme === true,
      copyrightAgent: readCopyrightAgent(data?.copyright_agent),
    };
  } catch {
    return { ...DEFAULT_FEATURE_FLAGS };
  }
}
