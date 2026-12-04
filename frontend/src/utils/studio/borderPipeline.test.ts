import { describe, expect, it } from 'vitest';
import type { Point } from '../../types/mapPack';
import {
  buildAiFeedbackPrompt,
  buildParameterizedAiPrompt,
} from './aiMapPrompts';
import { auditBorderFidelity } from './borderFidelity';
import { synthesizeBordersForDraft } from './borderPipeline';
import { inferGraphFromBorders } from './inferGraphFromBorders';
import { createBlankStarterDraft } from './studioTemplates';
import {
  createTerrainMask,
  paintTerrainStroke,
  rasterizeGeometryToMask,
  sampleTerrainMaskGrid,
} from './terrainMask';

describe('borderPipeline, terrainMask, inferGraphFromBorders & aiMapPrompts', () => {
  it('Mode A (graph-organic) synthesizes zero-phantom organic polygons', () => {
    const base = createBlankStarterDraft();
    // Triangulate the 2x3 C4 cycle (BET-MID and MID-DEL) so a planar partition exists without diagonals
    const draft = {
      ...base,
      edges: [
        ...base.edges,
        { id: 'e_BET_MID', from: 'BET', to: 'MID', mode: 'army' as const },
        { id: 'e_DEL_MID', from: 'DEL', to: 'MID', mode: 'army' as const },
      ],
    };
    const res = synthesizeBordersForDraft(draft, {
      workflowMode: 'graph-organic',
      style: 'organic',
      smoothing: 2,
      organicJitter: 0.15,
      coastRoughness: 0.6,
      inlandMeander: 0.35,
      curveSmoothing: 1,
      straightSeaLanes: true,
      seed: 42,
      autoPlaceAnchors: true,
    });

    expect(res.unclaimedCells).toBe(0);
    expect(Object.keys(res.geometry.provinces).length).toBe(
      Object.keys(draft.nodes.provinces).length,
    );
    const audit = auditBorderFidelity(draft.nodes, draft.edges, res.geometry);
    expect(audit.phantomBorders).toEqual([]);
  });

  it('Mode B (mask-auto-graph) infers symmetric edges matching rendered borders with 0 mismatches', () => {
    const draft = createBlankStarterDraft();
    const vb = draft.manifest.viewBox;
    let grid = createTerrainMask(vb, 0, 180);
    // Paint northern continent covering ALF, MID, GAM
    grid = paintTerrainStroke(
      grid,
      { x: 140, y: 180 },
      { x: 680, y: 240 },
      120,
      1,
    );

    const res = synthesizeBordersForDraft(
      draft,
      {
        workflowMode: 'mask-auto-graph',
        style: 'organic',
        smoothing: 2,
        organicJitter: 0.15,
        coastRoughness: 0.6,
        inlandMeander: 0.35,
        curveSmoothing: 1,
        straightSeaLanes: true,
        seed: 42,
        autoPlaceAnchors: true,
      },
      grid,
    );

    expect(res.nodes).toBeDefined();
    expect(res.edges).toBeDefined();
    expect(res.unclaimedCells).toBe(0);
    const audit = auditBorderFidelity(
      res.nodes ?? draft.nodes,
      res.edges ?? draft.edges,
      res.geometry,
    );
    expect(audit.missingBorders).toEqual([]);
    expect(audit.phantomBorders).toEqual([]);
  });

  it('Mode C (mask-edge-locked) keeps canonical edges intact inside a painted mask', () => {
    const draft = createBlankStarterDraft();
    const grid = rasterizeGeometryToMask(
      draft.nodes,
      draft.geometry,
      draft.manifest.viewBox,
      180,
    );
    const res = synthesizeBordersForDraft(
      draft,
      {
        workflowMode: 'mask-edge-locked',
        style: 'organic',
        smoothing: 2,
        organicJitter: 0.15,
        coastRoughness: 0.6,
        inlandMeander: 0.35,
        curveSmoothing: 1,
        straightSeaLanes: true,
        seed: 42,
        autoPlaceAnchors: true,
      },
      grid,
    );

    expect(res.unclaimedCells).toBe(0);
    const audit = auditBorderFidelity(draft.nodes, draft.edges, res.geometry);
    expect(audit.phantomBorders).toEqual([]);
  });

  it('paints and samples terrainMask grids and infers edges deterministically', () => {
    const draft = createBlankStarterDraft();
    const vb = draft.manifest.viewBox;
    let grid = createTerrainMask(vb, 0, 120);
    const center: Point = { x: 400, y: 300 };
    expect(sampleTerrainMaskGrid(grid, center)).toBe(0);
    grid = paintTerrainStroke(grid, center, { x: 500, y: 300 }, 60, 1);
    expect(sampleTerrainMaskGrid(grid, center)).toBe(1);
    expect(sampleTerrainMaskGrid(grid, { x: 40, y: 40 })).toBe(0);

    const inferred = inferGraphFromBorders(draft.nodes, draft.geometry);
    expect(inferred.edges.length).toBeGreaterThanOrEqual(1);
  });

  it('generates parameterized AI prompts and structured validator fix prompts', () => {
    const draft = createBlankStarterDraft();
    const brief = buildParameterizedAiPrompt(
      {
        theme: 'Shattered Levant',
        powerCount: 5,
        provinceCount: 32,
        width: 1200,
        height: 900,
        victoryCenters: 12,
        workflow: 'mode-b',
      },
      draft,
    );
    expect(brief).toContain('Shattered Levant');
    expect(brief).toContain('#00ff00');
    expect(brief).toContain('scripts/map_cli.py');

    const fidelity = auditBorderFidelity(
      draft.nodes,
      draft.edges,
      draft.geometry,
    );
    const fix = buildAiFeedbackPrompt(
      draft,
      {
        valid: false,
        errors: [
          {
            code: 'ASYMMETRIC_ARMY_EDGE',
            severity: 'error',
            message: 'Missing return edge',
            provinceId: 'ATH',
          },
        ],
        warnings: [],
        stats: {
          provinceCount: 4,
          landCount: 0,
          coastCount: 3,
          seaCount: 1,
          impassableCount: 0,
          scCount: 3,
          powerCount: 2,
          unitCount: 2,
          victoryCenters: 3,
        },
      },
      fidelity,
    );
    expect(fix).toContain('ASYMMETRIC_ARMY_EDGE');
    expect(fix).toContain('ATH');
  });
});
