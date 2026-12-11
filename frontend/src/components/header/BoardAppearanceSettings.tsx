import {
  type DisplayPrefs,
  TERRITORY_NAME_LABELS,
  TERRITORY_NAMES,
  UNIT_MARK_LABELS,
  UNIT_MARKS,
  type UnitMark,
} from '../../utils/displayPrefs';
import { themePieceFor } from '../../utils/themePieces';
import styles from './DisplaySettings.module.css';
import { PiecePreviewCard } from './PiecePreviewCard';
import { ThemePiecesSettings } from './ThemePiecesSettings';
import { ThemeSettingsSection } from './ThemeSettingsSection';
import { type UnitMarkTile, UnitMarkTiles } from './UnitMarkTiles';
import { UnitSizeSlider } from './UnitSizeSlider';

const UNIT_MARK_TILES: UnitMarkTile<UnitMark>[] = UNIT_MARKS.map((mark) => ({
  value: mark,
  label: UNIT_MARK_LABELS[mark],
  mark,
}));

/**
 * The Board Appearance pane: theme, piece marks beside a preview of the chosen ones, unit size,
 * and territory names.
 */
export function BoardAppearanceSettings({
  prefs,
  onChange,
}: {
  prefs: DisplayPrefs;
  onChange: (change: Partial<DisplayPrefs>) => void;
}) {
  // 1901 and Aero bring their own pieces and marks; Default uses the player's marks.
  const themePiece = themePieceFor(prefs.theme);

  return (
    <div className={styles.categoryPane}>
      <ThemeSettingsSection prefs={prefs} onChange={onChange} />

      {/* The preview sits beside the marks (stacked on phones). */}
      <div className={styles.piecesLayout}>
        {themePiece ? (
          <ThemePiecesSettings
            piece={themePiece}
            prefs={prefs}
            onChange={onChange}
          />
        ) : (
          <>
            <PiecePreviewCard
              className={styles.piecesPreview}
              style="compact"
              mark={prefs.unitMark}
              names={prefs.territoryNames}
              scale={prefs.unitSize / 100}
            />

            <fieldset className={styles.displaySettingsGroup}>
              <legend>Army and fleet marks</legend>
              <UnitMarkTiles
                name="display-unit-mark"
                value={prefs.unitMark}
                tiles={UNIT_MARK_TILES}
                pieceStyle="compact"
                testIdPrefix="display-unit-mark"
                onChange={(unitMark) => onChange({ unitMark })}
              />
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
