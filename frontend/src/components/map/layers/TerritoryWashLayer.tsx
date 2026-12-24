import { memo, useEffect, useState } from 'react';
import { useMapPack } from '../../../map/mapPackStore';
import type { Power, ProvinceInfo } from '../../../types/diplomacy';
import { useLandOwners } from '../hooks/useLandOwners';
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
    const { owners, key: ownersKey } = useLandOwners(provinces, ownership);
    const wash = style.theme.territoryWash;
    const bounds = manifest.viewBox;
    const [url, setUrl] = useState<string | null>(null);

    useEffect(() => {
      if (!wash || !ownersKey) {
        setUrl(null);
        return;
      }
      const territories = new Map<Power, WashTerritory>();
      for (const geom of allProvinceGeometries) {
        const owner = owners[geom.id];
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
    }, [wash, owners, ownersKey, allProvinceGeometries, powerStyles, bounds]);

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
