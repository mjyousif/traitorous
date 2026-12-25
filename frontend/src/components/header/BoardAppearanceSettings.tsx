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
import { MapLookSettings } from './MapLookSettings';
import { PiecePreviewCard } from './PiecePreviewCard';
import { ThemePiecesSettings } from './ThemePiecesSettings';
import { type UnitMarkTile, UnitMarkTiles } from './UnitMarkTiles';
import { UnitSizeSlider } from './UnitSizeSlider';

const UNIT_MARK_TILES: UnitMarkTile<UnitMark>[] = UNIT_MARKS.map((mark) => ({
  value: mark,
  label: UNIT_MARK_LABELS[mark],
  mark,
}));

/**
 * The Board Appearance pane: the map's look, piece marks beside a preview of the chosen ones, unit size,
 * and territory names.
 */
export function BoardAppearanceSettings({
  prefs,
  aeroThemeEnabled,
  onChange,
  hidePreview = false,
  variant = 'modal',
}: {
  prefs: DisplayPrefs;
  aeroThemeEnabled: boolean;
  onChange: (change: Partial<DisplayPrefs>) => void;
  hidePreview?: boolean;
  variant?: 'modal' | 'page';
}) {
  // 1901 and Aero bring their own pieces and marks; Default uses the player's marks.
  const themePiece = themePieceFor(prefs.theme);

  return (
    <div className={styles.categoryPane} data-variant={variant}>
      <MapLookSettings
        prefs={prefs}
        aeroThemeEnabled={aeroThemeEnabled}
        onChange={onChange}
      />
      {/* The heading spans the tiles and the preview beside them (stacked on phones). */}
      <fieldset className={styles.displaySettingsGroup}>
        <legend>Army and fleet marks</legend>
        {themePiece ? (
          <ThemePiecesSettings
            piece={themePiece}
            prefs={prefs}
            onChange={onChange}
            hidePreview={hidePreview}
          />
        ) : (
          <div className={hidePreview ? undefined : styles.piecesLayout}>
            {!hidePreview && (
              <PiecePreviewCard
                className={styles.piecesPreview}
                style="compact"
                mark={prefs.unitMark}
                names={prefs.territoryNames}
                scale={prefs.unitSize / 100}
                theme={prefs.theme}
                mapLook={prefs.mapLook}
              />
            )}
            <UnitMarkTiles
              name="display-unit-mark"
              value={prefs.unitMark}
              tiles={UNIT_MARK_TILES}
              pieceStyle="compact"
              testIdPrefix="display-unit-mark"
              onChange={(unitMark) => onChange({ unitMark })}
            />
          </div>
        )}
      </fieldset>

      <UnitSizeSlider
        value={prefs.unitSize}
        onChange={(unitSize) => onChange({ unitSize })}
        variant={variant}
      />

      <fieldset className={styles.displaySettingsGroup}>
        <legend>Territory names</legend>
        <div className={variant === 'page' ? styles.pageSubgroup : undefined}>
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
        </div>
      </fieldset>
    </div>
  );
}
