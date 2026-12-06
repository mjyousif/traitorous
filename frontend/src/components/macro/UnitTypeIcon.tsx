import { type BoardUnitMark, isThemePiece } from '../../utils/themePieces';
import { getPieceFrame, MapPiece } from '../MapPiece';

const CLASSIC_FRAME = getPieceFrame('classic');

/** The viewBox a unit icon with these marks is drawn in. */
export function unitMarkViewBox(mark: BoardUnitMark): string {
  return isThemePiece(mark) ? '-19 -19 38 38' : '-21 -21 42 42';
}

/**
 * A unit's piece for an icon: a classic token with these marks, or a theme's own piece (a
 * 1901 block, an Aero bubble) when the marks are a theme's, as on the map.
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
  return (
    <MapPiece
      style={isThemePiece(mark) ? mark : 'classic'}
      mark={mark}
      unitType={unitType}
      color={color}
      frame={isThemePiece(mark) ? getPieceFrame(mark) : CLASSIC_FRAME}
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
      <svg
        width={size}
        height={size}
        viewBox={unitMarkViewBox(unitMark)}
        aria-hidden="true"
      >
        <UnitMarkPiece unitType={unitType} mark={unitMark} color={color} />
      </svg>
    </span>
  );
}
