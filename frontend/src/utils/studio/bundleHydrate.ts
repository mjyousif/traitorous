import { ensureAutoSkinsOnManifest } from '../../map/autoMapSkins';
import type { Point, ProvinceStyle } from '../../types/mapPack';
import { edgesFromNodeLayer } from './planarGraph';
import { parsePolygonPath } from './polygonPaths';
import type { StudioDraft, StudioMapDetailResponse } from './studioTypes';

/** The draft Studio edits, from a saved map. */
export function buildDraftFromBundle(
  detail: StudioMapDetailResponse,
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

  return {
    manifest: ensureAutoSkinsOnManifest(detail.manifest),
    nodes: detail.nodes,
    geometry: detail.geometry,
    style: detail.style,
    openings: detail.openings ?? { openings: [] },
    nodePositions,
    edges: edgesFromNodeLayer(detail.nodes),
    meta: detail.meta,
    isNewUnsaved: false,
  };
}
