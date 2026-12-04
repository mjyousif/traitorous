import type { BorderFidelityReport } from './borderFidelity';
import type { MapValidationReport, StudioDraft } from './studioTypes';

export interface AiBriefParams {
  theme: string;
  powerCount: number;
  provinceCount: number;
  width: number;
  height: number;
  victoryCenters: number;
  workflow: 'mode-a' | 'mode-b' | 'mode-c' | 'full-pack';
}

const DATC_NAMING_RULES = [
  'python-diplomacy DATC engine rules:',
  '- Every province ID must be 3 uppercase alphanumeric characters (e.g., ROM, NTH, SYR). NEVER use THE, CUT, TSR, VIA, or order keywords (HOLD, MOVE, FROM, WITH, ARMY, FLEET).',
  '- Power IDs MUST NOT be 1 or 3 characters (use AUSTRIA or UNITED_STATES, never USA or UK) and must not match any province ID or name.',
  '- Every edge must be symmetric (`armyAdj` for land-to-land/coast, `fleetAdj[""]` for sea/coast connections). SEA provinces cannot be in `armyAdj` or hold Supply Centers.',
].join('\n');

export function buildParameterizedAiPrompt(
  params: AiBriefParams,
  draft: StudioDraft,
): string {
  const idSlug =
    params.theme
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '') ||
    draft.manifest.id ||
    'custom_theater';

  const modeGuide =
    params.workflow === 'mode-a'
      ? [
          `Workflow: **Mode A (Graph-First Organic)**. Output ONLY a JSON file containing \`nodes\` (\`powers\`, \`provinces\`, \`startingUnits\`) and \`nodePositions\` (\`{PROV_ID: {x, y}}\`) inside viewBox \`0 0 ${params.width} ${params.height}\`. Leave polygon geometry to \`scripts/map_cli.py build-borders --mode A\` or Map Studio.`,
          'JSON shape: `{"manifest": {"id": "' +
            idSlug +
            '", "name": "' +
            params.theme +
            '", "viewBox": {"x":0,"y":0,"width":' +
            params.width +
            ',"height":' +
            params.height +
            '}, "victoryCenters": ' +
            params.victoryCenters +
            '}, "nodes": {...}, "nodePositions": {"PRO": {"x": 120, "y": 240}}}`',
        ].join('\n')
      : params.workflow === 'mode-b'
        ? [
            'Workflow: **Mode B (Geography-First Silhouette + Dots -> Auto-Graph)**. Produce TWO artifacts:',
            `1) \`silhouette.svg\` (${params.width}x${params.height}) using flat solid fills ONLY: \`#0000ff\` Sea background, \`#00ff00\` Landmasses, \`#ff0000\` Impassable mountains/islands.`,
            '2) `blueprint.json` with `nodes` (`powers`, `provinces` with empty edges, `startingUnits`) and `nodePositions` placed inside the desired Land/Sea regions. Studio / CLI Mode B subdivides the silhouette and infers all symmetric edges automatically.',
          ].join('\n')
        : params.workflow === 'mode-c'
          ? [
              'Workflow: **Mode C (Hybrid: Geography Silhouette + Edge-Locked)**. Produce TWO artifacts:',
              `1) \`silhouette.svg\` (${params.width}x${params.height}) using flat solid fills ONLY: \`#0000ff\` Sea, \`#00ff00\` Landmasses, \`#ff0000\` Impassable islands/peaks.`,
              '2) `blueprint.json` with symmetric `armyAdj`/`fleetAdj` + `nodePositions` placed cleanly inside each province landmass/sea basin so Mode C keeps every edge watertight while strictly obeying your coastlines.',
            ].join('\n')
          : [
              'Workflow: **Full 4-Layer Map Pack** (`.map-pack.json` containing `manifest`, `nodes`, `geometry`, `style`, `openings`).',
              `Every polygon path must be valid non-overlapping SVG inside \`0 0 ${params.width} ${params.height}\` with unit/star/label coordinates inside its province.`,
            ].join('\n');

  return [
    `Create a custom Diplomacy map for Traitorous:`,
    `- Theme / Title: ${params.theme}`,
    `- Scale: ${params.powerCount} playable powers, ~${params.provinceCount} total provinces (mix of COAST, LAND, SEA, optional IMPASSABLE), ${params.victoryCenters} supply centers to win.`,
    `- Canvas ViewBox: 0 0 ${params.width} ${params.height}`,
    '',
    modeGuide,
    '',
    DATC_NAMING_RULES,
    '',
    'Autonomous verification loop (if running locally in repo):',
    '  uv run python scripts/map_cli.py build-borders blueprint.json --mode A --out packed.map-pack.json',
    '  uv run python scripts/map_cli.py validate packed.map-pack.json --strict-borders --json',
    '  uv run python scripts/map_cli.py render packed.map-pack.json --out preview.png',
  ].join('\n');
}

export function buildAiFeedbackPrompt(
  draft: StudioDraft,
  report: MapValidationReport,
  fidelity: BorderFidelityReport,
): string {
  const feedback = {
    mapId: draft.manifest.id,
    name: draft.manifest.name,
    valid: report.valid && fidelity.phantomBorders.length === 0,
    stats: report.stats,
    errors: report.errors.map((e) => ({
      code: e.code,
      provinceId: e.provinceId ?? null,
      powerId: e.powerId ?? null,
      message: e.message,
    })),
    warnings: report.warnings.slice(0, 12).map((w) => ({
      code: w.code,
      provinceId: w.provinceId ?? null,
      message: w.message,
    })),
    borderFidelity: {
      matchedEdges: fidelity.matchedEdgeCount,
      canonicalEdges: fidelity.canonicalEdgeCount,
      missingBorders: fidelity.missingBorders.slice(0, 15),
      phantomBorders: fidelity.phantomBorders.slice(0, 15),
    },
  };

  return [
    `Fix the following validation & border fidelity issues in Diplomacy map "${draft.manifest.name}" (${draft.manifest.id}) and return the updated JSON (preserving valid provinces/powers):`,
    '```json',
    JSON.stringify(feedback, null, 2),
    '```',
  ].join('\n');
}
