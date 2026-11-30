import type { PieceStyle, TerritoryNames } from '../utils/displayPrefs';
import {
  AUTHENTIC_NAMES_SVG,
  EUROPE_PROVINCE_GEOMETRY,
  type Point,
} from './europeMapGeometry';
import { measureMapName } from './mapTextMetrics';
import { provinceAbbreviation } from './provinceAbbreviations';

/**
 * Canonical map placements shared by every piece style, including `classic`.
 *
 * `CANONICAL_ROWS` records every standardized override on top of `EUROPE_PROVINCE_GEOMETRY`:
 * a province with no `unit` keeps its `unitPos`, and one with no `star` keeps its `scPos`.
 * Note that `EUROPE_PROVINCE_GEOMETRY.CLY.unitPos` lies in the North Atlantic, so the
 * canonical layout moves it ashore across all styles.
 *
 * `mapLayouts.test.ts` checks every placement against the province outlines, so a
 * value can be edited here by hand and the test will say if it stops fitting.
 */

export interface MapNamePlacement {
  /** Centre of the name. */
  x: number;
  y: number;
  angle: number;
  size: number;
}

export type FlagDirection = 1 | -1;

export interface ProvinceLayout {
  unit: Point;
  star?: Point;
  /** Absent for sea zones, whose names live in `SHARED_MAP_NAMES_SVG`. */
  name?: MapNamePlacement;
  flagDirection: FlagDirection;
}

export type MapLayout = Record<string, ProvinceLayout>;

interface LayoutRow {
  /** Centre x, centre y, angle, size. */
  name?: [number, number, number, number];
  unit?: [number, number];
  star?: [number, number];
}

export const LAND_PROVINCE_NAMES: Record<string, string> = {
  ALB: 'Albania',
  ANK: 'Ankara',
  APU: 'Apulia',
  ARM: 'Armenia',
  BEL: 'Belgium',
  BER: 'Berlin',
  BOH: 'Bohemia',
  BRE: 'Brest',
  BUD: 'Budapest',
  BUL: 'Bulgaria',
  BUR: 'Burgundy',
  CLY: 'Clyde',
  CON: 'Constantinople',
  DEN: 'Denmark',
  EDI: 'Edinburgh',
  FIN: 'Finland',
  GAL: 'Galicia',
  GAS: 'Gascony',
  GRE: 'Greece',
  HOL: 'Holland',
  KIE: 'Kiel',
  LON: 'London',
  LVN: 'Livonia',
  LVP: 'Liverpool',
  MAR: 'Marseilles',
  MOS: 'Moscow',
  MUN: 'Munich',
  NAF: 'North Africa',
  NAP: 'Naples',
  NWY: 'Norway',
  PAR: 'Paris',
  PIC: 'Picardy',
  PIE: 'Piedmont',
  POR: 'Portugal',
  PRU: 'Prussia',
  ROM: 'Rome',
  RUH: 'Ruhr',
  RUM: 'Rumania',
  SER: 'Serbia',
  SEV: 'Sevastopol',
  SIL: 'Silesia',
  SMY: 'Smyrna',
  SPA: 'Spain',
  STP: 'St. Petersburg',
  SWE: 'Sweden',
  SYR: 'Syria',
  TRI: 'Trieste',
  TUN: 'Tunis',
  TUS: 'Tuscany',
  TYR: 'Tyrolia',
  UKR: 'Ukraine',
  VEN: 'Venice',
  VIE: 'Vienna',
  WAL: 'Wales',
  WAR: 'Warsaw',
  YOR: 'Yorkshire',
};

