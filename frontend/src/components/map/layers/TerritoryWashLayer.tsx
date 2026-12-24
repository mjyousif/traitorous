import { memo, useEffect, useMemo, useState } from 'react';
import { useMatchRules } from '../../../hooks/useMatchRules';
import { useMapPack } from '../../../map/mapPackStore';
import type { Power, ProvinceInfo } from '../../../types/diplomacy';
import { displayedOwner } from '../../../utils/displayedOwner';
import { paintTerritoryWash, type WashTerritory } from './territoryWash';

interface TerritoryWashLayerProps {
  provinces: Record<string, ProvinceInfo>;
  ownership: Record<string, Power>;
}

/**
 * The look's atlas wash (`theme.territoryWash`): each power's colour, strongest along its
 * frontier. Drawn under the province polygons, so lit targets and past-turn stripes cover it, and
 * painted again only when land changes hands. A look without a wash draws nothing.
 */
export const TerritoryWashLayer = memo(
  ({ provinces, ownership }: TerritoryWashLayerProps) => {
    const { allProvinceGeometries, manifest, powerStyles, style } =
      useMapPack();
    const { inactive } = useMatchRules();
    const wash = style.theme.territoryWash;
    const bounds = manifest.viewBox;
    const [url, setUrl] = useState<string | null>(null);

    // A string, so a new board object with the same owners does not paint again.
    const ownersKey = useMemo(() => {
      if (!wash) return '';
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
    }, [wash, allProvinceGeometries, provinces, ownership, inactive]);

    useEffect(() => {
      if (!wash || !ownersKey) {
        setUrl(null);
        return;
      }
      const owners = new Map(
        ownersKey.split(',').map((pair) => pair.split(':') as [string, Power]),
      );
      const territories = new Map<Power, WashTerritory>();
      for (const geom of allProvinceGeometries) {
        const owner = owners.get(geom.id);
        const power = owner && powerStyles[owner];
        const color = power && (power.washColor ?? power.fillColor);
        if (!owner || !color) continue;
        const land = territories.get(owner) ?? { color, paths: [] };
        land.paths.push(geom.path);
        territories.set(owner, land);
      }
      let disposed = false;
      paintTerritoryWash([...territories.values()], bounds, wash)?.toBlob(
        (blob) => {
          if (blob && !disposed) setUrl(URL.createObjectURL(blob));
        },
      );
      return () => {
        disposed = true;
      };
    }, [wash, ownersKey, allProvinceGeometries, powerStyles, bounds]);

    useEffect(() => {
      if (!url) return;
      return () => URL.revokeObjectURL(url);
    }, [url]);

    if (!wash || !url) return null;
    return (
      <image
        href={url}
        x={bounds.x}
        y={bounds.y}
        width={bounds.width}
        height={bounds.height}
        opacity={wash.opacity}
        pointerEvents="none"
        data-testid="territory-wash"
      />
    );
  },
);
