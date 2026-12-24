import { memo, useMemo } from 'react';
import { useMapPack } from '../../../map/mapPackStore';
import type { Power, ProvinceInfo } from '../../../types/diplomacy';
import type { BorderInk } from '../../../types/mapPack';
import { useLandOwners } from '../hooks/useLandOwners';
import { parseLandBorders } from './landBorders';

type BorderKind = 'unowned' | 'inside' | 'front';

/**
 * The look's borders between land provinces (`borders` art), inked by who holds the two sides:
 * fine inside one power's land, heavy where two powers meet. A look without that art draws
 * nothing here and keeps its borders in the foreground art.
 */
export const LandBordersLayer = memo(
  ({
    provinces,
    ownership,
  }: {
    provinces: Record<string, ProvinceInfo>;
    ownership: Record<string, Power>;
  }) => {
    const { art, style } = useMapPack();
    const { owners } = useLandOwners(provinces, ownership);
    const inks = style.theme.landBorders;
    const svg = art.borders?.kind === 'svg' ? art.borders.svg : null;

    const runs = useMemo(() => {
      const byKind: Record<BorderKind, string[]> = {
        unowned: [],
        inside: [],
        front: [],
      };
      for (const { between, d } of parseLandBorders(svg)) {
        const [a, b] = between.map((id) => owners[id]);
        byKind[!a || !b ? 'unowned' : a === b ? 'inside' : 'front'].push(d);
      }
      return byKind;
    }, [svg, owners]);

    if (!svg || !inks) return null;
    // Fronts last, over the ends of the finer borders that meet them.
    const strokes: [BorderKind, BorderInk][] = [
      ['unowned', inks.unowned],
      ['inside', inks.inside],
      ...inks.front.map((ink): [BorderKind, BorderInk] => ['front', ink]),
    ];
    return (
      <g
        pointerEvents="none"
        fill="none"
        strokeLinejoin="round"
        strokeLinecap="round"
        data-testid="land-borders"
      >
        {strokes.map(([kind, { color, width }]) => (
          <g
            key={`${kind}${width}`}
            stroke={color}
            strokeWidth={width}
            data-border={kind}
          >
            {runs[kind].map((d) => (
              <path key={d} d={d} />
            ))}
          </g>
        ))}
      </g>
    );
  },
);
