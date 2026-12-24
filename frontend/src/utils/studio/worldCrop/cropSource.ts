import type { MapCropLayer, MapCropSource } from '../../../types/mapPack';
import type { StudioDraft } from '../studioTypes';
import { loadNaturalEarthBundle } from './naturalEarthLoader';
import { buildCroppedSilhouette } from './silhouetteGeometry';
import type { CroppedSilhouette, LockedSilhouetteData } from './types';

export function toLockedSilhouette(
  silhouette: CroppedSilhouette,
): LockedSilhouetteData {
  const { landPolygons, borderLines, admin1Lines, riverLines } = silhouette;
  return {
    landPolygons,
    borderLines,
    admin1Lines,
    riverLines,
    impassableHints: silhouette.impassableHints,
  };
}

/** What a saved map keeps of its crop. The coastline itself is rebuilt from this. */
export function buildCropSource(
  silhouette: CroppedSilhouette,
  maxVertices: number,
  layers: Record<MapCropLayer, boolean>,
): MapCropSource {
  const all: MapCropLayer[] = ['rivers', 'borders', 'admin1', 'glaciated'];
  return {
    bbox: silhouette.bbox,
    resolution: silhouette.resolution,
    maxVertices,
    layers: all.filter((layer) => layers[layer]),
  };
}

/** Adds the coastline a saved map was cropped from. Rejects if the world data cannot load. */
export async function restoreLockedSilhouette(
  draft: StudioDraft,
): Promise<StudioDraft> {
  const { crop } = draft.geometry;
  if (!crop) return draft;
  const { land, lakes, rivers, borders, admin1, glaciated } =
    await loadNaturalEarthBundle(crop.resolution, {
      loadRivers: crop.layers.includes('rivers'),
      loadBorders: crop.layers.includes('borders'),
      loadAdmin1: crop.layers.includes('admin1'),
      loadGlaciated: crop.layers.includes('glaciated'),
    });
  const silhouette = buildCroppedSilhouette({
    bbox: crop.bbox,
    projection: 'equirectangular',
    resolution: crop.resolution,
    landData: land,
    lakesData: lakes,
    riversData: rivers,
    bordersData: borders,
    admin1Data: admin1,
    glaciatedData: glaciated,
    viewBox: draft.manifest.viewBox,
    maxVertices: crop.maxVertices,
  });
  return { ...draft, lockedSilhouette: toLockedSilhouette(silhouette) };
}
