import { memo } from 'react';
import { useMapPack } from '../../../map/mapPackStore';
import type { Power } from '../../../types/diplomacy';

/** The `<pattern>` id of a power's hatching (drawn only when its style sets `pattern`). */
export function powerHatchId(power: Power): string {
  return `power-hatch-${power}`;
}

/**
 * One `<pattern>` per power whose style sets `pattern` ("hatching and tint"): parallel lines in
 * map units, laid over the power's plain fill by `ProvincePolygon`. A pack without patterns
 * draws nothing here.
 */
export const PowerHatchPatternDefs = memo(() => {
  const { powerStyles } = useMapPack();
  const hatched = Object.entries(powerStyles).filter(
    ([, pStyle]) => pStyle?.pattern,
  );
  if (hatched.length === 0) return null;
  return (
    <defs>
      {hatched.map(([power, pStyle]) => {
        const pattern = pStyle?.pattern ?? {};
        const spacing = pattern.spacing ?? 6;
        return (
          <pattern
            key={power}
            id={powerHatchId(power as Power)}
            width={spacing}
            height={spacing}
            patternUnits="userSpaceOnUse"
            patternTransform={`rotate(${pattern.angle ?? 45})`}
            data-testid="power-hatch-pattern"
          >
            <line
              x1={0}
              y1={0}
              x2={0}
              y2={spacing}
              stroke={pattern.color ?? pStyle?.borderColor}
              strokeWidth={pattern.width ?? 1}
              strokeOpacity={pattern.opacity ?? 0.6}
            />
          </pattern>
        );
      })}
    </defs>
  );
});
