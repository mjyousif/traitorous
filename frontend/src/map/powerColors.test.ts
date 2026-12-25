import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { blockPaint } from '../components/pieces/styles/BlockPiece';
import type { MapManifest, StyleLayer } from '../types/mapPack';
import { hexDeltaE } from '../utils/colorDifference';
import { countryColors } from '../utils/countryTones';
import { applySkinStyle } from './mapSkins';

// Two powers' pieces must read apart at a glance on the board and in the sidebar (#550), so
// their colours keep a CIEDE2000 distance. Fills are drawn large and translucent, so they may sit
// closer, but never close to the empty land or sea around them.
const PIECE_MIN = 20;
const FILL_MIN = 12;
const GROUND_MIN = 8;

/**
 * Pairs already too close when this test was added, left for their map's own redesign rather
 * than changed here. Shrink this list; never grow it.
 */
const KNOWN_CLOSE: Record<string, string[]> = {
  ancient_greece: ['ATHENS/MACEDONIA'],
};

const MAPS_DIR = join(dirname(fileURLToPath(import.meta.url)), '../../../maps');
const read = <T>(...parts: string[]): T =>
  JSON.parse(readFileSync(join(MAPS_DIR, ...parts), 'utf8')) as T;

const packs = readdirSync(MAPS_DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name);

/** Every pair of the entries, each once. */
function pairs<T>(items: T[]): [T, T][] {
  return items.flatMap((a, i) =>
    items.slice(i + 1).map((b) => [a, b] as [T, T]),
  );
}

/** "ENGLAND/GERMANY 13.7" for each pair closer than `min`. */
function tooClose(colours: Record<string, string>, min: number): string[] {
  return pairs(Object.keys(colours))
    .map(([a, b]) => [a, b, hexDeltaE(colours[a], colours[b])] as const)
    .filter(([, , d]) => d < min)
    .map(([a, b, d]) => `${a}/${b} ${d.toFixed(1)}`);
}

describe.each(packs)('power colours in the %s map pack', (mapId) => {
  const style = read<StyleLayer>(mapId, 'style.json');
  const manifest = read<MapManifest>(mapId, 'manifest.json');
  const looks: [string, StyleLayer][] = [
    ['base', style],
    ...(manifest.skins ?? []).map(
      (skin) => [skin.id, applySkinStyle(style, skin)] as [string, StyleLayer],
    ),
  ];

  it.each(looks)(
    `keeps every pair of piece colours at least ΔE00 ${PIECE_MIN} apart in the %s look`,
    (_look, look) => {
      const colours = Object.fromEntries(
        Object.entries(look.powers).map(([p, s]) => [p, s.color]),
      );
      const known = KNOWN_CLOSE[mapId] ?? [];
      const close = tooClose(colours, PIECE_MIN);
      expect(
        close.filter((pair) => !known.includes(pair.split(' ')[0])),
      ).toEqual([]);
      // A known pair that has been fixed comes off the list.
      expect(
        known.filter((pair) => !close.some((c) => c.startsWith(`${pair} `))),
      ).toEqual([]);
    },
  );

  // The 1901 theme's blocks are painted deeper than the colour itself, which draws greens together.
  it.each(
    looks.filter(([id]) =>
      manifest.skins?.some((s) => s.id === id && s.themes?.includes('1901')),
    ),
  )(
    `keeps painted blocks at least ΔE00 ${PIECE_MIN} apart in the %s look`,
    (_look, look) => {
      const paints = Object.fromEntries(
        Object.entries(look.powers).map(([p, s]) => [p, blockPaint(s.color)]),
      );
      expect(tooClose(paints, PIECE_MIN)).toEqual([]);
    },
  );

  it.each(looks)(
    `keeps territory fills apart, and off the land and sea, in the %s look`,
    (_look, look) => {
      const fills = Object.fromEntries(
        Object.entries(look.powers).map(([p, s]) => [
          p,
          countryColors(s.color, look.theme.countryTones).fillColor,
        ]),
      );
      expect(tooClose(fills, FILL_MIN)).toEqual([]);
      const ground = [look.theme.neutralFill, look.theme.seaFill];
      const onGround = Object.entries(fills)
        .flatMap(([p, fill]) =>
          ground.map((g) => [p, g, hexDeltaE(fill, g)] as const),
        )
        .filter(([, , d]) => d < GROUND_MIN)
        .map(([p, g, d]) => `${p} on ${g} ${d.toFixed(1)}`);
      expect(onGround).toEqual([]);
    },
  );
});
