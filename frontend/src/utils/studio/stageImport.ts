import type {
  ArtLayerRef,
  GeometryLayer,
  MapLayerRefs,
  NodeLayer,
  Point,
  PowerStyle,
  ProvinceBorderGeometry,
  ProvinceNodeDef,
  ProvinceStyle,
  StyleLayer,
} from '../../types/mapPack';
import { edgesFromNodeLayer, syncNodeLayerFromEdges } from './planarGraph';
import { buildDraftFromBundle } from './studioTemplates';
import type {
  StudioDraft,
  StudioMapDetailResponse,
  StudioStage,
} from './studioTypes';
import {
  ensureStyleAnchorsForGeometry,
  importBordersSvg,
} from './svgBorderImport';

export interface StageImportOutcome {
  draft: StudioDraft;
  summary: string;
}

function asObj(val: unknown, label: string): Record<string, unknown> {
  if (!val || typeof val !== 'object' || Array.isArray(val)) {
    throw new Error(`${label} must be a JSON object.`);
  }
  return val as Record<string, unknown>;
}

function parseJsonObject(raw: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(
      `Invalid JSON: ${err instanceof Error ? err.message : 'syntax error'}`,
    );
  }
  return asObj(parsed, 'Root payload');
}

export function importNodesJson(
  draft: StudioDraft,
  rawText: string,
): StageImportOutcome {
  const obj = parseJsonObject(rawText);
  const rawProvs = obj.provinces as Record<string, unknown> | undefined;
  if (!rawProvs || typeof rawProvs !== 'object' || Array.isArray(rawProvs)) {
    throw new Error('Nodes JSON must include a `provinces` map.');
  }

  const normalizedProvs: Record<string, ProvinceNodeDef> = {};
  const cx = draft.manifest.viewBox.x + draft.manifest.viewBox.width / 2;
  const cy = draft.manifest.viewBox.y + draft.manifest.viewBox.height / 2;
  const rawPositions = (
    obj.nodePositions && typeof obj.nodePositions === 'object'
      ? obj.nodePositions
      : {}
  ) as Record<string, Partial<Point>>;
  const nextPositions: Record<string, Point> = {};

  for (const [rawPid, rawDef] of Object.entries(rawProvs)) {
    const pid = rawPid.trim().toUpperCase();
    const def = asObj(rawDef, `Province '${rawPid}'`);
    const pType = String(def.type ?? 'LAND').toUpperCase();
    normalizedProvs[pid] = {
      id: pid,
      name: String(def.name ?? pid),
      type: (['LAND', 'COAST', 'SEA', 'IMPASSABLE'].includes(pType)
        ? pType
        : 'LAND') as ProvinceNodeDef['type'],
      isSupplyCenter: Boolean(def.isSupplyCenter),
      homePower: def.homePower ? String(def.homePower).toUpperCase() : null,
      coasts: Array.isArray(def.coasts)
        ? def.coasts.map((c) => String(c).toUpperCase())
        : [],
      armyAdj: Array.isArray(def.armyAdj)
        ? def.armyAdj.map((a) => String(a).toUpperCase())
        : [],
      fleetAdj:
        def.fleetAdj && typeof def.fleetAdj === 'object'
          ? Object.fromEntries(
              Object.entries(def.fleetAdj as Record<string, unknown[]>).map(
                ([ck, arr]) => [
                  ck.toUpperCase(),
                  Array.isArray(arr)
                    ? arr.map((t) => String(t).toUpperCase())
                    : [],
                ],
              ),
            )
          : {},
    };
    const pos =
      rawPositions[rawPid] ?? rawPositions[pid] ?? draft.nodePositions[pid];
    nextPositions[pid] =
      pos && typeof pos.x === 'number' && typeof pos.y === 'number'
        ? { x: pos.x, y: pos.y }
        : draft.style.provinces[pid]?.unit
          ? {
              x: draft.style.provinces[pid].unit[0],
              y: draft.style.provinces[pid].unit[1],
            }
          : { x: cx, y: cy };
  }

  const candidateNodes: NodeLayer = {
    powers: Array.isArray(obj.powers)
      ? (obj.powers as NodeLayer['powers'])
      : draft.nodes.powers,
    provinces: normalizedProvs,
    startingUnits: Array.isArray(obj.startingUnits)
      ? (obj.startingUnits as NodeLayer['startingUnits'])
      : draft.nodes.startingUnits,
  };
  const edges = edgesFromNodeLayer(candidateNodes);
  const syncedProvs = syncNodeLayerFromEdges(normalizedProvs, edges);
  const nextStyles = { ...draft.style.provinces };
  for (const [pid, prov] of Object.entries(syncedProvs)) {
    if (!nextStyles[pid]) {
      const p = nextPositions[pid];
      nextStyles[pid] = {
        unit: [p.x, p.y],
        ...(prov.isSupplyCenter && { star: [p.x - 16, p.y - 16] }),
        name: {
          x: p.x,
          y: p.y + 18,
          angle: 0,
          size: prov.type === 'SEA' ? 11 : 12,
        },
      };
    }
  }

  const nextDraft: StudioDraft = {
    ...draft,
    nodes: { ...candidateNodes, provinces: syncedProvs },
    nodePositions: nextPositions,
    edges,
    style: { ...draft.style, provinces: nextStyles },
  };
  return {
    draft: nextDraft,
    summary: `Imported ${Object.keys(syncedProvs).length} provinces & ${edges.length} edges.`,
  };
}

