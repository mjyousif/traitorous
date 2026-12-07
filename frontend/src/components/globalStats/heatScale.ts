import type { ProvinceHeat } from '../../types/globalStats';

export type HeatMeasure = 'bounces' | 'captures' | 'dislodgements';

/** A province's place on the heatmap: how often it happens per game, and where that sits. */
export interface HeatCell {
  province: string;
  count: number;
  /** Games the province saw any of the three, which is what passes the privacy floor. */
  games: number;
  /** Times per finished game on this map. */
  rate: number;
  /** 0 for the lowest rate on the map, 1 for the highest. */
  t: number;
}

/**
 * Each province's rate for one measure: its count over every finished game on the map. A
 * province only reaches the list when something happened there, so dividing by its own
 * `games` would rank a province with one bounce in three games with one bounced into every
 * game. Provinces not in `heatmap` (under the floor, or nothing ever happened) get no cell.
 */
export function heatCells(
  heatmap: readonly ProvinceHeat[],
  measure: HeatMeasure,
  totalGames: number,
): Record<string, HeatCell> {
  if (totalGames <= 0) return {};
  const rates = heatmap.map((h) => ({
    province: h.province,
    count: h[measure],
    games: h.games,
    rate: h[measure] / totalGames,
  }));
  const max = Math.max(0, ...rates.map((r) => r.rate));
  return Object.fromEntries(
    rates.map((r) => [r.province, { ...r, t: max > 0 ? r.rate / max : 0 }]),
  );
}

/** The highest rate among the cells, for the legend's top end. */
export function maxRate(cells: Record<string, HeatCell>): number {
  return Math.max(0, ...Object.values(cells).map((c) => c.rate));
}

/**
 * The fill for a cell at `t` in 0..1: a mix of the theme's `--heat-low` and `--heat-high`, so
 * a theme restyles the ramp and the lightness runs one way from end to end.
 */
export function heatFill(t: number): string {
  const pct = Math.round(Math.min(1, Math.max(0, t)) * 100);
  return `color-mix(in oklab, var(--heat-high) ${pct}%, var(--heat-low))`;
}

/** The fill for a province without enough games behind it. */
export const HEAT_NO_DATA = 'var(--heat-none)';

/** "0.42 per game", short enough for the legend and the readout. */
export function formatRate(rate: number): string {
  return `${rate < 0.1 && rate > 0 ? rate.toFixed(3) : rate.toFixed(2)} per game`;
}
