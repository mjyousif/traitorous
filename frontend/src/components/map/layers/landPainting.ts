import { MAP_NAME_FONT } from '../../../data/mapTextMetrics';
import type { Power, ProvinceInfo } from '../../../types/diplomacy';
import type { LoadedMapPack } from '../../../types/mapPack';
import { parseLandBorders } from './landBorders';
import type { LandPainting } from './landPaint';
import type { PaintedLand } from './landShapes';

type Owners = Record<string, Power>;

/** Land nobody holds, in the look's own colours: open provinces, impassable ones and islands. */
function bareLands(
  { allProvinceGeometries, impassableShapes, nodes, style }: LoadedMapPack,
  owners: Owners,
): PaintedLand[] {
  const open: string[] = [];
  const closed: string[] = [];
  for (const { id, path } of allProvinceGeometries) {
    const type = nodes.provinces[id]?.type;
    if (type === 'IMPASSABLE') closed.push(path);
    else if (type !== 'SEA' && !owners[id]) open.push(path);
  }
  for (const { kind, geometry, transform } of impassableShapes) {
    // A moved shape is left to the background art, which shows it too.
    if (!transform) open.push(kind === 'path' ? geometry : `M${geometry}Z`);
  }
  const { impassableFill, neutralFill } = style.theme;
  return [
    { fill: neutralFill, paths: open },
    { fill: impassableFill ?? neutralFill, paths: closed },
  ].filter(({ paths }) => paths.length > 0);
}

/** Each power's land, in its colours and with its name. */
function powerLands(
  { allProvinceGeometries, powerMeta, powerStyles }: LoadedMapPack,
  provinces: Record<string, ProvinceInfo>,
  owners: Owners,
): PaintedLand[] {
  const lands = new Map<
    Power,
    PaintedLand & Required<Pick<PaintedLand, 'homePaths'>>
  >();
  for (const { id, path } of allProvinceGeometries) {
    const owner = owners[id];
    const fill = owner && powerMeta[owner]?.fillColor;
    if (!owner || !fill) continue;
    const land = lands.get(owner) ?? {
      fill,
      wash: powerStyles[owner]?.washColor ?? fill,
      name: (powerMeta[owner].shortName ?? owner).toUpperCase(),
      paths: [],
      homePaths: [],
    };
    land.paths.push(path);
    if (provinces[id]?.home_power === owner) land.homePaths.push(path);
    lands.set(owner, land);
  }
  return [...lands.values()];
}

/**
 * What to paint for a look with painted land (`theme.landPaint`) and the owners on the board, or
 * null for any other look. Only a look with `snow` art paints winter another way.
 */
export function describePainting(
  pack: LoadedMapPack,
  provinces: Record<string, ProvinceInfo>,
  owners: Owners,
  winter: boolean,
): LandPainting | null {
  const { art, manifest, style } = pack;
  const paint = style.theme.landPaint;
  if (!paint) return null;
  if (art.background?.kind !== 'image' || art.light?.kind !== 'image')
    return null;
  const held = powerLands(pack, provinces, owners);
  if (held.length === 0) return null;
  const snows = winter && paint.snowInk && art.snow?.kind === 'image';
  return {
    background: art.background.url,
    light: art.light.url,
    snow: snows && art.snow?.kind === 'image' ? art.snow.url : null,
    bounds: manifest.viewBox,
    // The powers' land goes over the rest, so its edge is whole.
    lands: [...bareLands(pack, owners), ...held],
    fronts: parseLandBorders(
      art.borders?.kind === 'svg' ? art.borders.svg : null,
    )
      .filter(({ between: [a, b] }) => owners[a] !== owners[b])
      .map(({ d }) => d),
    paint,
    fontFamily: style.typography.LAND?.fontFamily ?? MAP_NAME_FONT,
  };
}
