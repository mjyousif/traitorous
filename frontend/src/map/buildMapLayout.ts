import { measureMapName } from '../data/mapTextMetrics';
import type { Power, PowerMeta } from '../types/diplomacy';
import type {
  FlagDirection,
  GeometryLayer,
  LoadedArtAsset,
  LoadedFlagAsset,
  LoadedMapPack,
  MapLayout,
  MapManifest,
  MapNamePlacement,
  NodeLayer,
  OpeningsLayer,
  Point,
  ProvinceGeometry,
  StyleLayer,
} from '../types/mapPack';

const FLAG_EDGE_MARGIN = 48;

/**
 * Picks whether a flag flies right (`1`) or flips left (`-1`) so the cloth avoids
 * covering its own province name or running off the right edge of the map.
 */
export function computeFlagDirection(
  unit: Point,
  name: MapNamePlacement | undefined,
  provinceName: string | undefined,
  mapWidth: number,
): FlagDirection {
  if (unit.x + FLAG_EDGE_MARGIN > mapWidth) return -1;
  if (!name || !provinceName) return 1;

  const width = measureMapName(provinceName, name.size);
  const height = name.size * 0.8;
  const cos = Math.cos((name.angle * Math.PI) / 180);
  const sin = Math.sin((name.angle * Math.PI) / 180);
  const samples = Math.max(6, Math.round(width / 4));
  const points: Point[] = [];
  for (let i = 0; i <= samples; i++) {
    for (const v of [-0.5, 0, 0.5]) {
      const localX = (i / samples - 0.5) * width;
      const localY = v * height;
      points.push({
        x: name.x + cos * localX - sin * localY,
        y: name.y + sin * localX + cos * localY,
      });
    }
  }

  const hits = (dir: FlagDirection) => {
    const xMin = Math.min(unit.x, unit.x + 45 * dir) - 2;
    const xMax = Math.max(unit.x, unit.x + 45 * dir) + 2;
    let count = 0;
    for (const p of points) {
      if (
        p.x >= xMin &&
        p.x <= xMax &&
        p.y >= unit.y - 43.5 - 2 &&
        p.y <= unit.y - 22.5 + 2
      ) {
        count++;
      }
    }
    return count;
  };

  return hits(1) > hits(-1) ? -1 : 1;
}

/** Unwrap `<svg viewBox="...">...</svg>` into inner markup and viewBox for `<PowerFlag>`. */
export function parseFlagSvg(rawSvg: string): {
  viewBox: string;
  svgInner: string;
} {
  const openMatch = rawSvg.match(/<svg\b([^>]*)>/i);
  const viewBox =
    openMatch?.[1].match(/\bviewBox="([^"]+)"/i)?.[1] ?? '0 0 60 40';
  const svgInner = rawSvg
    .replace(/^[\s\S]*?<svg\b[^>]*>/i, '')
    .replace(/<\/svg>\s*$/i, '')
    .trim();
  return { viewBox, svgInner };
}

const toPoint = ([x, y]: [number, number]): Point => ({ x, y });

export interface BuildMapPackInput {
  manifest: MapManifest;
  nodes: NodeLayer;
  geometry: GeometryLayer;
  style: StyleLayer;
  art: {
    defs?: LoadedArtAsset;
    background?: LoadedArtAsset;
    foreground?: LoadedArtAsset;
  };
  flags: Record<Power, LoadedFlagAsset>;
  openings?: OpeningsLayer;
}

/** Assemble a `LoadedMapPack` from the 4 resource layers plus art/flag assets. */
export function buildLoadedMapPack({
  manifest,
  nodes,
  geometry,
  style,
  art,
  flags,
  openings,
}: BuildMapPackInput): LoadedMapPack {
  const vb = manifest.viewBox;
  const viewBoxString = `${vb.x} ${vb.y} ${vb.width} ${vb.height}`;
  const centerX = vb.x + Math.floor(vb.width / 2);
  const centerY = vb.y + Math.floor(vb.height / 2);

  const allPowers = nodes.powers.map((p) => p.id);
  const powerMeta = {} as Record<Power, PowerMeta>;
  for (const identity of nodes.powers) {
    const pStyle = style.powers[identity.id];
    powerMeta[identity.id] = {
      id: identity.id,
      name: identity.name,
      shortName: identity.shortName,
      adjective: identity.adjective,
      color: pStyle?.color ?? '#64748b',
      fillColor: pStyle?.fillColor ?? '#94a3b8',
      borderColor: pStyle?.borderColor ?? '#334155',
      lightBg: pStyle?.lightBg ?? 'rgba(100, 116, 139, 0.16)',
    };
  }

  const provinceGeometry: Record<string, ProvinceGeometry> = {};
  const layout: MapLayout = {};
  const seaIds = new Set<string>();
  const seaShortNames: Record<string, string> = {};

  for (const [id, border] of Object.entries(geometry.provinces)) {
    const pStyle = style.provinces[id];
    const pNode = nodes.provinces[id];
    const unit = pStyle ? toPoint(pStyle.unit) : { x: centerX, y: centerY };
    const star = pStyle?.star ? toPoint(pStyle.star) : undefined;
    const coastPositions = pStyle?.coasts
      ? Object.fromEntries(
          Object.entries(pStyle.coasts).map(([ck, xy]) => [ck, toPoint(xy)]),
        )
      : undefined;
    const labelPos = pStyle?.name
      ? { x: pStyle.name.x, y: pStyle.name.y }
      : unit;

    provinceGeometry[id] = {
      id,
      path: border.path,
      ...(border.hitPath && { hitPath: border.hitPath }),
      unitPos: unit,
      labelPos,
      ...(star && { scPos: star }),
      ...(coastPositions && { coastPositions }),
      ...(border.coastPaths && { coastPaths: border.coastPaths }),
    };

    const isNonSeaNamed =
      pNode && pNode.type !== 'SEA' && pNode.type !== 'IMPASSABLE';
    layout[id] = {
      unit,
      star,
      name: pStyle?.name,
      flagDirection: computeFlagDirection(
        unit,
        pStyle?.name,
        isNonSeaNamed ? pNode.name : undefined,
        vb.width,
      ),
    };

    if (pNode?.type === 'SEA') {
      seaIds.add(id);
    }
    if (pStyle?.shortName) {
      seaShortNames[id] = pStyle.shortName;
    }
  }

  return {
    manifest,
    viewBoxString,
    centerX,
    centerY,
    nodes,
    geometry,
    style,
    allPowers,
    powerMeta,
    powerStyles: style.powers,
    provinceGeometry,
    allProvinceGeometries: Object.values(provinceGeometry),
    layout,
    seaIds,
    seaShortNames,
    impassableShapes: geometry.impassableShapes ?? [],
    art,
    flags,
    openings: openings?.openings ?? [],
  };
}
