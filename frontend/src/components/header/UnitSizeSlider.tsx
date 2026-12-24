import { DEFAULT_DISPLAY_PREFS, UNIT_SIZE } from '../../utils/displayPrefs';
import { Button } from '../ui/Button';
import styles from './DisplaySettings.module.css';

/** How big unit pieces are drawn on the map, whatever the piece style or theme. */
export function UnitSizeSlider({
  value,
  onChange,
  variant = 'modal',
}: {
  value: number;
  onChange: (value: number) => void;
  variant?: 'modal' | 'page';
}) {
  return (
    <fieldset className={styles.displaySettingsGroup}>
      <legend>Unit size</legend>
      <div className={variant === 'page' ? styles.pageSubgroup : undefined}>
        <div className={styles.sliderRow}>
          <input
            type="range"
            className={styles.slider}
            aria-label="Unit size"
            aria-valuetext={`${value}%`}
            data-testid="display-unit-size"
            min={UNIT_SIZE.min}
            max={UNIT_SIZE.max}
            step={UNIT_SIZE.step}
            value={value}
            onChange={(e) => onChange(Number(e.target.value))}
          />
          <output className={styles.sliderValue}>{value}%</output>
          <Button
            variant="ghost"
            size="sm"
            className={styles.sliderReset}
            disabled={value === DEFAULT_DISPLAY_PREFS.unitSize}
            onClick={() => onChange(DEFAULT_DISPLAY_PREFS.unitSize)}
          >
            Reset
          </Button>
        </div>
      </div>
    </fieldset>
  );
}
