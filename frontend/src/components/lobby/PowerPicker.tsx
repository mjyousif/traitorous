import type React from 'react';
import { getAllPowers, getPowerMeta } from '../../map/mapPackStore';
import type { Power } from '../../types/diplomacy';
import { PowerFlag } from '../ui/PowerFlag';
import styles from './PowerPicker.module.css';

export interface PowerPickerProps {
  selected: Power;
  onSelect: (power: Power) => void;
}

/** One flag button per Great Power, with the chosen one highlighted. */
export const PowerPicker: React.FC<PowerPickerProps> = ({
  selected: selectedPower,
  onSelect,
}) => {
  return (
    <div className={styles.createPowerPicker}>
      {getAllPowers().map((pwr) => {
        const meta = getPowerMeta(pwr);
        const selected = selectedPower === pwr;
        return (
          <button
            key={pwr}
            type="button"
            onClick={() => onSelect(pwr)}
            data-selected={selected ? 'true' : undefined}
            aria-pressed={selected}
            className={styles.createPowerOption}
            style={{ backgroundColor: selected ? meta.lightBg : undefined }}
          >
            <PowerFlag power={pwr} width={22} height={15} />
            <span>{meta.shortName}</span>
          </button>
        );
      })}
    </div>
  );
};
