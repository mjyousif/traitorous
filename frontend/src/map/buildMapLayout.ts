import type { Power, PowerMeta } from '../types/diplomacy';
import type {
  GeometryLayer,
  LoadedArtAsset,
  LoadedFlagAsset,
  LoadedMapPack,
  MapLayout,
  MapManifest,
  NodeLayer,
  OpeningsLayer,
  Point,
  ProvinceGeometry,
  StyleLayer,
} from '../types/mapPack';

const toPoint = ([x, y]: [number, number]): Point => ({ x, y });

export interface BuildMapPackInput {
  manifest: MapManifest;
  nodes: NodeLayer;
  geometry: GeometryLayer;
  style: StyleLayer;
  art: {
    defs?: LoadedArtAsset;
    background?: LoadedArtAsset;
    overlay?: LoadedArtAsset;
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
      ...(pStyle?.uiColor && { uiColor: pStyle.uiColor }),
    };
  }

  const provinceGeometry: Record<string, ProvinceGeometry> = {};
  const layout: MapLayout = {};
  const seaIds = new Set<string>();

  for (const [id, border] of Object.entries(geometry.provinces)) {
    const pStyle = style.provinces[id];
    const pNode = nodes.provinces[id];
    const unit = pStyle ? toPoint(pStyle.unit) : { x: centerX, y: centerY };
    const star = pStyle?.star ? toPoint(pStyle.star) : undefined;
    const dislodged = pStyle?.dislodged ? toPoint(pStyle.dislodged) : undefined;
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
      ...(dislodged && { dislodgedPos: dislodged }),
      ...(coastPositions && { coastPositions }),
      ...(border.coastPaths && { coastPaths: border.coastPaths }),
    };

    layout[id] = {
      unit,
      star,
      ...(dislodged && { dislodged }),
      name: pStyle?.name,
    };

    if (pNode?.type === 'SEA') {
      seaIds.add(id);
    }
  }

  const allProvinceGeometries = Object.values(provinceGeometry).sort(
    (a, b) => (seaIds.has(a.id) ? 0 : 1) - (seaIds.has(b.id) ? 0 : 1),
  );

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
    allProvinceGeometries,
    layout,
    seaIds,
    impassableShapes: geometry.impassableShapes ?? [],
    art,
    flags,
    openings: openings?.openings ?? [],
  };
}
