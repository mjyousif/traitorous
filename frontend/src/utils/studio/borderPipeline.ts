import type {
  GeometryLayer,
  ImpassableShape,
  NodeLayer,
  Point,
  ProvinceBorderGeometry,
  ProvinceStyle,
} from '../../types/mapPack';
import { inferGraphFromBorders } from './inferGraphFromBorders';
import { buildMaskedBorderCells } from './maskedSubdivider';
import { buildOrganicBorderCells } from './organicBorderEngine';
import {
  buildCoastPath,
  computePolylabel,
  generateBordersFromGraph,
  serializeMultiPolygonPath,
  serializePolygonPath,
} from './polygonGenerator';
import type { BorderGenOptions, StudioDraft, StudioEdge } from './studioTypes';
import {
  rasterizeGeometryToMask,
  sampleTerrainMaskGrid,
  type TerrainMaskGrid,
} from './terrainMask';
import { buildLockedSilhouetteBorders } from './worldCrop/lockedSilhouetteBorders';

export interface SynthesizeBordersResult {
  geometry: GeometryLayer;
  provinceStyles: Record<string, ProvinceStyle>;
  edges?: StudioEdge[];
  nodes?: NodeLayer;
  summary: string;
  unclaimedCells: number;
  fallbackReason?: string;
}

function buildStylesAndGeom(
  ringsMap: Map<string, Point[][]>,
  decorativePolys: Point[][],
  nodes: NodeLayer,
  nodePositions: Record<string, Point>,
  existingStyles: Record<string, ProvinceStyle>,
  autoPlaceAnchors: boolean,
): {
  geometry: GeometryLayer;
  provinceStyles: Record<string, ProvinceStyle>;
} {
  const provincesGeom: Record<string, ProvinceBorderGeometry> = {};
  const impassableShapes: ImpassableShape[] = decorativePolys
    .filter((p) => p.length >= 3)
    .map((poly, idx) => ({
      id: `impassable_dec_${idx}`,
      kind: 'path',
      geometry: serializePolygonPath(poly),
    }));
  const nextStyles: Record<string, ProvinceStyle> = { ...existingStyles };

  for (const pid of Object.keys(nodes.provinces)) {
    const rings = ringsMap.get(pid);
    if (!rings || rings.length === 0 || rings[0].length < 3) continue;
    const primary = rings[0];
    const path =
      rings.length === 1
        ? serializePolygonPath(primary)
        : serializeMultiPolygonPath(rings);
    const prov = nodes.provinces[pid];
    const center = computePolylabel(primary);
    let coastPaths: Record<string, string> | undefined;
    let coastAnchors: Record<string, [number, number]> | undefined;

    if (prov.coasts.length > 0) {
      coastPaths = {};
      coastAnchors = {};
      for (const coast of prov.coasts) {
        const targets = (prov.fleetAdj[coast] ?? [])
          .map((t) => nodePositions[t.split('/')[0]])
          .filter((pt): pt is Point => Boolean(pt));
        const built = buildCoastPath(center, targets);
        if (built) {
          coastPaths[coast] = built.path;
          coastAnchors[coast] = built.anchor;
        }
      }
    }

    provincesGeom[pid] = {
      path,
      ...(coastPaths && Object.keys(coastPaths).length > 0 && { coastPaths }),
    };

    if (prov.type === 'IMPASSABLE') {
      impassableShapes.push({
        id: `impassable_${pid}`,
        kind: 'path',
        geometry: path,
      });
    }

    const prevStyle = existingStyles[pid];
    if (autoPlaceAnchors || !prevStyle) {
      const unit: [number, number] = [center.x, center.y];
      nextStyles[pid] = {
        unit,
        ...(prov.isSupplyCenter && {
          star: [center.x - 16, center.y - 16] as [number, number],
        }),
        ...(coastAnchors &&
          Object.keys(coastAnchors).length > 0 && { coasts: coastAnchors }),
        name: {
          x: center.x,
          y: center.y + 18,
          angle: prevStyle?.name?.angle ?? 0,
          size: prevStyle?.name?.size ?? (prov.type === 'SEA' ? 11 : 12),
        },
        ...(prevStyle?.shortName && { shortName: prevStyle.shortName }),
        ...(prevStyle?.dislodged && { dislodged: prevStyle.dislodged }),
      };
    }
  }

  return {
    geometry: { provinces: provincesGeom, impassableShapes },
    provinceStyles: nextStyles,
  };
}

