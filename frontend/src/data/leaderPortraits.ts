import manifest from './leaderPortraits.json';

export interface LeaderPortrait {
  id: string;
  name: string;
  role: string;
  country: string;
  source_url: string;
  author: string;
  license: string;
}

export const LEADER_PORTRAITS: readonly LeaderPortrait[] = manifest;

export function portraitUrl(id: string): string {
  return `/portraits/${id}.jpg`;
}

/** The portrait id behind a stored `avatar_url`, or null for any other avatar. */
export function portraitIdFromUrl(
  url: string | null | undefined,
): string | null {
  const match = /^\/portraits\/([a-z0-9_]+)\.jpg$/.exec(url ?? '');
  return match ? match[1] : null;
}

/** Portraits grouped by country, keeping the manifest's order. */
export function groupPortraitsByCountry(
  portraits: readonly LeaderPortrait[] = LEADER_PORTRAITS,
): { country: string; portraits: LeaderPortrait[] }[] {
  const groups = new Map<string, LeaderPortrait[]>();
  for (const p of portraits) {
    groups.set(p.country, [...(groups.get(p.country) ?? []), p]);
  }
  return [...groups].map(([country, list]) => ({ country, portraits: list }));
}
