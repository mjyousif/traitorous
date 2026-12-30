import { apiUrl } from './api';

/**
 * The DMCA designated agent registered with the US Copyright Office. The Terms of Service names
 * it so rights holders know where to send takedown notices. The server sends it only once both
 * values are configured.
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
  /** Authoring, validation, and sandbox playtesting in Map Studio (public). */
  mapStudio: boolean;
  /** Publishing/unpublishing custom maps to public multiplayer lobbies (`ENABLE_MAP_STUDIO`). */
  mapStudioPublish: boolean;
  /** Whether players may pick the Frutiger Aero theme (`utils/themeFlags.ts`). */
  aeroTheme: boolean;
  copyrightAgent: CopyrightAgent | null;
}

export const DEFAULT_FEATURE_FLAGS: FeatureFlags = {
  mapStudio: true,
  mapStudioPublish: false,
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
      map_studio_publish?: unknown;
      aero_theme?: unknown;
      copyright_agent?: unknown;
    } | null;
    return {
      mapStudio: data?.map_studio !== false,
      mapStudioPublish: data?.map_studio_publish === true,
      aeroTheme: data?.aero_theme === true,
      copyrightAgent: readCopyrightAgent(data?.copyright_agent),
    };
  } catch {
    return { ...DEFAULT_FEATURE_FLAGS };
  }
}
