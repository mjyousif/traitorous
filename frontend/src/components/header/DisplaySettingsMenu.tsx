import {
  ArrowDownLeft,
  ArrowDownRight,
  ArrowUpLeft,
  ArrowUpRight,
  LayoutGrid,
  Map as MapIcon,
  Palette,
} from 'lucide-react';
import {
  CAMERA_POSITION_LABELS,
  CAMERA_POSITIONS,
  type CameraPosition,
  type DisplayPrefs,
  ORDER_BUTTON_LABELS,
  ORDER_BUTTONS,
  SCROLL_ACTION_LABELS,
  SCROLL_ACTIONS,
  UI_SPACING_LABELS,
  type UiSpacing,
} from '../../utils/displayPrefs';
import { MapOptionsFields } from '../map/hud/MapOptionsFields';
import type { SettingsCategoryItem } from '../settings/SettingsCategorySidebar';
import {
  IconSelectDropdown,
  type IconSelectOption,
} from '../ui/IconSelectDropdown';
import { BoardAppearanceSettings } from './BoardAppearanceSettings';
import styles from './DisplaySettings.module.css';
import { ThemeSettingsSection } from './ThemeSettingsSection';

export type DisplaySettingsCategory = 'interface' | 'board' | 'theme';

export const DISPLAY_SETTINGS_CATEGORIES: readonly SettingsCategoryItem<DisplaySettingsCategory>[] =
  [
    { id: 'interface', label: 'Interface', icon: LayoutGrid },
    { id: 'board', label: 'Board Appearance', icon: MapIcon },
    { id: 'theme', label: 'Theme', icon: Palette },
  ];

interface DisplaySettingsOptionsProps {
  prefs: DisplayPrefs;
  aeroThemeEnabled: boolean;
  onChange: (change: Partial<DisplayPrefs>) => void;
  category: DisplaySettingsCategory;
  /** Hide the inline piece preview when a parent page shows a dedicated preview pane. */
  hidePreview?: boolean;
  /** Match the spacing and typography of Account Settings when rendered on `/display`. */
  variant?: 'modal' | 'page';
}

const SPACING_ORDER: readonly UiSpacing[] = ['normal', 'compact'];
const VISIBLE_SCROLL_ACTIONS = SCROLL_ACTIONS.filter((mode) => mode !== 'auto');

function ZoomCornerIcon({ pos }: { pos: Exclude<CameraPosition, 'hidden'> }) {
  if (pos === 'top-left') return <ArrowUpLeft size={14} />;
  if (pos === 'top-right') return <ArrowUpRight size={14} />;
  if (pos === 'bottom-left') return <ArrowDownLeft size={14} />;
  return <ArrowDownRight size={14} />;
}

/**
 * Symbols or letters on the one-line order rows. Those rows exist only in Compact spacing, so the
 * choice is drawn under the Compact option and only while it is selected.
 */
function OrderButtonsChoice({
  prefs,
  onChange,
}: Pick<DisplaySettingsOptionsProps, 'prefs' | 'onChange'>) {
  return (
    <div
      className={styles.nestedOptions}
      role="radiogroup"
      aria-label="Compact order buttons"
      data-testid="display-order-buttons"
    >
      <span className={styles.nestedOptionsLabel}>Show order types as:</span>
      {ORDER_BUTTONS.map((mode) => (
        <label key={mode} className={styles.nativeControlRow}>
          <input
            type="radio"
            name="display-order-buttons"
            className={styles.nativeControlInput}
            checked={prefs.orderButtons === mode}
            onChange={() => onChange({ orderButtons: mode })}
            data-testid={`display-order-buttons-${mode}`}
          />
          <span className={styles.displayOptionName}>
            {ORDER_BUTTON_LABELS[mode].name}
          </span>
        </label>
      ))}
    </div>
  );
}

/**
 * The Display Settings choices for the selected category, rendered inside `DisplaySettingsPage`.
 */
