import { useMemo } from 'react';
import { useMatchRules } from '../../../hooks/useMatchRules';
import { useMapPack } from '../../../map/mapPackStore';
import type { Power, ProvinceInfo } from '../../../types/diplomacy';
import { displayedOwner } from '../../../utils/displayedOwner';

/** Who each land province is drawn for. Land nobody holds is left out. */
export type LandOwners = Record<string, Power>;

export interface LandOwnersState {
  owners: LandOwners;
  /** The owners as one string, the same for any two boards with the same owners. */
  key: string;
}

/**
 * The owner each land province is drawn for (`displayedOwner`). The result keeps its identity
 * while the owners stay the same, so a new board object does not redraw the land.
 */
export function useLandOwners(
  provinces: Record<string, ProvinceInfo>,
  ownership: Record<string, Power>,
): LandOwnersState {
  const { allProvinceGeometries } = useMapPack();
  const { inactive } = useMatchRules();

  const key = useMemo(() => {
    const hasOwnershipData = Object.keys(ownership).length > 0;
    return allProvinceGeometries
      .flatMap((geom) => {
        const info = provinces[geom.id];
        if (!info || info.type === 'SEA' || info.type === 'IMPASSABLE')
          return [];
        const owner = displayedOwner(
          geom.id,
          info,
          ownership,
          hasOwnershipData,
          inactive,
        );
        return owner ? [`${geom.id}:${owner}`] : [];
      })
      .join(',');
  }, [allProvinceGeometries, provinces, ownership, inactive]);

  return useMemo(
    () => ({
      key,
      owners: Object.fromEntries(
        key ? key.split(',').map((pair) => pair.split(':')) : [],
      ) as LandOwners,
    }),
    [key],
  );
}
