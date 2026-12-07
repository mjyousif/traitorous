import type React from 'react';
import {
  getAllPowers,
  getPowerMeta,
  useMapPackById,
} from '../../map/mapPackStore';
import type { Power } from '../../types/diplomacy';
import { PowerFlag } from '../ui/PowerFlag';
import styles from './PowerPicker.module.css';

export interface PowerPickerProps {
  selected: Power;
  onSelect: (power: Power) => void;
  mapId?: string;
}

/** One flag button per Great Power, with the chosen one highlighted. */
export const PowerPicker: React.FC<PowerPickerProps> = ({
  selected: selectedPower,
  onSelect,
  mapId,
}) => {
  const pack = useMapPackById(mapId);
  const powers = pack ? pack.allPowers : getAllPowers();

  return (
    <div className={styles.createPowerPicker} role="group" aria-label="Country">
      {powers.map((pwr) => {
        const meta = pack ? pack.powerMeta[pwr] : getPowerMeta(pwr);
        const selected = selectedPower === pwr;
        return (
          <button
            key={pwr}
            type="button"
            onClick={() => onSelect(pwr)}
            data-selected={selected ? 'true' : undefined}
            aria-pressed={selected}
            className={styles.createPowerOption}
            style={{ backgroundColor: selected ? meta?.lightBg : undefined }}
          >
            <PowerFlag power={pwr} mapId={mapId} width={22} height={15} />
            <span>{meta?.shortName ?? pwr}</span>
          </button>
        );
      })}
    </div>
  );
};