export function DisplaySettingsOptions({
  prefs,
  aeroThemeEnabled,
  onChange,
  category,
  hidePreview = false,
  variant = 'modal',
}: DisplaySettingsOptionsProps) {
  const showZoomControls = prefs.cameraPosition !== 'hidden';

  if (category === 'board') {
    return (
      <BoardAppearanceSettings
        key="board"
        prefs={prefs}
        aeroThemeEnabled={aeroThemeEnabled}
        onChange={onChange}
        hidePreview={hidePreview}
        variant={variant}
      />
    );
  }

  if (category === 'theme') {
    return (
      <div key="theme" className={styles.categoryPane} data-variant={variant}>
        <ThemeSettingsSection
          prefs={prefs}
          aeroThemeEnabled={aeroThemeEnabled}
          onChange={onChange}
          hideLegend={variant === 'page'}
          variant={variant}
        />
      </div>
    );
  }

  const zoomOptions: IconSelectOption<Exclude<CameraPosition, 'hidden'>>[] =
    CAMERA_POSITIONS.filter(
      (pos): pos is Exclude<CameraPosition, 'hidden'> => pos !== 'hidden',
    ).map((pos) => ({
      value: pos,
      label: CAMERA_POSITION_LABELS[pos].name,
      icon: (
        <span className={styles.compactOptionIcon} aria-hidden="true">
          <ZoomCornerIcon pos={pos} />
        </span>
      ),
      testId: `display-camera-position-${pos}`,
    }));

  const activeZoom =
    prefs.cameraPosition === 'hidden' ? 'top-left' : prefs.cameraPosition;

  return (
    <div key="interface" className={styles.categoryPane} data-variant={variant}>
      <fieldset className={styles.displaySettingsGroup}>
        <legend>Spacing</legend>
        <div className={variant === 'page' ? styles.pageSubgroup : undefined}>
          <div className={styles.nativeControlList}>
            {SPACING_ORDER.map((spacing) => (
              <div key={spacing}>
                <label className={styles.nativeControlRow} data-center="true">
                  <input
                    type="radio"
                    name="display-ui-spacing"
                    className={styles.nativeControlInput}
                    checked={prefs.uiSpacing === spacing}
                    onChange={() => onChange({ uiSpacing: spacing })}
                  />
                  <span className={styles.displayOptionName}>
                    {UI_SPACING_LABELS[spacing].name}
                  </span>
                </label>
                {spacing === 'compact' && prefs.uiSpacing === 'compact' && (
                  <OrderButtonsChoice prefs={prefs} onChange={onChange} />
                )}
              </div>
            ))}
          </div>
        </div>
      </fieldset>

      <fieldset className={styles.displaySettingsGroup}>
        <legend>Map</legend>
        <div className={variant === 'page' ? styles.pageSubgroup : undefined}>
          <MapOptionsFields bare prefs={prefs} onChange={onChange} />
          <label className={styles.nativeControlRow}>
            <input
              type="checkbox"
              className={styles.nativeControlInput}
              checked={showZoomControls}
              onChange={(event) =>
                onChange({
                  cameraPosition: event.target.checked ? 'top-left' : 'hidden',
                })
              }
            />
            <span className={styles.displayOptionText}>
              <span className={styles.displayOptionName}>
                Show zoom controls on map
              </span>
            </span>
          </label>

          {showZoomControls && (
            <div className={styles.zoomDropdownWrap}>
              <IconSelectDropdown
                testId="display-camera-position-select"
                ariaLabel="Zoom controls placement"
                value={activeZoom}
                options={zoomOptions}
                compact
                onChange={(next) => {
                  if (next) onChange({ cameraPosition: next });
                }}
              />
            </div>
          )}

          <div className={styles.nativeControlList}>
            <span className={styles.nestedOptionsLabel}>
              Optimize scrolling and zooming for:
            </span>
            {VISIBLE_SCROLL_ACTIONS.map((mode) => (
              <label key={mode} className={styles.nativeControlRow}>
                <input
                  type="radio"
                  name="display-scroll-action"
                  className={styles.nativeControlInput}
                  data-testid={`scroll-action-${mode}`}
                  checked={
                    prefs.scrollAction === mode ||
                    (mode === 'zoom' && prefs.scrollAction === 'auto')
                  }
                  onChange={() => onChange({ scrollAction: mode })}
                />
                <span className={styles.displayOptionText}>
                  <span className={styles.displayOptionName}>
                    {SCROLL_ACTION_LABELS[mode].name}
                  </span>
                  <span className={styles.displayOptionDescription}>
                    {SCROLL_ACTION_LABELS[mode].description}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </div>
      </fieldset>

      <fieldset className={styles.displaySettingsGroup}>
        <legend>Standings</legend>
        <div className={variant === 'page' ? styles.pageSubgroup : undefined}>
          <label className={styles.nativeControlRow}>
            <input
              type="checkbox"
              className={styles.nativeControlInput}
              checked={prefs.standingsSort === 'score'}
              onChange={(event) =>
                onChange({
                  standingsSort: event.target.checked ? 'score' : 'default',
                })
              }
            />
            <span className={styles.displayOptionName}>
              Sort players by score
            </span>
          </label>
        </div>
      </fieldset>
    </div>
  );
}
