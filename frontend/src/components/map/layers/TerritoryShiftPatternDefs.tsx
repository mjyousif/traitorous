import { useMapPack } from '../../../map/mapPackStore';
import type { Power } from '../../../types/diplomacy';
import type { LoadedMapPack } from '../../../types/mapPack';
import type { TerritoryShiftPattern } from '../../../utils/historyOwnershipChanges';

function stripeColor(
  pack: LoadedMapPack,
  power: Power | null,
): { fill: string; opacity: number } {
  if (!power) return { fill: pack.style.theme.neutralFill, opacity: 0.25 };
  const meta = pack.powerMeta[power];
  const pStyle = pack.powerStyles[power];
  return {
    fill: meta?.fillColor ?? pack.style.theme.neutralFill,
    opacity: pStyle?.shiftOpacity ?? pack.style.theme.defaultShiftOpacity,
  };
}

/** SVG diagonal stripe patterns showing before/after ownership on changed territories. */
export function TerritoryShiftPatternDefs({
  patterns,
}: {
  patterns: readonly TerritoryShiftPattern[];
}) {
  const pack = useMapPack();
  return (
    <>
      {patterns.map((pat) => {
        const prev = stripeColor(pack, pat.prevPower);
        const next = stripeColor(pack, pat.nextPower);
        return (
          <pattern
            key={pat.id}
            id={pat.id}
            width="14"
            height="14"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
            data-testid="territory-shift-pattern"
          >
            <rect
              x="0"
              y="0"
              width="7"
              height="14"
              fill={prev.fill}
              fillOpacity={prev.opacity}
            />
            <rect
              x="7"
              y="0"
              width="7"
              height="14"
              fill={next.fill}
              fillOpacity={next.opacity}
            />
          </pattern>
        );
      })}
    </>
  );
}
