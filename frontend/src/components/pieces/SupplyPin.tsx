import type { SupplyPinDef } from '../../types/mapLook';

/** Five-pointed star with the points at `r`, set upright. */
function starPoints(r: number): string {
  return Array.from({ length: 10 }, (_, i) => {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const at = i % 2 === 0 ? r : r * 0.42;
    return `${(at * Math.cos(angle)).toFixed(2)},${(at * Math.sin(angle)).toFixed(2)}`;
  }).join(' ');
}

/** Home centres are drawn a little larger, with a second ring inside the rim. */
const HOME = { radius: 7, star: starPoints(4.4) };
const OTHER = { radius: 5.9, star: starPoints(3.55) };

/** A supply centre as an enamelled pin (a look's `supplyPin`), in its owner's piece colour. */
export function SupplyPin({
  ownerColor,
  isHome,
  pin,
  scale = 1,
}: {
  ownerColor?: string;
  isHome: boolean;
  pin: SupplyPinDef;
  scale?: number;
}) {
  const { radius, star } = isHome ? HOME : OTHER;
  return (
    <g
      transform={scale === 1 ? undefined : `scale(${scale})`}
      data-testid="supply-pin"
    >
      <circle
        cx="0.9"
        cy="1.4"
        r={radius + 0.9}
        fill="#000000"
        fillOpacity="0.38"
      />
      <circle r={radius + 0.5} fill={pin.rimShade} />
      <circle r={radius} fill={pin.rim} />
      <circle r={radius - 1.1} fill={ownerColor ?? pin.emptyFace} />
      {isHome && (
        <circle
          r={radius - 2}
          fill="none"
          stroke={pin.rim}
          strokeWidth="0.45"
        />
      )}
      <polygon points={star} fill={ownerColor ? pin.star : pin.emptyStar} />
    </g>
  );
}