const CANONICAL_ROWS: Record<string, LayoutRow> = {
  ADR: { unit: [830.6, 1124.1] },
  AEG: { unit: [1028, 1268] },
  ALB: { name: [884, 1121.5, 60, 13], unit: [871, 1139] },
  ANK: { name: [1259.6, 1085.4, -14, 16] },
  APU: { name: [776, 1132, 25, 16], unit: [739, 1109] },
  ARM: { name: [1437, 1111, 0, 16] },
  BEL: { name: [511, 774.5, 35, 16], unit: [538, 768], star: [516, 760] },
  BER: { name: [700.5, 723.5, 5, 16] },
  BLA: { unit: [1224.2, 1018.6] },
  BOH: { name: [754.1, 831, 0, 16] },
  BRE: { name: [350, 835, 0, 16], unit: [350.1, 866.1] },
  BUD: { name: [915.9, 920.6, 0, 16] },
  BUL: { name: [1007.5, 1056.6, -1, 16] },
  BUR: { name: [488, 917, -20, 16] },
  CLY: { name: [383, 480, -35, 15], unit: [359, 518] },
  CON: { name: [1120, 1159, -20, 14], unit: [1069, 1143] },
  DEN: { name: [636, 590, -55, 11], unit: [681, 614], star: [652, 589] },
  EDI: { name: [403, 524, -43, 11.5], unit: [397, 563], star: [396, 505] },
  FIN: { name: [935, 314, 0, 16], unit: [939.1, 345.3] },
  GAL: { name: [915, 823, 0, 16], unit: [965.9, 835.1] },
  GAS: { name: [375.5, 966.5, 0, 16] },
  GRE: { name: [926.9, 1173.6, 33, 16] },
  HEL: { unit: [550, 623] },
  HOL: { name: [538, 733, -15, 13], unit: [558, 701], star: [527, 713] },
  KIE: { name: [623.5, 744.5, 0, 16] },
  LON: { name: [406.5, 717.5, -20, 16], unit: [420, 735], star: [400, 737] },
  LVN: { name: [963.4, 567.4, 0, 16] },
  LVP: { name: [387, 637, -65, 12], unit: [379, 608], star: [393, 654] },
  MAR: { name: [477, 990, 0, 16] },
  MOS: { name: [1296.3, 493.4, -3, 16] },
  MUN: { name: [645.3, 861.2, 0, 16] },
  NAF: { name: [300, 1318, 0, 16], unit: [208.1, 1314.3] },
  NAP: { name: [749.5, 1142.5, 30, 16] },
  NWY: { name: [663, 411, 0, 16] },
  PAR: { name: [429.5, 859.5, 0, 16], unit: [411.9, 890.2], star: [445, 874] },
  PIC: { name: [459.5, 803.5, 0, 16] },
  PIE: { name: [586, 986, 0, 16] },
  POR: {
    name: [140, 1039, -30, 16],
    unit: [118.3, 1085.1],
    star: [97.4, 1110],
  },
  PRU: { name: [833, 675, -23, 16], unit: [783.3, 686] },
  ROM: { name: [692, 1100.5, 30, 16], unit: [695, 1078], star: [683, 1112] },
  RUH: { name: [579, 806, 0, 16] },
  RUM: { name: [1016.7, 978.9, -4, 16], unit: [1014.4, 1008.8] },
  SER: { name: [901.5, 1023.5, 0, 16] },
  SEV: { name: [1410.9, 781.6, -1, 16] },
  SIL: { name: [740, 769, 0, 16], unit: [794, 769] },
  SKA: { unit: [671, 510] },
  SMY: { name: [1238.3, 1198.1, -11, 16] },
  SPA: { name: [243, 1087, 0, 16] },
  STP: { name: [1150, 300, 0, 16] },
  SWE: { name: [757.2, 463.6, 0, 16] },
  SYR: { name: [1435, 1276, 0, 16], unit: [1428, 1246] },
  TRI: { name: [800, 1005, 0, 16], unit: [802, 1040] },
  TUN: {
    name: [582, 1337.5, 0, 16],
    unit: [594.1, 1304.9],
    star: [576.9, 1291.5],
  },
  TUS: { name: [646.5, 1034.5, 40, 16], unit: [640, 1056] },
  TYR: { name: [681.5, 919.5, 0, 16] },
  TYS: { unit: [683.9, 1204.4] },
  UKR: { name: [1137.1, 777.5, -19, 16] },
  VEN: { name: [682, 1035.5, 40, 14] },
  VIE: { name: [803, 884, 0, 16], unit: [805.6, 936.5] },
  WAL: { name: [339, 727.5, 5, 15] },
  WAR: { name: [928, 725, 0, 16], unit: [897.1, 746.7], star: [927.3, 741.6] },
  WES: { unit: [419, 1183] },
  YOR: { name: [409.5, 658.5, -60, 14], unit: [421, 680] },
};

const MAP_RIGHT_EDGE = 1524;
const FLAG_EDGE_MARGIN = 48;

/**
 * Picks whether a flag flies right (`1`) or flips left (`-1`) so the cloth avoids
 * covering its own province name or running off the right edge of the map.
 */
