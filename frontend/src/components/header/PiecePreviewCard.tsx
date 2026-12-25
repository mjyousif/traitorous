import { useOptionalMapPack } from '../../map/mapPackStore';
import type { Point } from '../../types/mapPack';
import { cx } from '../../utils/cx';
import type { TerritoryNames, Theme } from '../../utils/displayPrefs';
import type { BoardPieceStyle, BoardUnitMark } from '../../utils/themePieces';
import {
  getPieceStyleSpec,
  MapPiece,
  type PieceUnitType,
  pieceTransform,
  SupplyStar,
} from '../MapPiece';
import { SupplyPin } from '../pieces/SupplyPin';
import styles from './PiecePreviewCard.module.css';
import { type PreviewPalette, previewPalette } from './piecePreviewPalette';

const WIDTH = 220;
const HEIGHT = 120;

type SampleOwnerKey = keyof PreviewPalette['owners'];

interface SampleProvince {
  code: string;
  name: string;
  sea?: boolean;
  /** The layout slots the map's style layer gives every province. */
  unit: Point;
  star?: Point;
  label: Point;
  owner?: SampleOwnerKey;
  shape?: string;
  piece?: { type: PieceUnitType; power: SampleOwnerKey };
}

/** A small stretch of board: an army on its home centre, a neighbour's empty centre, a fleet at sea. */
const SAMPLE: SampleProvince[] = [
  {
    code: 'VEN',
    name: 'Venice',
    shape: 'M0 0H112L120 30L108 62L84 82L44 92L0 96Z',
    owner: 'venice',
    label: { x: 42, y: 18 },
    unit: { x: 62, y: 66 },
    star: { x: 94, y: 44 },
    piece: { type: 'A', power: 'venice' },
  },
  {
    code: 'TRI',
    name: 'Trieste',
    shape: 'M112 0H220V54L186 62L150 52L120 30Z',
    owner: 'trieste',
    label: { x: 176, y: 18 },
    unit: { x: 156, y: 32 },
    star: { x: 190, y: 40 },
  },
  {
    code: 'ADR',
    name: 'Adriatic Sea',
    sea: true,
    label: { x: 100, y: 112 },
    unit: { x: 168, y: 92 },
    piece: { type: 'F', power: 'trieste' },
  },
];

function SampleLabel({
  province,
  names,
  palette,
}: {
  province: SampleProvince;
  names: TerritoryNames;
  palette: PreviewPalette;
}) {
  const raw = names === 'abbreviated' ? province.code : province.name;
  const text = palette.uppercase ? raw.toUpperCase() : raw;
  return (
    <text
      x={province.label.x}
      y={province.label.y}
      className={styles.label}
      data-sea={province.sea ? 'true' : undefined}
      {...(province.sea ? palette.seaLabel : palette.landLabel)}
      style={
        palette.fontFamily ? { fontFamily: palette.fontFamily } : undefined
      }
      textAnchor="middle"
    >
      {text}
    </text>
  );
}

function SamplePiece({
  province,
  style,
  mark,
  scale,
  palette,
}: {
  province: SampleProvince;
  style: BoardPieceStyle;
  mark: BoardUnitMark;
  scale: number;
  palette: PreviewPalette;
}) {
  const piece = province.piece;
  if (!piece) return null;
  return (
    <g
      transform={pieceTransform(province.unit, scale)}
      data-testid="piece-preview-unit"
      data-unit-type={piece.type}
    >
      <MapPiece
        style={style}
        mark={mark}
        unitType={piece.type}
        color={palette.owners[piece.power].color}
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
  theme = 'slate',
  mapLook,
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
  /** The interface theme, whose own map look colours the preview until the player picks one. */
  theme?: Theme;
  /** The player's pick among the map's looks. */
  mapLook?: string | null;
}) {
  const spec = getPieceStyleSpec(style);
  const palette = previewPalette(useOptionalMapPack(), theme, mapLook);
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
        data-preview-theme={theme}
      >
        <rect width={WIDTH} height={HEIGHT} fill={palette.sea} />
        {SAMPLE.map(
          (p) =>
            p.shape && (
              <g key={p.code}>
                <path d={p.shape} fill={palette.land} />
                <path
                  d={p.shape}
                  fill={
                    p.owner ? palette.owners[p.owner].fillColor : palette.land
                  }
                  fillOpacity={palette.fillOpacity}
                  stroke={palette.border}
                  strokeWidth="1.2"
                  strokeLinejoin="round"
                />
              </g>
            ),
        )}
        {SAMPLE.map((p) => (
          <SampleLabel
            key={p.code}
            province={p}
            names={names}
            palette={palette}
          />
        ))}
        {SAMPLE.map((p) => {
          if (!p.star) return null;
          return (
            <g key={p.code} transform={`translate(${p.star.x}, ${p.star.y})`}>
              {palette.pin ? (
                <SupplyPin
                  pin={palette.pin}
                  isHome
                  ownerColor={
                    p.owner ? palette.owners[p.owner].color : undefined
                  }
                  scale={spec.baseSize * scale}
                />
              ) : (
                <SupplyStar
                  ownerColor={
                    p.owner ? palette.owners[p.owner].color : undefined
                  }
                  scale={spec.baseSize * scale}
                />
              )}
            </g>
          );
        })}
        {SAMPLE.map((p) => (
          <SamplePiece
            key={p.code}
            province={p}
            style={style}
            mark={mark}
            scale={scale}
            palette={palette}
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
