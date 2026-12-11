import { useState } from 'react';
import type { Point } from '../../types/mapPack';
import {
  type DisplayPrefs,
  PIECE_STYLE_LABELS,
  PIECE_STYLES,
  type PieceStyle,
  TERRITORY_NAME_LABELS,
  TERRITORY_NAMES,
  UNIT_MARK_LABELS,
  UNIT_MARKS,
  type UnitMark,
} from '../../utils/displayPrefs';
import { themePieceFor } from '../../utils/themePieces';
import {
  getPieceStyleSpec,
  MapPiece,
  type PieceUnitType,
  pieceTransform,
  SupplyStar,
} from '../MapPiece';
import {
  IconSelectDropdown,
  type IconSelectOption,
} from '../ui/IconSelectDropdown';
import styles from './DisplaySettings.module.css';
import { PiecePreviewCard } from './PiecePreviewCard';
import { ThemePiecesSettings } from './ThemePiecesSettings';
import { ThemeSettingsSection } from './ThemeSettingsSection';
import {
  ARMY_COLOR,
  FLEET_COLOR,
  PREVIEW_LAND,
  PREVIEW_SEA,
  UnitMarkPreview,
} from './UnitMarkPreview';
import { UnitSizeSlider } from './UnitSizeSlider';

/** The chosen option's thumbnail is smaller in the closed control than in the open list. */
const PREVIEW_SELECT = { trigger: styles.previewSelectTrigger };

/** Scale applied inside the style dropdown thumbnails so pieces fill the preview box. */
const THUMB_SCALE = 1.4;
const THUMB_ARMY: Point = { x: -42, y: -2 };
const THUMB_STAR: Point = { x: -14, y: 14 };
const THUMB_FLEET: Point = { x: 36, y: 0 };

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
  const carriesStar = onCenter && spec.pieceCarriesStar;
  return (
    <g transform={pieceTransform(at, THUMB_SCALE)}>
      <MapPiece
        style={style}
        mark={mark}
        unitType={unitType}
        color={army ? ARMY_COLOR : FLEET_COLOR}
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
        <g transform={`translate(${THUMB_STAR.x}, ${THUMB_STAR.y})`}>
          <SupplyStar
            ownerColor={ARMY_COLOR}
            scale={spec.baseSize * THUMB_SCALE}
          />
        </g>
      )}
      <ThumbPiece
        style={style}
        mark={mark}
        unitType="A"
        at={THUMB_ARMY}
        onCenter
      />
      <ThumbPiece
        style={style}
        mark={mark}
        unitType="F"
        at={THUMB_FLEET}
        onCenter={false}
      />
    </svg>
  );
}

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
  // 1901 and Aero bring their own pieces, so the piece style waits for Default; the theme's
  // pieces take marks of their own (`ThemePiecesSettings`).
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
          <UnitMarkPreview mark={mark} style="compact" />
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
          <ThemePiecesSettings
            piece={themePiece}
            prefs={prefs}
            onChange={onChange}
            dropdownClassNames={PREVIEW_SELECT}
          />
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
