import { PieceHoldOutline, PieceOutline } from '../../../../MapPiece';
import type {
  BuildBannerProps,
  BuildRingProps,
  UnitMarkerSet,
  UnitRingsProps,
} from './markerTypes';

/**
 * The 1901 theme's markers, ink and brass: a hold is a double gold frame, a unit that lost
 * its province gets a broken, hand-inked red frame and a crack through its block, a
 * disbanding one has an X struck through it, and their tag is a torn, scorched paper slip.
 * Supports are counted on a brass coin and trouble is a drop of red wax.
 */

const INK_RED = '#9b1c1c';
const GOLD = '#c9a227';
const PAPER = '#efe2c4';
const SCORCH = '#3b2412';
const SERIF = '"IM Fell English SC", "Palatino Linotype", Georgia, serif';
const SLIP_FONT = '"EB Garamond", "Palatino Linotype", Georgia, serif';
const SLIP_BASE_WIDTH = 66;

/** A dash pattern with uneven gaps, like a frame inked by hand with a dry nib. */
const BROKEN_INK = '11 2 5 3 14 2.5 3 2';

function Rings({
  frame,
  unitType,
  unitId,
  dislodged,
  disbanding,
  holdRing,
}: UnitRingsProps) {
  const trouble = dislodged || disbanding;
  return (
    <>
      {trouble && (
        <g
          data-testid={dislodged ? 'dislodged-unit-indicator' : undefined}
          data-unit-id={unitId}
        >
          <PieceOutline
            frame={frame}
            unitType={unitType}
            radius={24}
            fill="rgba(120, 20, 10, 0.18)"
            stroke={INK_RED}
            strokeWidth="2.6"
            strokeDasharray={BROKEN_INK}
          />
          <PieceOutline
            frame={frame}
            unitType={unitType}
            radius={26.5}
            fill="none"
            stroke={INK_RED}
            strokeOpacity="0.55"
            strokeWidth="1"
            strokeDasharray="3 6 9 4"
          />
        </g>
      )}
      {holdRing && (
        <g>
          <PieceHoldOutline
            frame={frame}
            unitType={unitType}
            fill="none"
            stroke={GOLD}
            strokeWidth="1.6"
          />
          <PieceOutline
            frame={frame}
            unitType={unitType}
            radius={26}
            fill="none"
            stroke={GOLD}
            strokeWidth="1.1"
          />
        </g>
      )}
    </>
  );
}

/** A crack across a dislodged block; an X struck through a disbanding one. */
function Over({ frame, dislodged, disbanding }: UnitRingsProps) {
  const scale = frame.block ?? frame.ringScale;
  if (disbanding) {
    return (
      <g
        transform={`scale(${scale})`}
        stroke={INK_RED}
        strokeLinecap="round"
        fill="none"
      >
        <path d="M-13 -10.5L-6 -4.2L1 1.6L13 10.5" strokeWidth="3" />
        <path d="M13 -10.5L5 -3.6L-1.5 2.4L-13 10.5" strokeWidth="2.6" />
      </g>
    );
  }
  if (!dislodged) return null;
  const crack = 'M-11 -12.5L-7.5 -6.5L-9.5 -2.5L-3.5 1.5L-5 5L2 8.5L1 12.5';
  return (
    <g
      transform={`scale(${scale})`}
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={crack} stroke={PAPER} strokeOpacity="0.5" strokeWidth="2.6" />
      <path d={crack} stroke={SCORCH} strokeWidth="1.4" />
      <path
        d="M-3.5 1.5L3 -1.5M-5 5L-9 7.5"
        stroke={SCORCH}
        strokeWidth="0.9"
      />
    </g>
  );
}

// A strip of paper torn at both ends, its edges ragged.
const SLIP =
  'M-31 -7.5L-24 -8.2L-15 -7.4L-6 -8.3L4 -7.6L13 -8.4L22 -7.6L30 -8L32.5 -4.5L30.5 -1.5' +
  'L33 2L30.8 5.2L31.5 8L23 7.4L14 8.3L5 7.5L-4 8.4L-13 7.6L-22 8.3L-30 7.6L-32.5 4.2' +
  'L-30.2 1L-33 -2.5L-30.5 -5Z';

