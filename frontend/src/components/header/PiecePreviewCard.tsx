import type { Point } from '../../types/mapPack';
import { cx } from '../../utils/cx';
import type { TerritoryNames } from '../../utils/displayPrefs';
import type { BoardPieceStyle, BoardUnitMark } from '../../utils/themePieces';
import {
  getPieceFrame,
  getPieceStyleSpec,
  MapPiece,
  makePiecePill,
  type PieceUnitType,
  pieceTransform,
  SupplyStar,
} from '../MapPiece';
import styles from './PiecePreviewCard.module.css';

/** Two sample powers, coloured like Italy and Austria on the standard map. */
const GREEN = { color: '#2f6e49', fill: '#6fae84' };
const RED = { color: '#a8382c', fill: '#cf6a5e' };
const LAND = '#f4d7b5';
const SEA = '#9ec5d6';
const BORDER = '#6b5a44';
const FILL_OPACITY = 0.48;
const LAND_LABEL = { fill: '#2b2118', stroke: 'rgba(255, 248, 235, 0.85)' };
const SEA_LABEL = { fill: '#1f4a5c', stroke: 'rgba(222, 238, 245, 0.85)' };

const WIDTH = 220;
const HEIGHT = 120;

interface SampleProvince {
  code: string;
  name: string;
  /** The shorter name a sea's plate shows in Name as piece. */
  shortName?: string;
  sea?: boolean;
  /** The layout slots the map's style layer gives every province. */
  unit: Point;
  star?: Point;
  label: Point;
  owner?: typeof GREEN;
  shape?: string;
  piece?: { type: PieceUnitType; power: typeof GREEN; flagDirection: 1 | -1 };
}

/** A small stretch of board: an army on its home centre, a neighbour's empty centre, a fleet at sea. */
const SAMPLE: SampleProvince[] = [
  {
    code: 'VEN',
    name: 'Venice',
    shape: 'M0 0H112L120 30L108 62L84 82L44 92L0 96Z',
    owner: GREEN,
    label: { x: 42, y: 18 },
    unit: { x: 62, y: 66 },
    star: { x: 94, y: 44 },
    piece: { type: 'A', power: GREEN, flagDirection: 1 },
  },
  {
    code: 'TRI',
    name: 'Trieste',
    shape: 'M112 0H220V54L186 62L150 52L120 30Z',
    owner: RED,
    label: { x: 176, y: 18 },
    unit: { x: 156, y: 32 },
    star: { x: 190, y: 40 },
  },
  {
    code: 'ADR',
    name: 'Adriatic Sea',
    shortName: 'Adriatic',
    sea: true,
    label: { x: 100, y: 112 },
    unit: { x: 168, y: 92 },
    piece: { type: 'F', power: RED, flagDirection: -1 },
  },
];

function SampleLabel({
  province,
  names,
}: {
  province: SampleProvince;
  names: TerritoryNames;
}) {
  return (
    <text
      x={province.label.x}
      y={province.label.y}
      className={styles.label}
      data-sea={province.sea ? 'true' : undefined}
      {...(province.sea ? SEA_LABEL : LAND_LABEL)}
      textAnchor="middle"
    >
      {names === 'abbreviated' ? province.code : province.name}
    </text>
  );
}

function SamplePiece({
  province,
  style,
  mark,
  names,
  scale,
}: {
  province: SampleProvince;
  style: BoardPieceStyle;
  mark: BoardUnitMark;
  names: TerritoryNames;
  scale: number;
}) {
  const piece = province.piece;
  if (!piece) return null;
  const spec = getPieceStyleSpec(style);
  const isCenter = Boolean(province.star);
  const carriesStar = isCenter && spec.pieceCarriesStar;
  const pill =
    style === 'nameplate'
      ? makePiecePill(
          names === 'abbreviated'
            ? province.code
            : (province.shortName ?? province.name),
          12.5,
          0,
          carriesStar,
        )
      : null;
  const frame = getPieceFrame(style, piece.flagDirection, pill);
  // Name as piece sits where a land name was; a sea keeps its name and the fleet its unit slot.
  const at =
    spec.unitAnchor === 'name' && !province.sea
      ? province.label
      : province.unit;
  const starOwner = province.owner?.color;
  return (
    <g
      transform={pieceTransform(at, scale)}
      data-testid="piece-preview-unit"
      data-unit-type={piece.type}
    >
      <MapPiece
        style={style}
        mark={mark}
        unitType={piece.type}
        color={piece.power.color}
        frame={frame}
        flagDirection={piece.flagDirection}
        hasStar={isCenter}
        showStar={carriesStar}
        starOwnerColor={starOwner}
      />
    </g>
  );
}

/**
 * A few provinces drawn in the given piece style and marks, with the map's own piece code, so a
 * player can see a style before choosing it. Display preferences only; nothing here reaches the game.
 */
export function PiecePreviewCard({
  style,
  mark,
  names,
  caption,
  className,
  label,
  scale = 1,
}: {
  style: BoardPieceStyle;
  mark: BoardUnitMark;
  names: TerritoryNames;
  caption?: { name: string; description: string };
  className?: string;
  /** What the board shows, for a screen reader, when there is no caption to name it. */
  label?: string;
  /** The player's unit size, so the preview shows pieces as big as the map will. */
  scale?: number;
}) {
  const spec = getPieceStyleSpec(style);
  const occupied = (p: SampleProvince) => Boolean(p.piece);
  return (
    <figure
      className={cx(styles.card, className)}
      data-testid="piece-preview-card"
    >
      <svg
        className={styles.board}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label={
          label ?? (caption ? `${caption.name} preview` : 'Piece preview')
        }
        data-piece-style={style}
        data-unit-mark={mark}
      >
        <rect width={WIDTH} height={HEIGHT} fill={SEA} />
        {SAMPLE.map(
          (p) =>
            p.shape && (
              <g key={p.code}>
                <path d={p.shape} fill={LAND} />
                <path
                  d={p.shape}
                  fill={p.owner?.fill ?? LAND}
                  fillOpacity={FILL_OPACITY}
                  stroke={BORDER}
                  strokeWidth="1.2"
                  strokeLinejoin="round"
                />
              </g>
            ),
        )}
        {SAMPLE.map((p) =>
          spec.replacesOccupiedName && occupied(p) && !p.sea ? null : (
            <SampleLabel key={p.code} province={p} names={names} />
          ),
        )}
        {SAMPLE.map((p) => {
          // Same rule as the map's supply-centre layer: a carried star is drawn on the piece.
          if (!p.star || (spec.pieceCarriesStar && occupied(p))) return null;
          const at = spec.starAnchor === 'unit' ? p.unit : p.star;
          return (
            <g key={p.code} transform={`translate(${at.x}, ${at.y})`}>
              <SupplyStar ownerColor={p.owner?.color} scale={spec.starScale} />
            </g>
          );
        })}
        {SAMPLE.map((p) => (
          <SamplePiece
            key={p.code}
            province={p}
            style={style}
            mark={mark}
            names={names}
            scale={scale}
          />
        ))}
      </svg>
      {caption && (
        <figcaption className={styles.caption} aria-live="polite">
          <span className={styles.captionName}>{caption.name}</span>
          <span className={styles.captionText}>{caption.description}</span>
        </figcaption>
      )}
    </figure>
  );
}
