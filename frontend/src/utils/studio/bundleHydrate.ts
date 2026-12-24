import type { Point, ProvinceStyle } from '../../types/mapPack';
import { edgesFromNodeLayer } from './planarGraph';
import { parsePolygonPath } from './polygonGenerator';
import type { StudioDraft, StudioMapDetailResponse } from './studioTypes';

/** Hydrate a `StudioDraft` from a fetched `StudioMapDetailResponse` (or cloned template). */
export function buildDraftFromBundle(
  detail: StudioMapDetailResponse,
  options: { cloneAsId?: string; cloneName?: string } = {},
): StudioDraft {
  const nodePositions: Record<string, Point> = {};
  const cx = detail.manifest.viewBox.x + detail.manifest.viewBox.width / 2;
  const cy = detail.manifest.viewBox.y + detail.manifest.viewBox.height / 2;

  for (const pid of Object.keys(detail.nodes.provinces)) {
    const pStyle: ProvinceStyle | undefined = detail.style.provinces[pid];
    if (pStyle?.unit) {
      nodePositions[pid] = { x: pStyle.unit[0], y: pStyle.unit[1] };
      continue;
    }
    const pts = parsePolygonPath(detail.geometry.provinces[pid]?.path ?? '');
    if (pts.length > 0) {
      const sum = pts.reduce(
        (acc, pt) => ({ x: acc.x + pt.x, y: acc.y + pt.y }),
        { x: 0, y: 0 },
      );
      nodePositions[pid] = {
        x: Math.round(sum.x / pts.length),
        y: Math.round(sum.y / pts.length),
      };
    } else {
      nodePositions[pid] = { x: cx, y: cy };
    }
  }

  const isClone = Boolean(options.cloneAsId);
  const nextManifest = isClone
    ? {
        ...detail.manifest,
        id: options.cloneAsId as string,
        name: options.cloneName ?? `${detail.manifest.name} (Copy)`,
        skins: [],
        defaultSkin: undefined,
        layers: {
          ...detail.manifest.layers,
          art: {},
          flags: {},
        },
      }
    : {
        ...detail.manifest,
        id: detail.manifest.id,
        name: options.cloneName ?? detail.manifest.name,
      };
  const nextStyle = isClone
    ? {
        ...detail.style,
        theme: {
          ...detail.style.theme,
          renderNativeBorders: true,
        },
        powers: Object.fromEntries(
          Object.entries(detail.style.powers).map(([pid, pStyle]) => {
            const { flag: _removedFlag, ...rest } = pStyle;
            return [pid, rest];
          }),
        ),
      }
    : detail.style;

  return {
    manifest: nextManifest,
    nodes: detail.nodes,
    geometry: detail.geometry,
    style: nextStyle,
    openings: detail.openings ?? { openings: [] },
    nodePositions,
    edges: edgesFromNodeLayer(detail.nodes),
    meta: isClone
      ? { authorId: null, isPublic: false, isBundled: false, updatedAt: null }
      : detail.meta,
    isNewUnsaved: isClone,
  };
}
