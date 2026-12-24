import type { SupplyPinDef } from '../../types/mapLook';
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

interface PreviewPalette {
  land: string;
  sea: string;
  border: string;
  fillOpacity: number;
  green: { color: string; fill: string };
  red: { color: string; fill: string };
  landLabel: { fill: string; stroke: string };
  seaLabel: { fill: string; stroke: string };
  fontFamily?: string;
  uppercase?: boolean;
  /** Set when the look draws its supply centres as pins, not stars. */
  pin?: SupplyPinDef;
}

/** Sample palettes matching `maps/europe_1901/manifest.json` skins (`classic`, `table`, `pearl`). */
const PREVIEW_PALETTES: Record<Theme, PreviewPalette> = {
  slate: {
    land: '#f4d7b5',
    sea: '#9ec5d6',
    border: '#6b5a44',
    fillOpacity: 0.48,
    green: { color: '#2f6e49', fill: '#6fae84' },
    red: { color: '#a8382c', fill: '#cf6a5e' },
    landLabel: { fill: '#2b2118', stroke: 'rgba(255, 248, 235, 0.85)' },
    seaLabel: { fill: '#1f4a5c', stroke: 'rgba(222, 238, 245, 0.85)' },
  },
  '1901': {
    land: '#3f3226',
    sea: '#0b1a26',
    border: '#c9a558',
    fillOpacity: 0.86,
    green: { color: '#266351', fill: '#254a38' },
    red: { color: '#852115', fill: '#6a2a1c' },
    landLabel: { fill: '#f1e4c8', stroke: 'rgba(18, 10, 6, 0.62)' },
    seaLabel: { fill: '#a9c6cc', stroke: 'rgba(11, 26, 38, 0.8)' },
    fontFamily: "'EB Garamond', Georgia, serif",
    uppercase: true,
    pin: {
      rim: '#e3bd6b',
      rimShade: '#7a5520',
      emptyFace: '#2a1f16',
      emptyStar: '#e3bd6b',
      star: '#fff6df',
    },
  },
  aero: {
    land: '#eef2fb',
    sea: '#0c3b8f',
    border: '#6a82b5',
    fillOpacity: 0.65,
    green: { color: '#138a45', fill: '#1fd46a' },
    red: { color: '#b51e34', fill: '#ff2f4b' },
    landLabel: { fill: '#13234d', stroke: 'rgba(255, 255, 255, 0.92)' },
    seaLabel: { fill: '#d8ecff', stroke: 'rgba(12, 59, 143, 0.75)' },
  },
};

/** The other looks a theme offers (`DisplayPrefs.mapLook`), by the look's id in the manifest. */
const LOOK_PALETTES: Partial<Record<Theme, Record<string, PreviewPalette>>> = {
  '1901': {
    'table-light': {
      land: '#c8b592',
      sea: '#628598',
      border: '#5a2f16',
      fillOpacity: 0.86,
      green: { color: '#266351', fill: '#8fb396' },
      red: { color: '#852115', fill: '#d58f78' },
      landLabel: { fill: '#2b1b10', stroke: 'rgba(251, 243, 223, 0.72)' },
      seaLabel: { fill: '#f3f5ec', stroke: 'rgba(60, 88, 104, 0.8)' },
      fontFamily: "'EB Garamond', Georgia, serif",
      uppercase: true,
      pin: {
        rim: '#8a5f24',
        rimShade: '#5c3c14',
        emptyFace: '#f3e8d0',
        emptyStar: '#7a5a30',
        star: '#fff6df',
      },
    },
    lamplit: {
      land: '#3a2a1c',
      sea: '#1b1611',
      border: '#6e5a3e',
      fillOpacity: 0.36,
      green: { color: '#2f6e49', fill: '#6fae84' },
      red: { color: '#a8382c', fill: '#cf6a5e' },
      landLabel: { fill: '#efe2c4', stroke: 'rgba(26, 17, 10, 0.75)' },
      seaLabel: { fill: '#efe2c4', stroke: 'rgba(26, 17, 10, 0.65)' },
      fontFamily: "'EB Garamond', Georgia, serif",
      uppercase: true,
    },
  },
};

const WIDTH = 220;
const HEIGHT = 120;

type SampleOwnerKey = 'green' | 'red';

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
    owner: 'green',
    label: { x: 42, y: 18 },
    unit: { x: 62, y: 66 },
    star: { x: 94, y: 44 },
    piece: { type: 'A', power: 'green' },
  },
  {
    code: 'TRI',
    name: 'Trieste',
    shape: 'M112 0H220V54L186 62L150 52L120 30Z',
    owner: 'red',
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
    piece: { type: 'F', power: 'red' },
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
        color={palette[piece.power].color}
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
  /** The UI theme whose matching map skin palette should color the preview. */
  theme?: Theme;
  /** The player's pick among that theme's map looks; none is the theme's own. */
  mapLook?: string | null;
}) {
  const spec = getPieceStyleSpec(style);
  const palette =
    LOOK_PALETTES[theme]?.[mapLook ?? ''] ?? PREVIEW_PALETTES[theme];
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
                  fill={p.owner ? palette[p.owner].fill : palette.land}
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
                  ownerColor={p.owner ? palette[p.owner].color : undefined}
                  scale={spec.baseSize * scale}
                />
              ) : (
                <SupplyStar
                  ownerColor={p.owner ? palette[p.owner].color : undefined}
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
