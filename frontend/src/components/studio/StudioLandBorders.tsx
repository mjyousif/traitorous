import type { LandBordersDef } from '../../types/mapLook';
import type { StudioDraft } from '../../utils/studio/studioTypes';
import { parseLandBorders } from '../map/layers/landBorders';

export interface StudioLandBordersProps {
  svg: string;
  inks: LandBordersDef;
  draft: StudioDraft;
}

/** Renders the procedural `borders` SVG (`data-between`) inked by `homePower`. */
export function StudioLandBorders({
  svg,
  inks,
  draft,
}: StudioLandBordersProps) {
  const byKind = {
    unowned: [] as string[],
    inside: [] as string[],
    front: [] as string[],
  };
  for (const { between, d } of parseLandBorders(svg)) {
    const ownerA = draft.nodes.provinces[between[0]]?.homePower;
    const ownerB = draft.nodes.provinces[between[1]]?.homePower;
    const kind =
      !ownerA || !ownerB ? 'unowned' : ownerA === ownerB ? 'inside' : 'front';
    byKind[kind].push(d);
  }
  const strokes = [
    ['unowned', inks.unowned],
    ['inside', inks.inside],
    ...inks.front.map((ink) => ['front', ink] as const),
  ] as const;

  return (
    <g
      pointerEvents="none"
      fill="none"
      strokeLinejoin="round"
      strokeLinecap="round"
      data-testid="studio-land-borders"
    >
      {strokes.map(([kind, { color, width }]) => (
        <g
          key={`${kind}${width}`}
          stroke={color}
          strokeWidth={width}
          data-border={kind}
        >
          {byKind[kind].map((d) => (
            <path key={d} d={d} />
          ))}
        </g>
      ))}
    </g>
  );
}
