import type {
  GeometryLayer,
  MapViewBox,
  Point,
  ProvinceBorderGeometry,
  ProvinceNodeDef,
  ProvinceStyle,
} from '../../types/mapPack';
import {
  computePolylabel,
  parsePolygonPath,
  serializePolygonPath,
} from './polygonGenerator';
import type { StudioDraft } from './studioTypes';

function svgPointsToPath(pointsAttr: string, close: boolean): string {
  const nums = pointsAttr.match(/-?\d+(?:\.\d+)?/g);
  if (!nums || nums.length < 6) return '';
  const pts: Point[] = [];
  for (let i = 0; i + 1 < nums.length; i += 2) {
    pts.push({ x: Number(nums[i]), y: Number(nums[i + 1]) });
  }
  const d = serializePolygonPath(pts);
  return close ? d : d.replace(/\s*Z$/, '');
}

function parseSvgViewBox(svgEl: Element): MapViewBox | null {
  const raw = svgEl.getAttribute('viewBox');
  if (!raw) return null;
  const nums = raw
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  if (
    nums.length === 4 &&
    nums.every((n) => Number.isFinite(n)) &&
    nums[2] > 0 &&
    nums[3] > 0
  ) {
    return { x: nums[0], y: nums[1], width: nums[2], height: nums[3] };
  }
  return null;
}

/** Populate missing unit/star/label anchors using Polylabel when borders change. */
export function ensureStyleAnchorsForGeometry(
  draft: StudioDraft,
  geometry: GeometryLayer,
  provinces: Record<string, ProvinceNodeDef>,
): Record<string, ProvinceStyle> {
  const nextStyles: Record<string, ProvinceStyle> = {
    ...draft.style.provinces,
  };
  for (const [pid, geom] of Object.entries(geometry.provinces)) {
    const prov = provinces[pid];
    const pts = parsePolygonPath(geom.path);
    const center =
      pts.length >= 3
        ? computePolylabel(pts)
        : (draft.nodePositions[pid] ?? {
            x: Math.round(draft.manifest.viewBox.width / 2),
            y: Math.round(draft.manifest.viewBox.height / 2),
          });
    const prev = nextStyles[pid];
    if (!prev || pts.length >= 3) {
      nextStyles[pid] = {
        unit: prev?.unit ?? [center.x, center.y],
        ...(prov?.isSupplyCenter && {
          star:
            prev?.star ?? ([center.x - 16, center.y - 16] as [number, number]),
        }),
        ...(prev?.coasts && { coasts: prev.coasts }),
        name: prev?.name ?? {
          x: center.x,
          y: center.y + 18,
          angle: 0,
          size: prov?.type === 'SEA' ? 11 : 12,
        },
        ...(prev?.shortName && { shortName: prev.shortName }),
        ...(prev?.dislodged && { dislodged: prev.dislodged }),
      };
    }
  }
  return nextStyles;
}

/** Parse `<path>/<polygon>/<polyline>` province borders and impassable shapes from an SVG string. */
export function importBordersSvg(
  draft: StudioDraft,
  rawSvg: string,
): { draft: StudioDraft; summary: string } {
  const parser = new DOMParser();
  const doc = parser.parseFromString(rawSvg, 'image/svg+xml');
  if (doc.querySelector('parsererror')) {
    throw new Error('Could not parse SVG markup.');
  }
  const svgEl = doc.documentElement;
  if (!svgEl || svgEl.tagName.toLowerCase() !== 'svg') {
    throw new Error('Uploaded file does not contain a root <svg> element.');
  }

  const nextViewBox = parseSvgViewBox(svgEl) ?? draft.manifest.viewBox;
  const provIds = Object.keys(draft.nodes.provinces);
  const byUpper = new Map(provIds.map((id) => [id.toUpperCase(), id]));
  const nextProvinces: Record<string, ProvinceBorderGeometry> = {
    ...draft.geometry.provinces,
  };
  const impassable = [...draft.geometry.impassableShapes];
  let matched = 0;

  for (const el of Array.from(
    doc.querySelectorAll('path, polygon, polyline'),
  )) {
    const d =
      el.tagName.toLowerCase() === 'path'
        ? (el.getAttribute('d') ?? '').trim()
        : svgPointsToPath(
            el.getAttribute('points') ?? '',
            el.tagName.toLowerCase() === 'polygon',
          );
    if (!d) continue;

    const dataProv = el.getAttribute('data-province')?.trim().toUpperCase();
    const rawId = el.getAttribute('id')?.trim().toUpperCase() ?? '';
    const isImp =
      el.getAttribute('data-impassable') === 'true' ||
      rawId.startsWith('IMPASSABLE');
    if (isImp) {
      const impId =
        el.getAttribute('id') || `impassable_svg_${impassable.length + 1}`;
      const idx = impassable.findIndex((s) => s.id === impId);
      const shape = { id: impId, kind: 'path' as const, geometry: d };
      if (idx >= 0) impassable[idx] = shape;
      else impassable.push(shape);
      matched++;
      continue;
    }

    const token = dataProv || rawId;
    const coastMatch = token.match(/^([A-Z0-9]{3})[_-]([A-Z]{2,4})$/);
    if (coastMatch && byUpper.has(coastMatch[1])) {
      const pid = byUpper.get(coastMatch[1]) as string;
      const cur = nextProvinces[pid] ?? { path: '' };
      nextProvinces[pid] = {
        ...cur,
        coastPaths: { ...(cur.coastPaths ?? {}), [coastMatch[2]]: d },
      };
      matched++;
      continue;
    }

    const pid = byUpper.get(token);
    if (pid) {
      const cur = nextProvinces[pid];
      nextProvinces[pid] = {
        ...(cur ?? {}),
        path: d,
      };
      matched++;
    }
  }

  if (matched === 0) {
    throw new Error(
      `No shapes matched province IDs (${provIds.slice(0, 8).join(', ')}). Set id="PRO" or data-province="PRO" on <path>/<polygon> elements.`,
    );
  }

  const nextGeom: GeometryLayer = {
    provinces: nextProvinces,
    impassableShapes: impassable,
  };
  const nextStyles = ensureStyleAnchorsForGeometry(
    draft,
    nextGeom,
    draft.nodes.provinces,
  );
  return {
    draft: {
      ...draft,
      manifest: { ...draft.manifest, viewBox: nextViewBox },
      geometry: nextGeom,
      style: { ...draft.style, provinces: nextStyles },
    },
    summary: `Imported ${matched} SVG shape(s) onto canvas borders.`,
  };
}
