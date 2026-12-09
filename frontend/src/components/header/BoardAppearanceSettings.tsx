import { useState } from 'react';
import type { Point } from '../../types/mapPack';
import {
  type DisplayPrefs,
  PIECE_STYLE_LABELS,
  PIECE_STYLES,
  type PieceStyle,
  TERRITORY_NAME_LABELS,
  TERRITORY_NAMES,
  THEME_LABELS,
  UNIT_MARK_LABELS,
  UNIT_MARKS,
  type UnitMark,
} from '../../utils/displayPrefs';
import {
  type BoardUnitMark,
  isThemePiece,
  themePieceFor,
} from '../../utils/themePieces';
import {
  getPieceFrame,
  getPieceStyleSpec,
  MapPiece,
  makePiecePill,
  type PieceUnitType,
  SupplyStar,
} from '../MapPiece';
import {
  IconSelectDropdown,
  type IconSelectOption,
} from '../ui/IconSelectDropdown';
import styles from './DisplaySettings.module.css';
import { PiecePreviewCard } from './PiecePreviewCard';
import { ThemeSettingsSection } from './ThemeSettingsSection';
import { UnitSizeSlider } from './UnitSizeSlider';

const ARMY_COLOR = '#2f6e49';
const FLEET_COLOR = '#a8382c';
const PREVIEW_LAND = '#d8c9a3';
const PREVIEW_SEA = '#9ec5d6';
/** The chosen option's thumbnail is smaller in the closed control than in the open list. */
const PREVIEW_SELECT = { trigger: styles.previewSelectTrigger };

/** Where the army, its centre's star and the fleet sit in a thumbnail, per style. */
function thumbLayout(style: PieceStyle): {
  army: Point;
  star: Point;
  fleet: Point;
} {
  if (style === 'flags') {
    return {
      army: { x: -52, y: 22 },
      star: { x: -52, y: 22 },
      fleet: { x: 58, y: 22 },
    };
  }
  if (style === 'nameplate') {
    return {
      army: { x: -34, y: 0 },
      star: { x: -34, y: 0 },
      fleet: { x: 36, y: 0 },
    };
  }
  return {
    army: { x: -42, y: -2 },
    star: { x: -14, y: 14 },
    fleet: { x: 36, y: 0 },
  };
}

function ThumbPiece({
  style,
  mark,
  unitType,
  at,
  onCenter,
}: {
  style: PieceStyle;
  mark: UnitMark;
  unitType: PieceUnitType;
  at: Point;
  onCenter: boolean;
}) {
  const spec = getPieceStyleSpec(style);
  const army = unitType === 'A';
  const direction = army ? 1 : -1;
  const carriesStar = onCenter && spec.pieceCarriesStar;
  const pill =
    style === 'nameplate'
      ? makePiecePill(army ? 'Rome' : 'Ion', 12, 0, carriesStar)
      : null;
  return (
    <g transform={`translate(${at.x}, ${at.y})`}>
      <MapPiece
        style={style}
        mark={mark}
        unitType={unitType}
        color={army ? ARMY_COLOR : FLEET_COLOR}
        frame={getPieceFrame(style, direction, pill)}
        flagDirection={direction}
        hasStar={onCenter}
        showStar={carriesStar}
        starOwnerColor={ARMY_COLOR}
      />
    </g>
  );
}

/** A dropdown thumbnail: an army on its supply centre and a fleet at sea, in one style. */
function PieceStylePreview({
  style,
  mark,
}: {
  style: PieceStyle;
  mark: UnitMark;
}) {
  const spec = getPieceStyleSpec(style);
  const layout = thumbLayout(style);
  return (
    <svg
      className={styles.displayOptionPreview}
      viewBox="-70 -32 140 64"
      aria-hidden="true"
      data-piece-style={style}
    >
      <rect x="-70" y="-32" width="140" height="64" fill={PREVIEW_SEA} />
      <path d="M-70 -32H4L-4 0L6 32H-70Z" fill={PREVIEW_LAND} />
      {!spec.pieceCarriesStar && (
        <g transform={`translate(${layout.star.x}, ${layout.star.y})`}>
          <SupplyStar ownerColor={ARMY_COLOR} scale={spec.starScale} />
        </g>
      )}
      <ThumbPiece
        style={style}
        mark={mark}
        unitType="A"
        at={layout.army}
        onCenter
      />
      <ThumbPiece
        style={style}
        mark={mark}
        unitType="F"
        at={layout.fleet}
        onCenter={false}
      />
    </svg>
  );
}

/** An army and a fleet with these marks, on a classic token or on a theme's own pieces. */
function UnitMarkPreview({ mark }: { mark: BoardUnitMark }) {
  const style = isThemePiece(mark) ? mark : 'classic';
  const frame = getPieceFrame(style);
  return (
    <svg
      className={styles.displayOptionPreview}
      viewBox="-70 -32 140 64"
      aria-hidden="true"
      data-unit-mark={mark}
    >
      <rect x="-70" y="-32" width="140" height="64" fill={PREVIEW_SEA} />
      <path d="M-70 -32H4L-4 0L6 32H-70Z" fill={PREVIEW_LAND} />
      <g transform="translate(-34, 0)">
        <MapPiece
          style={style}
          mark={mark}
          unitType="A"
          color={ARMY_COLOR}
          frame={frame}
        />
      </g>
      <g transform="translate(36, 0)">
        <MapPiece
          style={style}
          mark={mark}
          unitType="F"
          color={FLEET_COLOR}
          frame={frame}
        />
      </g>
    </svg>
  );
}

