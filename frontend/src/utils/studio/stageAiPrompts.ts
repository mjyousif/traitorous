import type { StudioDraft, StudioStage } from './studioTypes';

const RESERVED_RULE =
  'python-diplomacy rules: NEVER use 3-char Province IDs THE, CUT, TSR, VIA (or directives/keywords like HOLD, MOVE, FROM, WITH, ARMY, FLEET). Nation IDs must NOT be 1 or 3 characters (e.g. use UNITED_STATES instead of USA) and must not collide with any province name or ID.';

/** Build a tailored copy-paste AI prompt with exact schemas and current map context. */
export function buildStageAiPrompt(
  draft: StudioDraft,
  stage: StudioStage,
): string {
  const vb = draft.manifest.viewBox;
  const provIds = Object.keys(draft.nodes.provinces).slice(0, 30).join(', ');
  const powerIds = draft.nodes.powers.map((p) => p.id).join(', ');

  switch (stage) {
    case 'nodes':
      return [
        `Generate a Diplomacy \`nodes.json\` graph for map "${draft.manifest.name}" (viewBox ${vb.width}x${vb.height}).`,
        'Return ONLY JSON matching:',
        '{"provinces": {"PRO": {"id": "PRO", "name": "Name", "type": "LAND|COAST|SEA|IMPASSABLE", "isSupplyCenter": true, "homePower": "POWER_ID|null", "coasts": [], "armyAdj": ["NBR"], "fleetAdj": {"": ["SEA"]}}}, "nodePositions": {"PRO": {"x": 200, "y": 150}}}',
        'Ensure edges are symmetric (armyAdj and fleetAdj) and planar (no crossing edges).',
        RESERVED_RULE,
      ].join('\n');
    case 'borders':
      return [
        `Generate non-overlapping organic map borders for "${draft.manifest.name}" within SVG viewBox="${vb.x} ${vb.y} ${vb.width} ${vb.height}".`,
        `Province IDs: ${provIds || 'ALF, BET, BAY'}.`,
        'Return EITHER a labeled `.svg` containing <path id="PRO" d="M ... Z"/> (plus <path id="PRO_NC" .../> for split coasts and data-impassable="true" for peaks) OR a JSON `geometry.json`:',
        '{"provinces": {"PRO": {"path": "M... Z", "coastPaths": {}}}, "impassableShapes": []}',
      ].join('\n');
    case 'art':
      return [
        `Generate an Art Manifest JSON (or inline/upload SVG artwork sized ${vb.width}x${vb.height}) for "${draft.manifest.name}".`,
        'JSON schema:',
        '{"background": {"asset": "art/background.svg", "offsetX": 0, "offsetY": 0, "scale": 1, "opacity": 0.9, "blendMode": "multiply"}, "foreground": {"asset": "art/foreground.svg", "opacity": 1}, "renderNativeBorders": true}',
      ].join('\n');
    case 'style':
      return [
        `Generate a Cartographic Theme & Marker \`style.json\` for "${draft.manifest.name}".`,
        `Powers: ${powerIds}. Provinces: ${provIds}.`,
        'Return JSON matching `{"theme": {"parchment": "#efd3b0", "seaFill": "#9ec5d6", "borderColor": "#2f2a24", ...}, "typography": {...}, "powers": {...}, "provinces": {"PRO": {"unit": [x, y], "star": [x, y], "label": {"x": x, "y": y, "angle": 0, "size": 12}}}, "coastTags": []}`.',
      ].join('\n');
    case 'nations':
      return [
        `Generate Nations, Home SCs & Starting Units JSON for "${draft.manifest.name}".`,
        `Provinces available: ${provIds}.`,
        'Return JSON: `{"name": "Map Name", "victoryCenters": 6, "startSeason": "Spring", "startYear": 1901, "powers": [{"id": "ATHENS", "name": "Athens", "shortName": "Athens", "adjective": "Athenian"}], "powerStyles": {"ATHENS": {"color": "#2563eb", "fillColor": "#60a5fa", "borderColor": "#1d4ed8", "lightBg": "rgba(37,99,235,0.16)"}}, "startingUnits": [{"id": "ATH_A_ATH", "power": "ATHENS", "unitType": "A", "province": "ATH", "coast": null}]}`.',
        RESERVED_RULE,
      ].join('\n');
    case 'publish':
      return [
        `Generate a complete 4-Layer Diplomacy Map Pack bundle JSON (\`manifest\`, \`nodes\`, \`geometry\`, \`style\`, \`openings\`) for "${draft.manifest.name}".`,
        'Ensure every province has polygon path + unit anchor, symmetric armyAdj/fleetAdj, >=2 powers, >=2 supply centers, and zero illegal keywords.',
        RESERVED_RULE,
      ].join('\n');
  }
}

/** Export the current stage's editable data as downloadable JSON. */
export function exportStagePayload(
  draft: StudioDraft,
  stage: StudioStage,
): { filename: string; content: string } {
  const slug = draft.manifest.id || 'custom_map';
  switch (stage) {
    case 'nodes':
      return {
        filename: `${slug}.nodes.json`,
        content: JSON.stringify(
          {
            ...draft.nodes,
            nodePositions: draft.nodePositions,
          },
          null,
          2,
        ),
      };
    case 'borders':
      return {
        filename: `${slug}.geometry.json`,
        content: JSON.stringify(draft.geometry, null, 2),
      };
    case 'art':
      return {
        filename: `${slug}.art.json`,
        content: JSON.stringify(
          {
            ...draft.manifest.layers.art,
            renderNativeBorders: draft.style.theme.renderNativeBorders ?? true,
          },
          null,
          2,
        ),
      };
    case 'style':
      return {
        filename: `${slug}.style.json`,
        content: JSON.stringify(draft.style, null, 2),
      };
    case 'nations':
      return {
        filename: `${slug}.nations.json`,
        content: JSON.stringify(
          {
            name: draft.manifest.name,
            victoryCenters: draft.manifest.victoryCenters,
            startSeason: draft.manifest.startSeason,
            startYear: draft.manifest.startYear,
            powers: draft.nodes.powers,
            powerStyles: draft.style.powers,
            startingUnits: draft.nodes.startingUnits,
          },
          null,
          2,
        ),
      };
    case 'publish':
      return {
        filename: `${slug}.map-pack.json`,
        content: JSON.stringify(
          {
            manifest: draft.manifest,
            nodes: draft.nodes,
            geometry: draft.geometry,
            style: draft.style,
            openings: draft.openings,
          },
          null,
          2,
        ),
      };
  }
}