export function computeFlagDirection(
  unit: Point,
  name: MapNamePlacement | undefined,
  provinceName: string | undefined,
): FlagDirection {
  if (unit.x + FLAG_EDGE_MARGIN > MAP_RIGHT_EDGE) return -1;
  if (!name || !provinceName) return 1;

  const width = measureMapName(provinceName, name.size);
  const height = name.size * 0.8;
  const cos = Math.cos((name.angle * Math.PI) / 180);
  const sin = Math.sin((name.angle * Math.PI) / 180);
  const samples = Math.max(6, Math.round(width / 4));
  const points: Point[] = [];
  for (let i = 0; i <= samples; i++) {
    for (const v of [-0.5, 0, 0.5]) {
      const localX = (i / samples - 0.5) * width;
      const localY = v * height;
      points.push({
        x: name.x + cos * localX - sin * localY,
        y: name.y + sin * localX + cos * localY,
      });
    }
  }

  const hits = (dir: FlagDirection) => {
    const xMin = Math.min(unit.x, unit.x + 45 * dir) - 2;
    const xMax = Math.max(unit.x, unit.x + 45 * dir) + 2;
    let count = 0;
    for (const p of points) {
      if (
        p.x >= xMin &&
        p.x <= xMax &&
        p.y >= unit.y - 43.5 - 2 &&
        p.y <= unit.y - 22.5 + 2
      ) {
        count++;
      }
    }
    return count;
  };

  return hits(1) > hits(-1) ? -1 : 1;
}

const toPoint = ([x, y]: [number, number]): Point => ({ x, y });

function buildCanonicalLayout(rows: Record<string, LayoutRow>): MapLayout {
  const layout: MapLayout = {};
  for (const [id, geom] of Object.entries(EUROPE_PROVINCE_GEOMETRY)) {
    const row = rows[id] ?? {};
    const unit = row.unit ? toPoint(row.unit) : geom.unitPos;
    const name: MapNamePlacement | undefined = row.name && {
      x: row.name[0],
      y: row.name[1],
      angle: row.name[2],
      size: row.name[3],
    };
    layout[id] = {
      unit,
      star: row.star ? toPoint(row.star) : geom.scPos,
      name,
      flagDirection: computeFlagDirection(unit, name, LAND_PROVINCE_NAMES[id]),
    };
  }
  return layout;
}

export const CANONICAL_LAYOUT: MapLayout = buildCanonicalLayout(CANONICAL_ROWS);

export function getMapLayout(_style?: PieceStyle): MapLayout {
  return CANONICAL_LAYOUT;
}

const COAST_TAGS = new Set(['NC', 'SC', 'EC']);

/**
 * Sea names and coast tags, which read the same in every style. They come out of
 * `AUTHENTIC_NAMES_SVG` so the classic map and the canonical styles can't drift apart.
 */
export const SHARED_MAP_NAMES_SVG = [
  ...AUTHENTIC_NAMES_SVG.matchAll(/<text\b[^>]*>.*?<\/text>/gs),
]
  .map(([markup]) => markup)
  .filter((markup) => {
    const text = [...markup.matchAll(/<tspan\b[^>]*>(.*?)<\/tspan>/gs)]
      .map(([, inner]) => inner.replace(/<[^>]+>/g, '').trim())
      .join(' ');
    return (
      COAST_TAGS.has(text) || (text.length > 3 && text === text.toUpperCase())
    );
  })
  .join('');

/**
 * Canonical map-coordinate offsets `[dx, dy]` for selected shared sea names
 * and coast tags (keyed by `<text id="...">` in `SHARED_MAP_NAMES_SVG`).
 */
const CANONICAL_SHARED_NAME_OFFSETS: Record<string, [number, number]> = {
  'Helgoland-Bight': [0, 5],
  'Tyrhennian-Sea': [10, -5],
  'ADRIATIC-SEA': [-10, -15],
  SC: [-0.5, -2.5],
  EC: [-2.5, -1],
};

function applySharedNameOffsets(
  svg: string,
  offsets: Record<string, [number, number]>,
): string {
  return svg.replace(/<text\b[^>]*>/g, (openTag) => {
    const idMatch = openTag.match(/\bid="([^"]+)"/);
    if (!idMatch) return openTag;
    const delta = offsets[idMatch[1]];
    if (!delta) return openTag;
    const [dx, dy] = delta;
    const shift = `translate(${dx} ${dy})`;
    if (/\btransform="/.test(openTag)) {
      return openTag.replace(
        /\btransform="([^"]*)"/,
        `transform="${shift} $1"`,
      );
    }
    return openTag.replace(/>$/, ` transform="${shift}">`);
  });
}

const CANONICAL_SHARED_MAP_NAMES_SVG = applySharedNameOffsets(
  SHARED_MAP_NAMES_SVG,
  CANONICAL_SHARED_NAME_OFFSETS,
);

