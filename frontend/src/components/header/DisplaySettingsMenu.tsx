import {
  ArrowDownLeft,
  ArrowDownRight,
  ArrowUpLeft,
  ArrowUpRight,
  LayoutList,
  Rows3,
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
  STANDINGS_SORT_LABELS,
  STANDINGS_SORTS,
  UI_SPACING_LABELS,
  type UiSpacing,
} from '../../utils/displayPrefs';
import { MapOptionsFields } from '../map/hud/MapOptionsFields';
import {
  IconSelectDropdown,
  type IconSelectOption,
} from '../ui/IconSelectDropdown';
import { BoardAppearanceSettings } from './BoardAppearanceSettings';
import styles from './DisplaySettings.module.css';
import { SoundSettingsSection } from './SoundSettingsSection';

export type DisplaySettingsCategory = 'interface' | 'board' | 'notifications';

interface DisplaySettingsOptionsProps {
  prefs: DisplayPrefs;
  aeroThemeEnabled: boolean;
  onChange: (change: Partial<DisplayPrefs>) => void;
  category: DisplaySettingsCategory;
}

const SPACING_ORDER: readonly UiSpacing[] = ['normal', 'compact'];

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
      <span className={styles.nestedOptionsLabel}>Order buttons</span>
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
          <span className={styles.displayOptionText}>
            <span className={styles.displayOptionName}>
              {ORDER_BUTTON_LABELS[mode].name}
            </span>
            <span className={styles.displayOptionDescription}>
              {ORDER_BUTTON_LABELS[mode].description}
            </span>
          </span>
        </label>
      ))}
    </div>
  );
}

/**
 * The Display Settings choices for the selected category, rendered inside `DisplaySettingsModal`.
 */
export function DisplaySettingsOptions({
  prefs,
  aeroThemeEnabled,
  onChange,
  category,
}: DisplaySettingsOptionsProps) {
  const showZoomControls = prefs.cameraPosition !== 'hidden';

  if (category === 'notifications') {
    return (
      <div key="notifications" className={styles.categoryPane}>
        <SoundSettingsSection prefs={prefs} onChange={onChange} />
      </div>
    );
  }

  if (category === 'board') {
    return (
      <BoardAppearanceSettings
        key="board"
        prefs={prefs}
        aeroThemeEnabled={aeroThemeEnabled}
        onChange={onChange}
      />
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
    <div key="interface" className={styles.categoryPane}>
      <fieldset className={styles.displaySettingsGroup}>
        <legend>Spacing</legend>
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
                <span className={styles.compactOptionIcon} aria-hidden="true">
                  {spacing === 'compact' ? (
                    <Rows3 size={14} />
                  ) : (
                    <LayoutList size={14} />
                  )}
                </span>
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
      </fieldset>

      <fieldset className={styles.displaySettingsGroup}>
        <legend>Zoom controls</legend>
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
            <span className={styles.displayOptionName}>Show zoom controls</span>
          </span>
        </label>

        {showZoomControls && (
          <div className={styles.zoomDropdownWrap}>
            <IconSelectDropdown
              testId="display-camera-position-select"
              ariaLabel="Zoom controls placement"
              value={activeZoom}
              options={zoomOptions}
              onChange={(next) => {
                if (next) onChange({ cameraPosition: next });
              }}
            />
          </div>
        )}
      </fieldset>

      <MapOptionsFields prefs={prefs} onChange={onChange} />

      <fieldset className={styles.displaySettingsGroup}>
        <legend>Scrolling on the map</legend>
        <div className={styles.nativeControlList}>
          {SCROLL_ACTIONS.map((mode) => (
            <label key={mode} className={styles.nativeControlRow}>
              <input
                type="radio"
                name="display-scroll-action"
                className={styles.nativeControlInput}
                data-testid={`scroll-action-${mode}`}
                checked={prefs.scrollAction === mode}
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
      </fieldset>

      <fieldset className={styles.displaySettingsGroup}>
        <legend>Standings order</legend>
        <div className={styles.nativeControlList}>
          {STANDINGS_SORTS.map((mode) => (
            <label key={mode} className={styles.nativeControlRow}>
              <input
                type="radio"
                name="display-standings-sort"
                className={styles.nativeControlInput}
                checked={prefs.standingsSort === mode}
                onChange={() => onChange({ standingsSort: mode })}
              />
              <span className={styles.displayOptionText}>
                <span className={styles.displayOptionName}>
                  {STANDINGS_SORT_LABELS[mode].name}
                </span>
                <span className={styles.displayOptionDescription}>
                  {STANDINGS_SORT_LABELS[mode].description}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}