/**
 * Unified border synthesizer supporting Mode A (Graph-First Organic & Legacy presets),
 * Mode B (Terrain Silhouette -> Auto-Graph), and Mode C (Terrain Silhouette + Edge-Locked).
 */
export function synthesizeBordersForDraft(
  draft: StudioDraft,
  options: BorderGenOptions,
  terrainMask?: TerrainMaskGrid | null,
): SynthesizeBordersResult {
  const mode = options.workflowMode ?? 'graph-organic';
  const count = Object.keys(draft.nodes.provinces).length;

  // When a draft carries a locked vector silhouette from World Crop, never
  // destroy its exact coastlines with rasterized micro-meshes — only generate
  // internal borders (gently snapping to IRL admin_0 / admin_1 / river lines).
  if (
    draft.lockedSilhouette &&
    draft.lockedSilhouette.landPolygons.length > 0
  ) {
    const lockedNodes = Object.values(draft.nodes.provinces)
      .filter((p) => Boolean(draft.nodePositions[p.id]))
      .map((p) => ({
        id: p.id,
        x: draft.nodePositions[p.id].x,
        y: draft.nodePositions[p.id].y,
        type:
          p.type === 'SEA'
            ? ('sea' as const)
            : p.type === 'IMPASSABLE'
              ? ('impassable' as const)
              : ('land' as const),
        isSupplyCenter: p.isSupplyCenter,
        coasts: p.coasts,
        fleetAdj: p.fleetAdj,
      }));
    const built = buildLockedSilhouetteBorders(
      draft.manifest.viewBox,
      draft.lockedSilhouette,
      lockedNodes,
      draft.style.provinces,
      options,
      draft.edges,
      draft.nodePositions,
    );
    return {
      ...built,
      summary: `Locked Silhouette: Generated internal borders for ${Object.keys(built.geometry.provinces).length} provinces (exact coastline preserved).`,
      unclaimedCells: 0,
    };
  }

  if (mode === 'graph-organic') {
    const preset = options.style ?? 'organic';
    if (preset !== 'organic') {
      const res = generateBordersFromGraph(
        draft.nodes,
        draft.nodePositions,
        draft.style.provinces,
        draft.manifest.viewBox,
        options,
        draft.edges,
      );
      return {
        ...res,
        summary: res.fallbackReason
          ? `Synthesized ${count} province polygons (Voronoi fallback). ${res.fallbackReason}`
          : `Synthesized ${count} province polygons (${preset}).`,
        unclaimedCells: 0,
      };
    }
    const organic = buildOrganicBorderCells(
      draft.nodes,
      draft.nodePositions,
      draft.manifest.viewBox,
      options,
      draft.edges,
    );
    const built = buildStylesAndGeom(
      organic.multiCells,
      [],
      draft.nodes,
      draft.nodePositions,
      draft.style.provinces,
      options.autoPlaceAnchors,
    );
    return {
      ...built,
      summary: `Mode A: Synthesized ${Object.keys(built.geometry.provinces).length} organic provinces (${organic.meshCells} micro-cells).`,
      unclaimedCells: 0,
    };
  }

  const maskGrid =
    terrainMask ??
    rasterizeGeometryToMask(
      draft.nodes,
      draft.geometry,
      draft.manifest.viewBox,
    );
  const sampleMask = (pt: Point) => sampleTerrainMaskGrid(maskGrid, pt);
  const isModeC = mode === 'mask-edge-locked';

  const masked = buildMaskedBorderCells(
    draft.nodes,
    draft.nodePositions,
    draft.manifest.viewBox,
    options,
    sampleMask,
    isModeC ? draft.edges : undefined,
  );
  const built = buildStylesAndGeom(
    masked.multiCells,
    masked.decorativeImpassablePolys,
    draft.nodes,
    draft.nodePositions,
    draft.style.provinces,
    options.autoPlaceAnchors,
  );

  if (mode === 'mask-auto-graph') {
    const inferred = inferGraphFromBorders(draft.nodes, built.geometry);
    return {
      ...built,
      edges: inferred.edges,
      nodes: inferred.nodes,
      summary: `Mode B: Subdivided silhouette into ${Object.keys(built.geometry.provinces).length} provinces and inferred ${inferred.inferredCount} graph edges.`,
      unclaimedCells: masked.unclaimedLandCells + masked.unclaimedSeaCells,
    };
  }

  return {
    ...built,
    summary: `Mode C: Subdivided silhouette into ${Object.keys(built.geometry.provinces).length} edge-locked provinces (${masked.meshCells} micro-cells).`,
    unclaimedCells: masked.unclaimedLandCells + masked.unclaimedSeaCells,
  };
}
