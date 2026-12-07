import type React from 'react';
import {
  getAllPowers,
  getPowerMeta,
  useMapPackById,
} from '../../map/mapPackStore';
import type { Power } from '../../types/diplomacy';
import { PowerFlag } from '../ui/PowerFlag';
import { SegmentedControl } from '../ui/SegmentedControl';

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
    <SegmentedControl<Power>
      ariaLabel="Country"
      value={selectedPower}
      onChange={onSelect}
      options={powers.map((pwr) => ({
        value: pwr,
        icon: <PowerFlag power={pwr} mapId={mapId} width={16} height={11} />,
        label:
          (pack ? pack.powerMeta[pwr] : getPowerMeta(pwr))?.shortName ?? pwr,
      }))}
    />
  );
};
