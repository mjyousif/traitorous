import type { ReactNode } from 'react';
import { PieceOutline } from '../../../../MapPiece';
import type {
  BuildBannerProps,
  BuildRingProps,
  UnitMarkerSet,
  UnitRingsProps,
} from './markerTypes';

/**
 * Frutiger Aero's markers, glass and glow: a hold is a ring of glass beads, a dislodged
 * bubble sits in an orange glass ring, and a disbanding one is popping (a dashed red ring,
 * burst lines, the bubble faded). Badges are glossy drops and banners glossy pills. Nothing
 * is drawn under the bubble, so nothing shows through it.
 */

const SANS = '"Segoe UI", "Frutiger", "Helvetica Neue", Arial, sans-serif';

/** Beads spaced evenly round a circle of `radius` (a classic token's size) on `frame`. */
function Beads({
  frame,
  radius,
  count,
  r,
  fill,
  stroke,
}: {
  frame: UnitRingsProps['frame'];
  radius: number;
  count: number;
  r: number;
  fill: string;
  stroke: string;
}) {
  const ring = radius * frame.ringScale;
  return (
    <g transform={`translate(${frame.center.x}, ${frame.center.y})`}>
      {Array.from({ length: count }, (_, i) => {
        const a = (2 * Math.PI * i) / count;
        const x = Math.cos(a) * ring;
        const y = Math.sin(a) * ring;
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: beads are fixed and never reorder
          <g key={i} transform={`translate(${x.toFixed(2)}, ${y.toFixed(2)})`}>
            <circle r={r} fill={fill} stroke={stroke} strokeWidth="0.8" />
            <circle cx={-r * 0.35} cy={-r * 0.35} r={r * 0.35} fill="#ffffff" />
          </g>
        );
      })}
    </g>
  );
}

/** Short lines bursting out round a popping bubble. */
function Burst({ frame }: { frame: UnitRingsProps['frame'] }) {
  const inner = 25 * frame.ringScale;
  const outer = 30 * frame.ringScale;
  const d = Array.from({ length: 8 }, (_, i) => {
    const a = (2 * Math.PI * (i + 0.5)) / 8;
    const c = Math.cos(a);
    const s = Math.sin(a);
    return `M${(c * inner).toFixed(2)} ${(s * inner).toFixed(2)}L${(c * outer).toFixed(2)} ${(s * outer).toFixed(2)}`;
  }).join('');
  return (
    <path
      d={d}
      transform={`translate(${frame.center.x}, ${frame.center.y})`}
      stroke="#ef4444"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
  );
}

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
      {dislodged && !disbanding && (
        <g data-testid="dislodged-unit-indicator" data-unit-id={unitId}>
          <PieceOutline
            frame={frame}
            unitType={unitType}
            radius={24}
            fill="none"
            stroke="#fb923c"
            strokeOpacity="0.85"
            strokeWidth="3.6"
          />
          <PieceOutline
            frame={frame}
            unitType={unitType}
            radius={25}
            fill="none"
            stroke="#ffffff"
            strokeOpacity="0.75"
            strokeWidth="1"
            strokeDasharray="14 60"
            strokeLinecap="round"
          />
        </g>
      )}
      {disbanding && (
        <g
          data-testid={dislodged ? 'dislodged-unit-indicator' : undefined}
          data-unit-id={unitId}
        >
          <PieceOutline
            frame={frame}
            unitType={unitType}
            radius={23}
            fill="none"
            stroke="#ef4444"
            strokeWidth="2.2"
            strokeDasharray="3 3"
          />
          <Burst frame={frame} />
        </g>
      )}
      {holdRing && (
        <Beads
          frame={frame}
          radius={23}
          count={14}
          r={2.3}
          fill="rgba(255, 255, 255, 0.7)"
          stroke="#38bdf8"
        />
      )}
    </>
  );
}

/** A glossy round badge: its colour, a white rim and a highlight across the top. */
function GlossBadge({
  r,
  color,
  children,
}: {
  r: number;
  color: string;
  children: ReactNode;
}) {
  return (
    <>
      <circle r={r} fill={color} stroke="#ffffff" strokeWidth="1.4" />
      <ellipse
        cy={-r * 0.45}
        rx={r * 0.7}
        ry={r * 0.4}
        fill="#ffffff"
        fillOpacity="0.45"
      />
      {children}
    </>
  );
}

/** A glossy pill with a white rim and a highlight along its top, sized to its text. */
function GlossPill({ text, color }: { text: string; color: string }) {
  const width = Math.round(text.length * 6.2 + 16);
  return (
    <>
      <rect
        x={-width / 2}
        y="-8.5"
        width={width}
        height="17"
        rx="8.5"
        fill={color}
        stroke="#ffffff"
        strokeWidth="1.3"
      />
      <rect
        x={-width / 2 + 4}
        y="-7"
        width={width - 8}
        height="6.5"
        rx="3.25"
        fill="#ffffff"
        fillOpacity="0.4"
      />
      <text
        y="3.6"
        textAnchor="middle"
        fill="#ffffff"
        fontSize="9.5"
        fontWeight="700"
        fontFamily={SANS}
      >
        {text}
      </text>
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
          fill="rgba(52, 211, 153, 0.2)"
          stroke="#34d399"
          strokeWidth="3"
        />
      )}
      <PieceOutline
        frame={frame}
        unitType={empty ? undefined : unitType}
        radius={23}
        fill={empty ? 'rgba(255, 255, 255, 0.22)' : 'rgba(16, 185, 129, 0.16)'}
        stroke={empty ? '#94a3b8' : '#10b981'}
        strokeOpacity={empty ? '0.8' : '0.9'}
        strokeWidth="2.6"
        strokeDasharray="6 4"
      />
    </>
  );
}

function BuildBanner({ kind, label }: BuildBannerProps) {
  const color =
    kind === 'build' ? '#059669' : kind === 'waived' ? '#64748b' : '#475569';
  return <GlossPill text={label} color={color} />;
}

export const GLASS_MARKERS: UnitMarkerSet = {
  Rings,
  Over: null,
  disbandingOpacity: 0.5,
  buildRim: '#34d399',
  BuildRing,
  BuildBanner,
  HoldBadge: ({ count }) => (
    <GlossBadge r={9} color="#0d9488">
      <text
        y="3.5"
        textAnchor="middle"
        fill="#ffffff"
        fontSize="10"
        fontWeight="700"
        fontFamily={SANS}
      >
        +{count}
      </text>
    </GlossBadge>
  ),
  IssueBadge: ({ severity }) => (
    <GlossBadge r={10} color={severity === 'error' ? '#ef4444' : '#f59e0b'}>
      <text
        y="4.4"
        textAnchor="middle"
        fill="#ffffff"
        fontSize="13"
        fontWeight="800"
        fontFamily={SANS}
      >
        !
      </text>
    </GlossBadge>
  ),
  Banner: ({ kind }) =>
    kind === 'disband' ? (
      <GlossPill text="Disband" color="#ef4444" />
    ) : (
      <GlossPill text="Dislodged" color="#f97316" />
    ),
  Tag: ({ text }) => <GlossPill text={text} color="#e11d48" />,
};
