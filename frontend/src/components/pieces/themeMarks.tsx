/**
 * The army and fleet marks that themes bring with their pieces: a field gun and a dreadnought
 * for 1901's Kriegsspiel blocks, a palm tree and a dolphin for Frutiger Aero's bubbles. Each is
 * drawn about ±12 units around the origin, like the marks in `marks.tsx`.
 */

/** The ivory the 1901 theme inks its marks in. */
export const BLOCK_INK = '#efe2c4';

const WHEEL_SPOKES =
  'M4.00 4.50L-6.00 4.50 M3.05 7.44L-5.05 1.56 M0.55 9.26L-2.55 -0.26 M-2.55 9.26L0.55 -0.26 M-5.05 7.44L3.05 1.56';

/**
 * A field gun of about 1900, side on: the barrel rides a cradle above the axle and points up,
 * the trail runs down and back to its spade, and the spoked wheel stands in front. A ring of
 * the block's colour (`cut`) parts the wheel from the carriage behind it.
 */
export function FieldGun({
  cut,
  ink = BLOCK_INK,
}: {
  cut: string;
  ink?: string;
}) {
  return (
    <g
      fill={ink}
      stroke={ink}
      strokeLinecap="round"
      strokeLinejoin="round"
      pointerEvents="none"
    >
      <path d="M-1.5 4.8L-13.4 9.6" strokeWidth="2.4" />
      <path d="M-14.8 8.3L-12.8 11.6" strokeWidth="1.5" />
      <path d="M-4.2 -2.4H3.4L2.2 3.6H-3.2Z" strokeWidth="0.4" />
      <g stroke="none" transform="rotate(-17 -0.4 -3.2)">
        <path d="M-7.4 -4.6L13.2 -6.2V-3.6L-7.4 -1.6Z" />
        <rect x="-9.6" y="-5" width="2.6" height="3.8" rx="0.5" />
        <rect
          x="12.6"
          y="-7"
          width="2.4"
          height="4.2"
          rx="0.6"
          transform="rotate(-4 13.8 -4.9)"
        />
      </g>
      <circle cx="-1" cy="4.5" r="6.6" fill={cut} stroke="none" />
      <circle cx="-1" cy="4.5" r="5.6" fill="none" strokeWidth="1.6" />
      <path d={WHEEL_SPOKES} fill="none" strokeWidth="0.75" />
      <circle cx="-1" cy="4.5" r="1.6" stroke="none" />
    </g>
  );
}

/**
 * A dreadnought of about 1910, side on: straight stem, turrets fore and aft, a bridge and two
 * raked funnels. The waterline is cut in the block's colour.
 */
export function Dreadnought({
  cut,
  ink = BLOCK_INK,
}: {
  cut: string;
  ink?: string;
}) {
  return (
    <g fill={ink} pointerEvents="none">
      <path d="M-15.5 2.2H15.5L13.6 8.4H-12.2Q-14.6 8 -15.5 2.2Z" />
      <rect x="-13.6" y="5.6" width="26.8" height="0.9" fill={cut} />
      <path d="M7.4 2.2V-0.4Q7.4 -1.2 8.2 -1.2H10.6Q11.2 -1.2 11.4 -0.4L11.8 2.2Z" />
      <rect x="11" y="-0.6" width="5" height="0.9" rx="0.3" />
      <path d="M-11.8 2.2L-11.4 -0.4Q-11.2 -1.2 -10.6 -1.2H-8.2Q-7.4 -1.2 -7.4 -0.4V2.2Z" />
      <rect x="-16" y="-0.6" width="5" height="0.9" rx="0.3" />
      <rect x="-6" y="-2.2" width="12" height="4.6" rx="0.4" />
      <rect x="1.6" y="-5.2" width="4.2" height="3.2" rx="0.4" />
      <path d="M-4.8 -2.2L-4.2 -8.6H-1.8L-2.2 -2.2Z" />
      <rect x="-4.5" y="-9.4" width="3" height="1" rx="0.3" />
      <path d="M-0.4 -2.2L0.2 -8H2.6L2.2 -2.2Z" />
      <rect x="-0.1" y="-8.8" width="3" height="1" rx="0.3" />
    </g>
  );
}

const PALM_FRONDS = [
  'M1.2 -5Q-5.62 -8.44 -10.5 -1Q-4.33 -2.85 1.2 -5Z',
  'M1.2 -5Q-0.71 -13.14 -6.5 -11.5Q-3.30 -8.29 1.2 -5Z',
  'M1.2 -5Q6.01 -9.07 6 -11.5Q2.80 -9.64 1.2 -5Z',
  'M1.2 -5Q5.09 -3.02 11 -1.5Q6.44 -4.99 1.2 -5Z',
].join(' ');

/** A palm tree on its island, in the power's colour. */
export function PalmTree({ color }: { color: string }) {
  return (
    <g fill={color} pointerEvents="none">
      <ellipse cx="0" cy="11.4" rx="7.5" ry="2" />
      <path d="M-2.4 11Q-3 3 0.2 -5L2.2 -4.6Q-0.4 3 0.8 11Z" />
      <path d={PALM_FRONDS} />
    </g>
  );
}

const DOLPHIN_BODY =
  'M15 0.8C14.6 0.2 13.4 0 12 -0.2C11.2 -0.4 10.8 -1.6 10 -2.6C9 -3.9 7.6 -4.6 5.8 -5' +
  'C4 -5.4 2.6 -5.6 1.6 -5.7C0.8 -7.6 -1.6 -9.6 -5 -10.2C-3.9 -8.6 -3.9 -6.6 -4.8 -5.1' +
  'C-7.6 -3.6 -9.8 -1.8 -11.6 0C-12.6 0.8 -13.4 1.1 -14 1.2L-13.9 2C-12.6 2.1 -11 2.4 -9.4 2.8' +
  'C-4.5 4.8 1.8 5.2 6 4.2C9 3.4 11.4 2.4 13 1.8C14 1.5 14.7 1.2 15 0.8Z';

/**
 * A bottlenose dolphin side on, facing right: melon and short beak, a dorsal fin that is part
 * of the body's outline, a flipper and horizontal flukes.
 */
export function Dolphin({ color }: { color: string }) {
  return (
    <g
      transform="translate(2, 1.1) rotate(-7) scale(0.825) translate(-0.5, 1)"
      pointerEvents="none"
    >
      <g fill={color}>
        <path d={DOLPHIN_BODY} />
        <path d="M5 3.8C3.6 6 1.6 7.4 -0.8 8C0.8 6.4 1.8 5.2 2 4.1Z" />
        <path d="M-13.4 1.2C-15.4 -0.2 -18.4 -1 -20.8 0.2C-18.8 1.2 -16.8 2.6 -15.8 4.4C-15.2 3.2 -14.4 2.2 -13.4 1.8Z" />
      </g>
      <g fill="none" stroke="#ffffff" strokeLinecap="round">
        <path
          d="M14.8 1.0Q13.4 1.75 11.8 1.3"
          strokeOpacity="0.75"
          strokeWidth="0.55"
        />
        <path
          d="M5.4 -4.4C2 -5.1 0.5 -5.2 -0.6 -5.1M-6 -4.2C-8 -3 -9.4 -1.8 -10.6 -0.6"
          strokeOpacity="0.5"
          strokeWidth="0.8"
        />
      </g>
      <circle cx="9.7" cy="-1.3" r="0.8" fill="#ffffff" />
    </g>
  );
}
