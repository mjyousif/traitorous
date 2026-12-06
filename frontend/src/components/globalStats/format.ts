/** Display helpers shared by the Statistics page's panels. */

const SEASON_NAMES: Record<string, string> = {
  S: 'Spring',
  F: 'Fall',
  W: 'Winter',
};

/** A season initial as the record keys it (`S`, `F`) to its name. */
export function seasonName(initial: string): string {
  return SEASON_NAMES[initial] ?? initial;
}

/** A 0..1 rate as a whole percentage (`0.4286` → `43%`). */
export function formatPercent(rate: number): string {
  return `${Math.round(rate * 100)}%`;
}

/** An average to one decimal place, without a trailing `.0`. */
export function formatAverage(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}
