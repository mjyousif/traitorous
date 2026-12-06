import type { UnitMark } from '../../utils/displayPrefs';
import { getPieceFrame, MapPiece } from '../MapPiece';

const CLASSIC_FRAME = getPieceFrame('classic');

/**
 * Renders a unit's Army/Fleet icon matching the player's selected Display Settings (`unitMark`).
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
  unitMark?: UnitMark;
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
        viewBox="-21 -21 42 42"
        aria-hidden="true"
      >
        <MapPiece
          style="classic"
          mark={unitMark}
          unitType={unitType}
          color={color}
          frame={CLASSIC_FRAME}
        />
      </svg>
    </span>
  );
}