export function importBordersFile(
  draft: StudioDraft,
  rawText: string,
  filename = '',
): StageImportOutcome {
  const trimmed = rawText.trim();
  const isSvg =
    filename.toLowerCase().endsWith('.svg') ||
    trimmed.startsWith('<svg') ||
    trimmed.startsWith('<?xml');
  if (isSvg) return importBordersSvg(draft, trimmed);

  const obj = parseJsonObject(trimmed);
  const rawProvs = asObj(obj.provinces, '`provinces`');
  const nextProvs: Record<string, ProvinceBorderGeometry> = {
    ...draft.geometry.provinces,
  };
  let count = 0;
  for (const [rawPid, val] of Object.entries(rawProvs)) {
    const pid = rawPid.trim().toUpperCase();
    const g = asObj(val, `geometry.provinces.${rawPid}`);
    if (typeof g.path !== 'string' || !g.path.trim()) continue;
    nextProvs[pid] = {
      path: g.path.trim(),
      ...(typeof g.hitPath === 'string' && { hitPath: g.hitPath }),
      ...(g.coastPaths && typeof g.coastPaths === 'object'
        ? { coastPaths: g.coastPaths as Record<string, string> }
        : {}),
    };
    count++;
  }
  if (count === 0) {
    throw new Error(
      'Geometry JSON did not contain any valid province `path` entries.',
    );
  }
  const nextGeom: GeometryLayer = {
    provinces: nextProvs,
    impassableShapes: Array.isArray(obj.impassableShapes)
      ? (obj.impassableShapes as GeometryLayer['impassableShapes'])
      : draft.geometry.impassableShapes,
  };
  return {
    draft: {
      ...draft,
      geometry: nextGeom,
      style: {
        ...draft.style,
        provinces: ensureStyleAnchorsForGeometry(
          draft,
          nextGeom,
          draft.nodes.provinces,
        ),
      },
    },
    summary: `Imported ${count} border polygon(s) from JSON.`,
  };
}

export function importArtManifestJson(
  draft: StudioDraft,
  rawText: string,
): StageImportOutcome {
  const obj = parseJsonObject(rawText);
  const curArt = draft.manifest.layers.art;
  const pickRef = (
    slot: 'background' | 'foreground' | 'defs',
  ): ArtLayerRef | undefined => {
    const v = obj[slot];
    if (v === null) return undefined;
    if (!v || typeof v !== 'object') return curArt[slot];
    return v as ArtLayerRef;
  };
  const nextArt: MapLayerRefs['art'] = {
    background: pickRef('background'),
    foreground: pickRef('foreground'),
    defs: pickRef('defs'),
  };
  const renderNativeBorders =
    typeof obj.renderNativeBorders === 'boolean'
      ? obj.renderNativeBorders
      : draft.style.theme.renderNativeBorders;

  return {
    draft: {
      ...draft,
      manifest: {
        ...draft.manifest,
        layers: { ...draft.manifest.layers, art: nextArt },
      },
      style: {
        ...draft.style,
        theme: { ...draft.style.theme, renderNativeBorders },
      },
    },
    summary: 'Applied Art manifest layer refs & alignment.',
  };
}

