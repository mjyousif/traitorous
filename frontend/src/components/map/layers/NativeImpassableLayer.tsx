import type React from 'react';
import { memo, useId } from 'react';
import { useMapPack } from '../../../map/mapPackStore';
import type { ImpassableShape } from '../../../types/mapPack';

/**
 * Renders hatched diagonal stripes over impassable terrain when a Map Pack has no hand-drawn
 * foreground artwork covering neutral mountains/regions.
 */
export const NativeImpassableLayer: React.FC = memo(() => {
  const { allProvinceGeometries, art, impassableShapes, nodes, style } =
    useMapPack();
  const patternId = useId();
  const useNative = style.theme.renderNativeBorders ?? !art.foreground;
  if (!useNative) return null;

  const shapes: ImpassableShape[] =
    impassableShapes.length > 0
      ? impassableShapes
      : allProvinceGeometries
          .filter((g) => nodes.provinces[g.id]?.type === 'IMPASSABLE')
          .map((g) => ({ id: g.id, kind: 'path' as const, geometry: g.path }));

  if (shapes.length === 0) return null;

  const stripeColor = style.theme.impassableStripeColor ?? '#000000';
  const stripeOpacity = style.theme.impassableStripeOpacity ?? 0.14;

  return (
    <g
      data-testid="native-impassable-layer"
      pointerEvents="none"
      aria-hidden="true"
    >
      <defs>
        <pattern
          id={patternId}
          width={8}
          height={8}
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          {!art.background && (
            <rect width={8} height={8} fill={style.theme.neutralFill} />
          )}
          <rect
            width={4}
            height={8}
            fill={stripeColor}
            fillOpacity={stripeOpacity}
          />
        </pattern>
      </defs>
      {shapes.map((shape) =>
        shape.kind === 'polygon' ? (
          <polygon
            key={shape.id}
            points={shape.geometry}
            transform={shape.transform}
            fill={`url(#${patternId})`}
            stroke={style.theme.borderColor ?? '#2f2a24'}
            strokeWidth={style.theme.borderWidth ?? 1.2}
          />
        ) : (
          <path
            key={shape.id}
            d={shape.geometry}
            transform={shape.transform}
            fill={`url(#${patternId})`}
            stroke={style.theme.borderColor ?? '#2f2a24'}
            strokeWidth={style.theme.borderWidth ?? 1.2}
          />
        ),
      )}
    </g>
  );
});