/** The torn, scorched paper slip under a beaten unit or failed order, fitted to its text. */
function Slip({ text }: { text: string }) {
  const width = Math.max(38, Math.round(text.length * 6.4 + 16));
  const scaleX = width / SLIP_BASE_WIDTH;
  const slipTransform = scaleX === 1 ? undefined : `scale(${scaleX}, 1)`;
  return (
    <>
      <path
        d={SLIP}
        transform={`translate(1.2, 1.6)${scaleX === 1 ? '' : ` scale(${scaleX}, 1)`}`}
        fill="rgba(10, 6, 2, 0.5)"
      />
      <path
        d={SLIP}
        transform={slipTransform}
        fill={PAPER}
        stroke="#6b4a2a"
        strokeWidth="0.6"
      />
      <ellipse
        cx={-29 * scaleX}
        cy="1"
        rx={5 * scaleX}
        ry="7"
        fill={SCORCH}
        fillOpacity="0.35"
      />
      <ellipse
        cx={29.5 * scaleX}
        cy="-1"
        rx={4.5 * scaleX}
        ry="7"
        fill={SCORCH}
        fillOpacity="0.4"
      />
      <ellipse
        cx={18 * scaleX}
        cy="7"
        rx={5 * scaleX}
        ry="1.6"
        fill={SCORCH}
        fillOpacity="0.22"
      />
      <g fill={INK_RED}>
        <circle cx={-20 * scaleX} cy="-4.8" r="1.3" />
        <circle cx={-17.4 * scaleX} cy="-6" r="0.6" />
        <circle cx={21 * scaleX} cy="4.6" r="1" />
        <circle cx={24 * scaleX} cy="2.6" r="0.5" />
        <circle cx={-23 * scaleX} cy="5" r="0.5" />
      </g>
      <text
        y="3.5"
        textAnchor="middle"
        fill={INK_RED}
        fontSize="10"
        fontWeight="700"
        fontFamily={SLIP_FONT}
        style={{ fontVariantNumeric: 'lining-nums' }}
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
          fill="rgba(201, 162, 39, 0.22)"
          stroke={GOLD}
          strokeWidth="2.2"
        />
      )}
      <PieceOutline
        frame={frame}
        unitType={empty ? undefined : unitType}
        radius={23.5}
        fill={empty ? 'rgba(59, 36, 18, 0.22)' : 'rgba(201, 162, 39, 0.16)'}
        stroke={empty ? PAPER : GOLD}
        strokeOpacity={empty ? '0.82' : '1'}
        strokeWidth="2"
        strokeDasharray={BROKEN_INK}
      />
      {!empty && (
        <PieceOutline
          frame={frame}
          unitType={unitType}
          radius={26.5}
          fill="none"
          stroke={GOLD}
          strokeOpacity="0.6"
          strokeWidth="1"
          strokeDasharray="4 5 10 4"
        />
      )}
    </>
  );
}

function BuildBanner({ kind, label }: BuildBannerProps) {
  const scaleX = kind === 'empty' ? 1.24 : label.includes('/') ? 1.12 : 1;
  const ink =
    kind === 'build' ? '#2c5230' : kind === 'waived' ? '#6b5336' : SCORCH;
  return (
    <>
      <path
        d={SLIP}
        transform={`translate(1.2, 1.6) scale(${scaleX}, 1)`}
        fill="rgba(10, 6, 2, 0.5)"
      />
      <path
        d={SLIP}
        transform={`scale(${scaleX}, 1)`}
        fill={PAPER}
        stroke={kind === 'build' ? GOLD : '#6b4a2a'}
        strokeWidth={kind === 'build' ? '0.9' : '0.6'}
      />
      <ellipse
        cx={-29 * scaleX}
        cy="1"
        rx="4.5"
        ry="7"
        fill={SCORCH}
        fillOpacity="0.28"
      />
      <ellipse
        cx={29.5 * scaleX}
        cy="-1"
        rx="4.2"
        ry="7"
        fill={SCORCH}
        fillOpacity="0.32"
      />
      <text
        y="3.4"
        textAnchor="middle"
        fill={ink}
        fontSize={kind === 'empty' ? '8.5' : '9.2'}
        fontWeight="700"
        fontFamily={SERIF}
      >
        {label}
      </text>
    </>
  );
}

export const INK_BRASS_MARKERS: UnitMarkerSet = {
  Rings,
  Over,
  Tag: ({ text }) => <Slip text={text} />,
  disbandingOpacity: 1,
  buildRim: GOLD,
  BuildRing,
  BuildBanner,
  HoldBadge: ({ count }) => (
    <>
      <circle r="9" cy="1" fill="rgba(10, 6, 2, 0.5)" />
      <circle r="9" fill="#b8892f" stroke="#5c3d0e" strokeWidth="1.2" />
      <circle
        r="6.6"
        fill="none"
        stroke="#f3d98a"
        strokeOpacity="0.8"
        strokeWidth="0.7"
      />
      <text
        y="3.6"
        textAnchor="middle"
        fill="#2a1a08"
        fontSize="10"
        fontWeight="700"
        fontFamily={SLIP_FONT}
        style={{ fontVariantNumeric: 'lining-nums' }}
      >
        +{count}
      </text>
    </>
  ),
  IssueBadge: ({ severity }) => (
    <>
      <path
        d="M0 -10.5C2.5 -6.8 8 -3.4 8 2.2C8 6.6 4.4 9.6 0 9.6C-4.4 9.6 -8 6.6 -8 2.2C-8 -3.4 -2.5 -6.8 0 -10.5Z"
        fill={severity === 'error' ? '#8f1414' : '#b7791f'}
        stroke="rgba(20, 8, 4, 0.6)"
        strokeWidth="0.8"
      />
      <ellipse
        cx="-3"
        cy="-0.5"
        rx="1.6"
        ry="3"
        fill="#ffffff"
        fillOpacity="0.3"
      />
      <text
        y="6"
        textAnchor="middle"
        fill={PAPER}
        fontSize="12"
        fontWeight="700"
        fontFamily={SERIF}
      >
        !
      </text>
    </>
  ),
  Banner: ({ kind }) => (
    <Slip text={kind === 'disband' ? 'Disband' : 'Dislodged'} />
  ),
};
