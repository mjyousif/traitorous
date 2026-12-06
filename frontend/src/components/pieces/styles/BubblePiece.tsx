import { HOVER_RIM, OWN_RIM } from '../marks';
import type { PieceUnitType, PieceVariant } from '../pieceFrame';
import { Dolphin, PalmTree } from '../themeMarks';

/**
 * The Frutiger Aero theme's piece: a clear soap bubble with the power's colour inside it, a
 * palm tree on its island for an army and a dolphin for a fleet, which trails two small
 * bubbles. The rainbow film is five flat arcs, not a gradient, so the map needs no shared
 * `<defs>` for it, and nothing is filtered.
 */

export const BUBBLE_RADIUS = 18.5;

/** The colours that run round a bubble's film, clockwise from the top left. */
export const BUBBLE_FILM = [
  '#7ff6ff',
  '#d59cff',
  '#fff3a0',
  '#8affc8',
  '#7fd8ff',
];

/** The bubble's rainbow film: one arc per colour, end to end. */
export function BubbleFilm({
  r,
  strokeWidth,
}: {
  r: number;
  strokeWidth: number;
}) {
  const length = 2 * Math.PI * r;
  const arc = length / BUBBLE_FILM.length;
  return (
    <g fill="none" strokeWidth={strokeWidth} transform="rotate(-135)">
      {BUBBLE_FILM.map((colour, i) => (
        <circle
          key={colour}
          r={r}
          stroke={colour}
          strokeDasharray={`${arc + 0.4} ${length}`}
          strokeDashoffset={-i * arc}
        />
      ))}
    </g>
  );
}

/** A little bubble: clear, with its film and a glint. */
function SmallBubble({ x, y, r }: { x: number; y: number; r: number }) {
  return (
    <g transform={`translate(${x}, ${y})`}>
      <circle r={r} fill="#e6fbff" fillOpacity="0.35" />
      <BubbleFilm r={r} strokeWidth={r > 3 ? 0.9 : 0.7} />
      <circle
        cx={-r * 0.35}
        cy={-r * 0.35}
        r={r * 0.28}
        fill="#ffffff"
        fillOpacity="0.85"
      />
    </g>
  );
}

/** A four-pointed sparkle, for a bubble that is yours. */
function Sparkle({ x, y }: { x: number; y: number }) {
  return (
    <path
      transform={`translate(${x}, ${y})`}
      d="M0 -4.5Q0.6 -0.6 4.5 0Q0.6 0.6 0 4.5Q-0.6 0.6 -4.5 0Q-0.6 -0.6 0 -4.5Z"
      fill="#ffffff"
    />
  );
}

export function BubblePiece({
  unitType,
  color,
  rim,
  variant,
  scale,
}: {
  unitType: PieceUnitType;
  color: string;
  rim: string;
  variant: PieceVariant;
  scale: number;
}) {
  const r = BUBBLE_RADIUS;
  const isArmy = unitType === 'A';
  // Your own bubble, or the one you picked, glows aqua and sparkles; one under the pointer
  // glows a paler aqua.
  const glow =
    rim === OWN_RIM ? '#2dd4bf' : rim === HOVER_RIM ? '#a5f3fc' : null;
  return (
    <g
      transform={scale === 1 ? undefined : `scale(${scale})`}
      data-piece-body="bubble"
    >
      {variant === 'unit' && (
        <ellipse cy={r + 1} rx="11" ry="2.4" fill="rgba(0, 40, 80, 0.25)" />
      )}
      {glow && (
        <circle
          r={r + 3}
          fill="none"
          stroke={glow}
          strokeOpacity="0.6"
          strokeWidth="3"
        />
      )}
      <circle r={r} fill="#ffffff" fillOpacity="0.38" />
      {isArmy ? (
        <g transform="scale(0.98)">
          <PalmTree color={color} />
        </g>
      ) : (
        <Dolphin color={color} />
      )}
      <circle
        r={r - 1.2}
        fill="none"
        stroke="#e6fbff"
        strokeOpacity="0.5"
        strokeWidth="2.2"
      />
      <BubbleFilm r={r} strokeWidth={2} />
      <ellipse
        cx="-7"
        cy="-10"
        rx="6.5"
        ry="3.6"
        transform="rotate(-35 -7 -10)"
        fill="#ffffff"
        fillOpacity="0.85"
      />
      <path
        d="M9 13A15 15 0 0 0 15 6"
        fill="none"
        stroke="#ffffff"
        strokeOpacity="0.8"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      {!isArmy && (
        <>
          <SmallBubble x={17} y={-17} r={3.4} />
          <SmallBubble x={22} y={-23} r={2} />
        </>
      )}
      {rim === OWN_RIM && <Sparkle x={-15} y={13} />}
      {variant === 'build' && (
        <path
          d="M-3 0H3M0 -3V3"
          transform="translate(-13, 13)"
          stroke={color}
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      )}
    </g>
  );
}
