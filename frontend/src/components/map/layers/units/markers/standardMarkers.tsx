import { PieceHoldOutline, PieceOutline } from '../../../../MapPiece';
import type {
  BuildBannerProps,
  BuildRingProps,
  UnitMarkerSet,
  UnitRingsProps,
} from './markerTypes';

/** The map's own markers, for every piece style the player can pick. */

function Rings({
  frame,
  unitType,
  unitId,
  dislodged,
  disbanding,
  holdRing,
}: UnitRingsProps) {
  return (
    <>
      {dislodged && (
        <g data-testid="dislodged-unit-indicator" data-unit-id={unitId}>
          <PieceOutline
            frame={frame}
            unitType={unitType}
            radius={24}
            fill="rgba(234, 88, 12, 0.28)"
            stroke="#ea580c"
            strokeWidth="3"
            strokeDasharray="5 3"
          />
        </g>
      )}

      {disbanding && (
        <PieceOutline
          frame={frame}
          unitType={unitType}
          radius={24}
          fill="rgba(220, 38, 38, 0.28)"
          stroke="#dc2626"
          strokeWidth="3"
          strokeDasharray="4 3"
        />
      )}

      {/* Only a hold the player chose is ringed; an unordered unit shows nothing */}
      {holdRing && (
        <PieceHoldOutline
          frame={frame}
          unitType={unitType}
          fill="none"
          stroke="#eab308"
          strokeWidth="2.8"
          opacity={0.95}
        />
      )}
    </>
  );
}

function BuildRing({ frame, unitType, empty, highlighted }: BuildRingProps) {
  return (
    <>
      {empty && highlighted && (
        <PieceOutline
          frame={frame}
          radius={28}
          fill="rgba(34, 197, 94, 0.25)"
          stroke="#22c55e"
          strokeWidth="3.5"
        />
      )}
      <PieceOutline
        frame={frame}
        unitType={empty ? undefined : unitType}
        radius={23}
        fill={empty ? 'rgba(100, 116, 139, 0.2)' : 'rgba(22, 163, 74, 0.22)'}
        stroke={empty ? '#64748b' : '#16a34a'}
        strokeWidth="2.6"
        strokeDasharray="5 3"
      />
    </>
  );
}

function BuildBanner({ kind, label }: BuildBannerProps) {
  if (kind === 'build') {
    const width = label.includes('/') ? 64 : 52;
    return (
      <>
        <rect
          x={-width / 2}
          y="-8"
          width={width}
          height="16"
          rx="4"
          fill="#15803d"
          stroke="#fef3c7"
          strokeWidth="1.2"
        />
        <text
          y="3.5"
          textAnchor="middle"
          fill="#ffffff"
          fontSize="8.5"
          fontWeight="800"
        >
          {label}
        </text>
      </>
    );
  }
  const waived = kind === 'waived';
  const width = waived ? 48 : 72;
  return (
    <>
      <rect
        x={-width / 2}
        y="-8"
        width={width}
        height="16"
        rx="4"
        fill="#334155"
        stroke={waived ? '#64748b' : '#cbd5e1'}
        strokeWidth="1.2"
      />
      <text
        y="3.5"
        textAnchor="middle"
        fill={waived ? '#cbd5e1' : '#e2e8f0'}
        fontSize="8.5"
        fontWeight="800"
      >
        {label}
      </text>
    </>
  );
}

export const STANDARD_MARKERS: UnitMarkerSet = {
  Rings,
  Over: null,
  Tag: null,
  disbandingOpacity: 1,
  buildRim: '#4ade80',
  BuildRing,
  BuildBanner,
  HoldBadge: ({ count }) => (
    <>
      <circle r="9" fill="#0f766e" stroke="#fef3c7" strokeWidth="1.5" />
      <text
        y="3.5"
        textAnchor="middle"
        fill="#fff"
        fontSize="10"
        fontWeight="800"
      >
        +{count}
      </text>
    </>
  ),
  IssueBadge: ({ severity }) => (
    <>
      <circle
        r="10.5"
        fill={severity === 'error' ? '#dc2626' : '#f59e0b'}
        stroke="#1e293b"
        strokeWidth="1.8"
      />
      <text
        y="4"
        textAnchor="middle"
        fill="#1e293b"
        fontSize="13"
        fontWeight="900"
      >
        !
      </text>
    </>
  ),
  Banner: ({ kind }) => {
    const disband = kind === 'disband';
    const width = disband ? 72 : 76;
    return (
      <>
        <rect
          x={-width / 2}
          y="-8"
          width={width}
          height="16"
          rx="4"
          fill={disband ? '#dc2626' : '#ea580c'}
          stroke="#fff"
          strokeWidth="1.2"
        />
        <text
          y="3.5"
          textAnchor="middle"
          fill="#fff"
          fontSize="8.5"
          fontWeight="800"
        >
          {disband ? '✕ DISBAND' : 'DISLODGED!'}
        </text>
      </>
    );
  },
};