const THEME_PIECE_NAMES = {
  kriegsspiel: 'Kriegsspiel blocks',
  bubble: 'Soap bubbles',
} as const;

/**
 * The Board Appearance pane: theme, piece style and marks with a live preview of the hovered or
 * chosen option, and territory names.
 */
export function BoardAppearanceSettings({
  prefs,
  onChange,
}: {
  prefs: DisplayPrefs;
  onChange: (change: Partial<DisplayPrefs>) => void;
}) {
  // The option under the pointer or keyboard focus in an open dropdown, previewed before it is chosen.
  const [hoveredStyle, setHoveredStyle] = useState<PieceStyle | null>(null);
  const [hoveredMark, setHoveredMark] = useState<UnitMark | null>(null);
  const previewStyle = hoveredStyle ?? prefs.pieceStyle;
  const previewMark = hoveredMark ?? prefs.unitMark;
  // 1901 and Aero bring their own pieces, so the piece style and marks wait for Default.
  const themePiece = themePieceFor(prefs.theme);

  const pieceStyleOptions: IconSelectOption<PieceStyle>[] = PIECE_STYLES.map(
    (style) => ({
      value: style,
      label: PIECE_STYLE_LABELS[style].name,
      icon: (
        <span className={styles.dropdownPreviewWrap}>
          <PieceStylePreview style={style} mark={previewMark} />
        </span>
      ),
      testId: `display-piece-style-${style}`,
    }),
  );

  const unitMarkOptions: IconSelectOption<UnitMark>[] = UNIT_MARKS.map(
    (mark) => ({
      value: mark,
      label: UNIT_MARK_LABELS[mark],
      icon: (
        <span className={styles.dropdownPreviewWrap}>
          <UnitMarkPreview mark={mark} />
        </span>
      ),
      testId: `display-unit-mark-${mark}`,
    }),
  );

  return (
    <div className={styles.categoryPane}>
      <ThemeSettingsSection prefs={prefs} onChange={onChange} />

      {/* Beside the two dropdowns, so an open list never covers it (stacked on phones). */}
      <div className={styles.piecesLayout}>
        {themePiece ? (
          <>
            <PiecePreviewCard
              className={styles.piecesPreview}
              style={themePiece}
              mark={themePiece}
              names={prefs.territoryNames}
              scale={prefs.unitSize / 100}
              label={`${THEME_PIECE_NAMES[themePiece]} preview`}
            />
            <fieldset
              className={styles.displaySettingsGroup}
              data-testid="display-theme-pieces"
            >
              <legend>Pieces</legend>
              <span className={styles.displayOptionText}>
                <span className={styles.displayOptionName}>
                  {THEME_PIECE_NAMES[themePiece]}
                </span>
                <span className={styles.displayOptionDescription}>
                  The {THEME_LABELS[prefs.theme].name} theme brings its own
                  pieces. Switch to the Default theme to pick a piece style and
                  marks.
                </span>
              </span>
            </fieldset>
          </>
        ) : (
          <>
            <PiecePreviewCard
              className={styles.piecesPreview}
              style={previewStyle}
              mark={previewMark}
              names={prefs.territoryNames}
              scale={prefs.unitSize / 100}
              caption={PIECE_STYLE_LABELS[previewStyle]}
            />

            <fieldset className={styles.displaySettingsGroup}>
              <legend>Piece style</legend>
              <div className={styles.dropdownField}>
                <IconSelectDropdown
                  testId="display-piece-style-select"
                  ariaLabel="Piece style"
                  value={prefs.pieceStyle}
                  options={pieceStyleOptions}
                  classNames={PREVIEW_SELECT}
                  onHoverOption={setHoveredStyle}
                  onChange={(next) => {
                    if (next) onChange({ pieceStyle: next });
                  }}
                />
              </div>
            </fieldset>

            <fieldset className={styles.displaySettingsGroup}>
              <legend>Army and fleet marks</legend>
              <div className={styles.dropdownField}>
                <IconSelectDropdown
                  testId="display-unit-mark-select"
                  ariaLabel="Army and fleet marks"
                  value={prefs.unitMark}
                  options={unitMarkOptions}
                  classNames={PREVIEW_SELECT}
                  onHoverOption={setHoveredMark}
                  onChange={(next) => {
                    if (next) onChange({ unitMark: next });
                  }}
                />
              </div>
            </fieldset>
          </>
        )}
      </div>

      <UnitSizeSlider
        value={prefs.unitSize}
        onChange={(unitSize) => onChange({ unitSize })}
      />

      <fieldset className={styles.displaySettingsGroup}>
        <legend>Territory names</legend>
        <div className={styles.nativeControlList}>
          {TERRITORY_NAMES.map((mode) => (
            <label key={mode} className={styles.nativeControlRow}>
              <input
                type="radio"
                name="display-territory-names"
                className={styles.nativeControlInput}
                checked={prefs.territoryNames === mode}
                onChange={() => onChange({ territoryNames: mode })}
              />
              <span className={styles.displayOptionText}>
                <span className={styles.displayOptionName}>
                  {TERRITORY_NAME_LABELS[mode].name}
                </span>
                <span className={styles.displayOptionDescription}>
                  {TERRITORY_NAME_LABELS[mode].description}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}
