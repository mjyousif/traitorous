import type React from 'react';
import { useId } from 'react';
import type { ImpassableShape } from '../../types/mapPack';
import styles from './MiniMap.module.css';

function Shapes({
  shapes,
  fill,
  className,
  style,
}: {
  shapes: readonly ImpassableShape[];
  fill?: string;
  className?: string;
  style?: React.CSSProperties;
}) {
  return shapes.map((shape) => {
    const common = {
      transform: shape.transform,
      className,
      fill,
      style,
      'data-impassable-id': shape.id,
    };
    return shape.kind === 'path' ? (
      <path key={shape.id} d={shape.geometry} {...common} />
    ) : (
      <polygon key={shape.id} points={shape.geometry} {...common} />
    );
  });
}

/**
 * Land nobody can enter (e.g. Iceland, Ireland, Switzerland, Cyprus and small islands): a flat
 * colour of its own, so it never reads as neutral land a player could move into. With `striped`
 * the board's faint stripes go on top, as the board draws them.
 */
export const ImpassableLand: React.FC<{
  shapes: readonly ImpassableShape[];
  striped: boolean;
  /** The look's stone (`impassableFill`); absent keeps the sheet's pale stone. */
  fill?: string;
  /** The look's stripe ink and strength, as the board draws them. */
  stripeColor?: string;
  stripeOpacity?: number;
}> = ({
  shapes,
  striped,
  fill,
  stripeColor = '#000000',
  stripeOpacity = 0.1,
}) => {
  const pattern = `mini-map-stripes-${useId().replace(/:/g, '')}`;
  return (
    <g data-testid="mini-map-impassable">
      {striped && (
        <defs>
          {/* The board's `impassableStripes`: 16-unit tiles turned 35 degrees. */}
          <pattern
            id={pattern}
            width="16"
            height="16"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(35)"
          >
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="16"
              stroke={stripeColor}
              strokeOpacity={stripeOpacity}
              strokeWidth="18"
            />
          </pattern>
        </defs>
      )}
      <Shapes
        shapes={shapes}
        className={styles.impassable}
        style={fill ? { fill } : undefined}
      />
      {striped && (
        <Shapes
          shapes={shapes}
          className={styles.impassableStripes}
          fill={`url(#${pattern})`}
        />
      )}
    </g>
  );
};
