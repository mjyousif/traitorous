/**
 * The look a player picked for each map, by map id (a display preference). A map they never
 * picked for is absent, so it follows that map's default look.
 */
export type MapLookChoices = Record<string, string>;

// The same id rules the backend applies to map ids and look ids
const MAP_ID = /^[a-z0-9_-]{1,64}$/;
const LOOK_ID = /^[a-z][a-z0-9_-]{0,31}$/;
// Far more maps than exist; it only keeps an edited value from growing without bound
const MAX_CHOICES = 64;

/** Keeps each well-formed `mapId: lookId` pair and drops anything else. */
export function sanitizeMapLooks(raw: unknown): MapLookChoices {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: MapLookChoices = {};
  for (const [mapId, lookId] of Object.entries(raw)) {
    if (Object.keys(result).length >= MAX_CHOICES) break;
    if (
      MAP_ID.test(mapId) &&
      typeof lookId === 'string' &&
      LOOK_ID.test(lookId)
    ) {
      result[mapId] = lookId;
    }
  }
  return result;
}
