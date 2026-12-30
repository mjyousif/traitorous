import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyzeDraftClient } from '../clientValidation';
import {
  buildStarterNodesForPreset,
  findRegionStarterKit,
} from './regionStarterPresets';
import { buildCroppedSilhouette } from './silhouetteGeometry';
import { buildStudioHandoffDraft } from './studioHandoff';
import { type GeoJsonFeatureCollection, REGION_PRESETS } from './types';

const REAL_LAND = JSON.parse(
  readFileSync('public/studio-geo/ne_110m_land.json', 'utf8'),
) as GeoJsonFeatureCollection;

describe('regionStarterPresets', () => {
  it('defines a valid starter kit for every region preset', () => {
    for (const preset of REGION_PRESETS) {
      const kit = findRegionStarterKit(preset.id);
      expect(kit, preset.id).toBeDefined();
      if (!kit) continue;
      expect(kit.powers.length).toBeGreaterThanOrEqual(2);
      const powerIds = new Set(kit.powers.map((p) => p.id));
      const provIds = new Set<string>();
      let scCount = 0;

      for (const p of kit.provinces) {
        expect(p.id).toMatch(/^[A-Z0-9]{3}$/);
        expect(provIds.has(p.id), `${preset.id}:${p.id}`).toBe(false);
        provIds.add(p.id);
        expect(p.lon).toBeGreaterThanOrEqual(preset.bbox.minLon);
        expect(p.lon).toBeLessThanOrEqual(preset.bbox.maxLon);
        expect(p.lat).toBeGreaterThanOrEqual(preset.bbox.minLat);
        expect(p.lat).toBeLessThanOrEqual(preset.bbox.maxLat);
        if (p.isSupplyCenter) scCount++;
        if (p.homePower) {
          expect(powerIds.has(p.homePower)).toBe(true);
          expect(p.isSupplyCenter).toBe(true);
        }
      }
      expect(scCount).toBeGreaterThanOrEqual(kit.powers.length * 2);
    }
  });

  it('projects starter nodes inside viewBox and hands off valid Studio drafts for all presets', () => {
    let sawSplitCoasts = false;
    let sawImpassable = false;

    for (const preset of REGION_PRESETS) {
      const silhouette = buildCroppedSilhouette({
        bbox: preset.bbox,
        projection: 'equirectangular',
        resolution: '110m',
        landData: REAL_LAND,
        maxVertices: 800,
      });
      const nodes = buildStarterNodesForPreset(preset.id, silhouette);
      expect(nodes.length, preset.id).toBeGreaterThan(10);
      for (const n of nodes) {
        expect(n.x).toBeGreaterThanOrEqual(silhouette.viewBox.x);
        expect(n.x).toBeLessThanOrEqual(
          silhouette.viewBox.x + silhouette.viewBox.width,
        );
        expect(n.y).toBeGreaterThanOrEqual(silhouette.viewBox.y);
        expect(n.y).toBeLessThanOrEqual(
          silhouette.viewBox.y + silhouette.viewBox.height,
        );
      }
      const { draft } = buildStudioHandoffDraft(silhouette, nodes, {
        bbox: preset.bbox,
        resolution: '110m',
        maxVertices: 800,
        layers: [],
      });
      const kit = findRegionStarterKit(preset.id)!;
      expect(draft.nodes.powers.length, preset.id).toBe(kit.powers.length);
      for (const p of draft.nodes.powers) {
        expect(
          draft.style.powers[p.id]?.flagDesign,
          `${preset.id}:${p.id}`,
        ).toBeDefined();
      }
      for (const prov of Object.values(draft.nodes.provinces)) {
        if (prov.type === 'IMPASSABLE') sawImpassable = true;
        if (prov.coasts.length > 0) {
          sawSplitCoasts = true;
          for (const c of prov.coasts) {
            expect(
              draft.style.provinces[prov.id]?.coasts?.[c],
              `${preset.id}:${prov.id}/${c}`,
            ).toBeDefined();
            expect(
              draft.geometry.provinces[prov.id]?.coastPaths?.[c],
              `${preset.id}:${prov.id}/${c} coastPath`,
            ).toBeTruthy();
            expect(
              draft.style.coastTags.some(
                (t) => t.id === `coast_${prov.id}_${c}`,
              ),
              `${preset.id}:${prov.id}/${c} coastTag`,
            ).toBe(true);
          }
        }
      }
      expect(
        draft.nodes.startingUnits.length,
        preset.id,
      ).toBeGreaterThanOrEqual(kit.powers.length * 2);
      expect(analyzeDraftClient(draft).errors, preset.id).toEqual([]);
    }

    expect(sawSplitCoasts).toBe(true);
    expect(sawImpassable).toBe(true);
  });
});
