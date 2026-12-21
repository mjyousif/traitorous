import { describe, expect, it } from 'vitest';
import { auditBorderFidelity } from './borderFidelity';
import { generateNaturalWorld } from './naturalWorldGenerator';
import { auditWorldLegality } from './worldLegalityAudit';

const TEST_POWERS = [
  { id: 'ATHENS', name: 'Athens', shortName: 'Ath', adjective: 'Athenian' },
  { id: 'SPARTA', name: 'Sparta', shortName: 'Spa', adjective: 'Spartan' },
  { id: 'THEBES', name: 'Thebes', shortName: 'The', adjective: 'Theban' },
];

describe('generateNaturalWorld', () => {
  it.each(['archipelago', 'inland-sea', 'continent'] as const)(
    'generates watertight symmetric %s worlds with zero DATC keyword collisions',
    (template) => {
      const world = generateNaturalWorld({
        template,
        landProvinces: 24,
        seaZones: 8,
        seed: 42,
        existingPowers: TEST_POWERS,
        viewBox: { x: 0, y: 0, width: 1200, height: 900 },
      });

      const provIds = Object.keys(world.nodes.provinces);
      expect(provIds.length).toBeGreaterThanOrEqual(20);
      expect(Object.keys(world.geometry.provinces)).toHaveLength(
        provIds.length,
      );
      expect(world.nodes.startingUnits.length).toBe(TEST_POWERS.length * 2);

      // Verify exact symmetry on both armyAdj and fleetAdj (including PROV/COAST slash refs)
      for (const [id, prov] of Object.entries(world.nodes.provinces)) {
        for (const nb of prov.armyAdj) {
          expect(world.nodes.provinces[nb].armyAdj).toContain(id);
        }
        for (const [coast, targets] of Object.entries(prov.fleetAdj)) {
          const selfRef = coast ? `${id}/${coast}` : id;
          for (const nb of targets) {
            const [nbId, nbCoast = ''] = nb.split('/');
            expect(
              world.nodes.provinces[nbId].fleetAdj[nbCoast] ?? [],
            ).toContain(selfRef);
          }
        }
      }

      // Check fidelity audit passes cleanly against derived edges
      const fidelity = auditBorderFidelity(
        world.nodes,
        world.edges,
        world.geometry,
      );
      expect(fidelity.phantomBorders).toEqual([]);
      expect(fidelity.missingBorders).toEqual([]);
      expect(
        auditWorldLegality(world.nodes, world.geometry, world.edges),
      ).toEqual([]);

      // On continent & archipelago, no land province may touch the map frame edge
      // (which would illegally split the outer ocean without split coasts).
      if (template === 'continent' || template === 'archipelago') {
        for (const [id, prov] of Object.entries(world.nodes.provinces)) {
          if (prov.type === 'SEA') continue;
          const nums =
            world.geometry.provinces[id].path
              .match(/-?\d+(?:\.\d+)?/g)
              ?.map(Number) ?? [];
          for (let i = 0; i + 1 < nums.length; i += 2) {
            expect(nums[i]).toBeGreaterThan(1);
            expect(nums[i]).toBeLessThan(1199);
            expect(nums[i + 1]).toBeGreaterThan(1);
            expect(nums[i + 1]).toBeLessThan(899);
          }
        }
      }
    },
  );

  it('passes zero-defect legality & fidelity across 15 random worlds', () => {
    for (const template of [
      'archipelago',
      'inland-sea',
      'continent',
    ] as const) {
      for (const seed of [1, 7, 19, 42, 88]) {
        const w = generateNaturalWorld({
          template,
          landProvinces: 28,
          seaZones: 10,
          seed,
          existingPowers: TEST_POWERS,
          viewBox: { x: 0, y: 0, width: 1400, height: 1100 },
        });
        const fid = auditBorderFidelity(w.nodes, w.edges, w.geometry);
        expect(fid.missingBorders).toEqual([]);
        expect(fid.phantomBorders).toEqual([]);
        expect(auditWorldLegality(w.nodes, w.geometry, w.edges)).toEqual([]);
      }
    }
  });

  it('is deterministic for the same seed', () => {
    const a = generateNaturalWorld({
      template: 'archipelago',
      landProvinces: 18,
      seaZones: 6,
      seed: 17,
      existingPowers: TEST_POWERS,
      viewBox: { x: 0, y: 0, width: 1000, height: 800 },
    });
    const b = generateNaturalWorld({
      template: 'archipelago',
      landProvinces: 18,
      seaZones: 6,
      seed: 17,
      existingPowers: TEST_POWERS,
      viewBox: { x: 0, y: 0, width: 1000, height: 800 },
    });
    expect(a.edges).toEqual(b.edges);
    expect(a.geometry).toEqual(b.geometry);
  });
});