function isObj(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

/** Lay each imported province style over the existing one, so omitted fields are kept. */
function mergeProvinceStyles(
  current: StyleLayer['provinces'],
  incoming: unknown,
): StyleLayer['provinces'] {
  if (!isObj(incoming)) return current;
  const next = { ...current };
  for (const [pid, val] of Object.entries(incoming)) {
    if (!isObj(val)) continue;
    const { name, coasts, ...rest } = val;
    next[pid] = {
      ...current[pid],
      ...rest,
      ...(isObj(name) && { name: { ...current[pid]?.name, ...name } }),
      ...(isObj(coasts) && { coasts: { ...current[pid]?.coasts, ...coasts } }),
    } as ProvinceStyle;
  }
  return next;
}

export function importStyleJson(
  draft: StudioDraft,
  rawText: string,
): StageImportOutcome {
  const obj = parseJsonObject(rawText);
  const nextStyle: StyleLayer = {
    theme:
      obj.theme && typeof obj.theme === 'object'
        ? { ...draft.style.theme, ...(obj.theme as StyleLayer['theme']) }
        : draft.style.theme,
    typography:
      obj.typography && typeof obj.typography === 'object'
        ? {
            ...draft.style.typography,
            ...(obj.typography as StyleLayer['typography']),
          }
        : draft.style.typography,
    powers:
      obj.powers && typeof obj.powers === 'object'
        ? {
            ...draft.style.powers,
            ...(obj.powers as Record<string, PowerStyle>),
          }
        : draft.style.powers,
    provinces: mergeProvinceStyles(draft.style.provinces, obj.provinces),
    coastTags: Array.isArray(obj.coastTags)
      ? (obj.coastTags as StyleLayer['coastTags'])
      : draft.style.coastTags,
  };
  return {
    draft: { ...draft, style: nextStyle },
    summary: 'Imported cartographic styles & marker placements.',
  };
}

export function importNationsJson(
  draft: StudioDraft,
  rawText: string,
): StageImportOutcome {
  const obj = parseJsonObject(rawText);
  const powers = Array.isArray(obj.powers)
    ? (obj.powers as NodeLayer['powers'])
    : draft.nodes.powers;
  const incomingStyles = (
    obj.powerStyles && typeof obj.powerStyles === 'object'
      ? obj.powerStyles
      : obj.styles && typeof obj.styles === 'object'
        ? obj.styles
        : {}
  ) as Record<string, PowerStyle>;
  const nextPowerStyles: Record<string, PowerStyle> = {
    ...draft.style.powers,
    ...incomingStyles,
  };
  for (const p of powers) {
    if (!nextPowerStyles[p.id]) {
      nextPowerStyles[p.id] = {
        color: '#2563eb',
        fillColor: '#60a5fa',
        borderColor: '#1d4ed8',
        lightBg: 'rgba(37, 99, 235, 0.16)',
      };
    }
  }
  return {
    draft: {
      ...draft,
      manifest: {
        ...draft.manifest,
        ...(typeof obj.name === 'string' && obj.name.trim()
          ? { name: obj.name.trim() }
          : {}),
        ...(typeof obj.victoryCenters === 'number'
          ? { victoryCenters: obj.victoryCenters }
          : {}),
        ...(obj.startSeason === 'Spring' || obj.startSeason === 'Fall'
          ? { startSeason: obj.startSeason }
          : {}),
        ...(typeof obj.startYear === 'number'
          ? { startYear: obj.startYear }
          : {}),
      },
      nodes: {
        ...draft.nodes,
        powers,
        startingUnits: Array.isArray(obj.startingUnits)
          ? (obj.startingUnits as NodeLayer['startingUnits'])
          : draft.nodes.startingUnits,
      },
      style: { ...draft.style, powers: nextPowerStyles },
    },
    summary: `Imported ${powers.length} nation(s) & starting forces.`,
  };
}

export function importFullBundleJson(
  draft: StudioDraft,
  rawText: string,
): StageImportOutcome {
  const obj = parseJsonObject(rawText);
  if (!obj.manifest || !obj.nodes || !obj.geometry || !obj.style) {
    throw new Error(
      'Full Map Pack JSON must include `manifest`, `nodes`, `geometry`, and `style`.',
    );
  }
  const detail: StudioMapDetailResponse = {
    manifest: {
      ...(obj.manifest as StudioMapDetailResponse['manifest']),
      id: draft.manifest.id,
    },
    nodes: obj.nodes as StudioMapDetailResponse['nodes'],
    geometry: obj.geometry as StudioMapDetailResponse['geometry'],
    style: obj.style as StudioMapDetailResponse['style'],
    openings: (obj.openings as StudioMapDetailResponse['openings']) ?? {
      openings: [],
    },
    meta: draft.meta,
  };
  const hydrated = buildDraftFromBundle(detail);
  return {
    draft: { ...hydrated, isNewUnsaved: draft.isNewUnsaved },
    summary: `Imported Map Pack bundle '${hydrated.manifest.name}'.`,
  };
}

export function importStagePayload(
  draft: StudioDraft,
  stage: StudioStage,
  rawText: string,
  filename = '',
): StageImportOutcome {
  switch (stage) {
    case 'nodes':
      return importNodesJson(draft, rawText);
    case 'borders':
      return importBordersFile(draft, rawText, filename);
    case 'art':
      return importArtManifestJson(draft, rawText);
    case 'style':
      return importStyleJson(draft, rawText);
    case 'nations':
      return importNationsJson(draft, rawText);
    case 'publish':
      return importFullBundleJson(draft, rawText);
  }
}