function numberAttr(tag: string, name: string): number | null {
  const match = tag.match(new RegExp(`\\s${name}="([-\\d.]+)"`));
  return match ? Number(match[1]) : null;
}

/**
 * Which sea each `<text id>` in the shared sea-name SVG labels. Only seas are
 * listed: land names are drawn from the province table, so they follow the
 * setting on their own, while sea names are fixed SVG text that must be rewritten.
 */
export const SEA_NAME_TEXT_IDS: Record<string, string> = {
  'WEST-MEDITERRANEAN': 'WES',
  'Gulf-of-Lyon': 'LYO',
  'MID-ATLANTIC': 'MAO',
  'Tyrhennian-Sea': 'TYS',
  'ADRIATIC-SEA': 'ADR',
  'IONIAN-SEA': 'ION',
  'AEGEAN-SEA': 'AEG',
  'EAST-MED': 'EAS',
  'BLACK-SEA': 'BLA',
  'BALTIC-SEA': 'BAL',
  SKA: 'SKA',
  'BARENTS-SEA': 'BAR',
  'Gulf-of-Bothnia': 'BOT',
  'Helgoland-Bight': 'HEL',
  'IRISH-SEA': 'IRI',
  'ENGLISH-CHANNEL': 'ENG',
  'North-Sea': 'NTH',
  'N.-ATLANTIC': 'NAO',
  'Norwegian-Sea': 'NWG',
};

/**
 * Swaps each sea name for its upper-case abbreviation, centred where the full
 * name (one line or two) was set, keeping the label's angle and type.
 */
export function abbreviateSeaNames(svg: string): string {
  return svg.replace(
    /(<text\b[^>]*>)(.*?)(<\/text>)/gs,
    (whole, openTag: string, inner: string, closeTag: string) => {
      const id = openTag.match(/\bid="([^"]+)"/)?.[1];
      const sea = id ? SEA_NAME_TEXT_IDS[id] : undefined;
      if (!sea) return whole;
      const size = numberAttr(openTag, 'font-size') ?? 12;
      const lines = [...inner.matchAll(/<tspan\b([^>]*)>(.*?)<\/tspan>/gs)];
      if (lines.length === 0) return whole;
      let sumX = 0;
      let sumY = 0;
      for (const [, attrs, text] of lines) {
        const lineSize = numberAttr(attrs, 'font-size') ?? size;
        const spacing =
          numberAttr(attrs, 'letter-spacing') ??
          numberAttr(openTag, 'letter-spacing') ??
          0;
        const label = text.replace(/<[^>]+>/g, '').trim();
        const width =
          measureMapName(label, lineSize) +
          spacing * Math.max(label.length - 1, 0);
        sumX += (numberAttr(attrs, 'x') ?? 0) + width / 2;
        sumY += numberAttr(attrs, 'y') ?? 0;
      }
      const x = (sumX / lines.length).toFixed(2);
      const y = (sumY / lines.length).toFixed(2);
      const label = provinceAbbreviation(sea);
      return `${openTag}<tspan x="${x}" y="${y}" text-anchor="middle" style="text-anchor:middle">${label}</tspan>${closeTag}`;
    },
  );
}

const ABBREVIATED_SHARED_MAP_NAMES_SVG = abbreviateSeaNames(
  CANONICAL_SHARED_MAP_NAMES_SVG,
);

/** Returns the shared sea/coast SVG labels for the canonical styles. */
export function getSharedMapNamesSvg(
  _style?: PieceStyle,
  territoryNames: TerritoryNames = 'full',
): string {
  return territoryNames === 'abbreviated'
    ? ABBREVIATED_SHARED_MAP_NAMES_SVG
    : CANONICAL_SHARED_MAP_NAMES_SVG;
}

/** Sea names short enough to fit on a pill in the Name as piece style. */
export const SEA_SHORT_NAMES: Record<string, string> = {
  ADR: 'Adriatic',
  AEG: 'Aegean',
  BAL: 'Baltic',
  BAR: 'Barents',
  BLA: 'Black Sea',
  BOT: 'Bothnia',
  EAS: 'E. Med',
  ENG: 'Channel',
  HEL: 'Helgoland',
  ION: 'Ionian',
  IRI: 'Irish Sea',
  LYO: 'Lyon',
  MAO: 'Mid Atlantic',
  NAO: 'N. Atlantic',
  NTH: 'North Sea',
  NWG: 'Norwegian',
  SKA: 'Skagerrak',
  TYS: 'Tyrrhenian',
  WES: 'W. Med',
};
