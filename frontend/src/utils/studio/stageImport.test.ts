// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { buildStageAiPrompt } from './stageAiPrompts';
import { importStagePayload } from './stageImport';
import { createAegeanStarterDraft } from './studioTemplates';

describe('stageImport', () => {
  it('imports nodes JSON and rebuilds symmetric edges', () => {
    const draft = createAegeanStarterDraft();
    const payload = JSON.stringify({
      provinces: {
        ALF: {
          id: 'ALF',
          name: 'Alpha',
          type: 'LAND',
          isSupplyCenter: true,
          homePower: 'ATHENS',
          coasts: [],
          armyAdj: ['BET'],
          fleetAdj: {},
        },
        BET: {
          id: 'BET',
          name: 'Beta',
          type: 'LAND',
          isSupplyCenter: true,
          homePower: 'SPARTA',
          coasts: [],
          armyAdj: [],
          fleetAdj: {},
        },
      },
      nodePositions: { ALF: { x: 100, y: 120 }, BET: { x: 250, y: 120 } },
    });
    const out = importStagePayload(draft, 'nodes', payload, 'nodes.json');
    expect(Object.keys(out.draft.nodes.provinces)).toEqual(['ALF', 'BET']);
    expect(out.draft.nodes.provinces.BET.armyAdj).toEqual(['ALF']);
    expect(out.draft.edges).toHaveLength(1);
  });

  it('imports labeled SVG borders by province ID, coast suffix, and impassable tag', () => {
    const draft = createAegeanStarterDraft();
    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 700">
        <path id="ATH" d="M 100 100 L 200 100 L 200 200 Z" />
        <polygon data-province="COR" points="200,100 300,100 300,200 200,200" />
        <path id="OLY" data-impassable="true" d="M 10 10 L 60 10 L 35 55 Z" />
      </svg>
    `;
    const out = importStagePayload(draft, 'borders', svg, 'aegean.svg');
    expect(out.draft.manifest.viewBox.width).toBe(1000);
    expect(out.draft.geometry.provinces.ATH.path).toBe(
      'M 100 100 L 200 100 L 200 200 Z',
    );
    expect(out.draft.geometry.provinces.COR.path).toContain(
      'M200,100 L300,100',
    );
    expect(
      out.draft.geometry.impassableShapes.some((s) => s.id === 'OLY'),
    ).toBe(true);
  });

  it('imports art, style, nations, and full bundle payloads cleanly', () => {
    const draft = createAegeanStarterDraft();

    const artRes = importStagePayload(
      draft,
      'art',
      JSON.stringify({
        background: { asset: 'art/background.svg', opacity: 0.7 },
        renderNativeBorders: false,
      }),
    );
    expect(artRes.draft.manifest.layers.art.background?.opacity).toBe(0.7);
    expect(artRes.draft.style.theme.renderNativeBorders).toBe(false);

    const styleRes = importStagePayload(
      draft,
      'style',
      JSON.stringify({ theme: { parchment: '#ffffff' } }),
    );
    expect(styleRes.draft.style.theme.parchment).toBe('#ffffff');

    const nationRes = importStagePayload(
      draft,
      'nations',
      JSON.stringify({
        name: 'Updated Aegean',
        powers: [
          {
            id: 'CORINTH',
            name: 'Corinth',
            shortName: 'Corinth',
            adjective: 'Corinthian',
          },
        ],
      }),
    );
    expect(nationRes.draft.manifest.name).toBe('Updated Aegean');
    expect(nationRes.draft.nodes.powers[0].id).toBe('CORINTH');
    expect(nationRes.draft.style.powers.CORINTH).toBeDefined();

    const bundleRes = importStagePayload(
      draft,
      'publish',
      JSON.stringify({
        manifest: { ...draft.manifest, name: 'Imported Full Map' },
        nodes: draft.nodes,
        geometry: draft.geometry,
        style: draft.style,
        openings: draft.openings,
      }),
    );
    expect(bundleRes.draft.manifest.name).toBe('Imported Full Map');
  });

  it('rejects empty/unmatched SVG gracefully without mutating', () => {
    const draft = createAegeanStarterDraft();
    expect(() =>
      importStagePayload(
        draft,
        'borders',
        '<svg xmlns="http://www.w3.org/2000/svg"><path id="UNKNOWN" d="M0,0 L1,1 Z"/></svg>',
        'bad.svg',
      ),
    ).toThrow(/No shapes matched/);
  });

  it('keeps the province style fields a partial import does not mention', () => {
    const draft = createAegeanStarterDraft();
    const before = {
      ...draft.style.provinces.ATH,
      name: { x: 1, y: 2, angle: -20, size: 14, spacing: 1.5 },
      coasts: { NC: [1, 1], SC: [2, 2] } as Record<string, [number, number]>,
    };
    draft.style.provinces.ATH = before;

    const out = importStagePayload(
      draft,
      'style',
      JSON.stringify({
        provinces: {
          ATH: { unit: [5, 5], name: { x: 5, y: 9 }, coasts: { NC: [3, 3] } },
          SPA: null,
          COR: 'nonsense',
        },
      }),
    );

    expect(out.draft.style.provinces.ATH).toEqual({
      ...before,
      unit: [5, 5],
      name: { ...before.name, x: 5, y: 9 },
      coasts: { NC: [3, 3], SC: [2, 2] },
    });
    expect(out.draft.style.provinces.SPA).toEqual(draft.style.provinces.SPA);
    expect(out.draft.style.provinces.COR).toEqual(draft.style.provinces.COR);
  });

  it('asks the style AI prompt for the `name` anchor', () => {
    const prompt = buildStageAiPrompt(createAegeanStarterDraft(), 'style');
    expect(prompt).toContain('"name": {"x": x, "y": y');
    expect(prompt).not.toContain('"label"');
  });
});
