import { cleanSvg } from '../../../map/cleanSvg';

/** One run of the border between two land provinces. */
export interface LandBorder {
  between: [string, string];
  d: string;
}

const PATH = /<path\b[^>]*>/g;
const BETWEEN = /\bdata-between="([^" ]+) ([^" ]+)"/;
const D = /\sd="([^"]+)"/;

let last: { svg: string; borders: LandBorder[] } | null = null;

/** The runs of a look's `borders` art. A path that does not name two provinces is skipped. */
export function parseLandBorders(svg: string | null): LandBorder[] {
  if (!svg) return [];
  if (last?.svg === svg) return last.borders;
  const borders = (cleanSvg(svg).match(PATH) ?? []).flatMap((tag) => {
    const between = BETWEEN.exec(tag);
    const d = D.exec(tag);
    return between && d
      ? [{ between: [between[1], between[2]] as [string, string], d: d[1] }]
      : [];
  });
  last = { svg, borders };
  return borders;
}
