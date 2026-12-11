import type { BoardUnitMark } from '../../utils/themePieces';
import { getPieceFrame, MapPiece } from '../MapPiece';
import { useUnitIconStyle } from '../pieces/themePieceContext';

/** The viewBox a unit icon with these marks is drawn in: tighter around a theme's pieces. */
export function useUnitMarkViewBox(mark: BoardUnitMark): string {
  return useUnitIconStyle(mark) === 'classic'
    ? '-21 -21 42 42'
    : '-19 -19 38 38';
}

/**
 * A unit's piece for an icon: a classic token with these marks, or a theme's own piece (a
 * 1901 block, an Aero bubble) while that theme is on or the marks are a theme's, as on the map.
 */
export function UnitMarkPiece({
  unitType,
  mark,
  color,
}: {
  unitType: 'A' | 'F';
  mark: BoardUnitMark;
  color: string;
}) {
  const style = useUnitIconStyle(mark);
  return (
    <MapPiece
      style={style}
      mark={mark}
      unitType={unitType}
      color={color}
      frame={getPieceFrame(style)}
    />
  );
}

/**
 * Renders a unit's Army/Fleet icon matching the player's selected Display Settings (`unitMark`).
 * A theme's marks come on the theme's own piece (a 1901 block, an Aero bubble), as on the map.
 */
export function UnitTypeIcon({
  unitType,
  unitMark = 'icons',
  color,
  size = 20,
  title,
  testId = 'unit-type-badge',
}: {
  unitType: 'A' | 'F';
  unitMark?: BoardUnitMark;
  color: string;
  size?: number;
  title?: string;
  testId?: string;
}) {
  const viewBox = useUnitMarkViewBox(unitMark);
  return (
    <span
      data-testid={testId}
      data-unit-type={unitType === 'A' ? 'army' : 'fleet'}
      data-unit-mark={unitMark}
      title={title}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
    >
      <svg width={size} height={size} viewBox={viewBox} aria-hidden="true">
        <UnitMarkPiece unitType={unitType} mark={unitMark} color={color} />
      </svg>
    </span>
  );
}
