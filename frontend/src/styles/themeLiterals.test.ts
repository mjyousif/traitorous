import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * A component stylesheet takes every colour from a token, so a theme package can restyle it
 * without a code change (docs/frontend/styling-and-themes.md#theme-packages). A literal colour
 * would stay the same in every theme. Black and white are allowed (shadows, scrims, ink on a
 * coloured badge), and so is a literal that only sets a custom property's value.
 *
 * The map and its pieces draw the board in the map pack's own colours, so they are exempt.
 */
const EXEMPT = [
  'components/map/',
  'components/pieces/',
  'components/studio/',
  'GameMap',
  'MiniMap',
  'MapPiece',
  'Matrix',
];

const srcDir = join(dirname(fileURLToPath(import.meta.url)), '..');

function findModules(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return findModules(full);
    return entry.name.endsWith('.module.css') ? [full] : [];
  });
}

const COLOUR =
  /#[0-9a-fA-F]{8}\b|#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|rgba?\([^)]*\)/g;

function isBlackOrWhite(literal: string): boolean {
  const lit = literal.toLowerCase();
  if (lit.startsWith('#')) {
    const hex =
      lit.length === 4
        ? [...lit.slice(1)].map((c) => c + c).join('')
        : lit.slice(1, 7);
    return hex === '000000' || hex === 'ffffff';
  }
  const [r, g, b] = (lit.match(/[\d.]+/g) ?? []).map(Number);
  return (
    (r === 0 && g === 0 && b === 0) || (r === 255 && g === 255 && b === 255)
  );
}

/** `file:line literal` for every colour literal outside a custom-property declaration. */
function literalsIn(file: string): string[] {
  const rel = relative(srcDir, file).split('\\').join('/');
  const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, (c) =>
    c.replace(/[^\n]/g, ' '),
  );
  const found: string[] = [];
  // Declarations end at `;` or `}`; a custom property's value may span lines.
  let line = 1;
  for (const decl of css.split(/(?<=[;{}])/)) {
    const body = decl.replace(/^[\s{}]+/, '');
    if (!body.startsWith('--') && !body.includes('url(')) {
      for (const match of body.matchAll(COLOUR)) {
        if (!isBlackOrWhite(match[0])) {
          const at =
            line +
            (decl.slice(0, decl.indexOf(match[0])).match(/\n/g)?.length ?? 0);
          found.push(`${rel}:${at} ${match[0]}`);
        }
      }
    }
    line += decl.match(/\n/g)?.length ?? 0;
  }
  return found;
}

describe('component stylesheets take their colours from tokens', () => {
  it('has no colour literal outside the exempt map stylesheets', () => {
    const modules = findModules(join(srcDir, 'components')).filter(
      (file) =>
        !EXEMPT.some((part) => file.split('\\').join('/').includes(part)),
    );
    expect(modules.length).toBeGreaterThan(0);
    expect(modules.flatMap(literalsIn)).toEqual([]);
  });

  it('catches a literal and allows black, white and custom properties', () => {
    expect(isBlackOrWhite('#fff')).toBe(true);
    expect(isBlackOrWhite('rgba(0, 0, 0, 0.4)')).toBe(true);
    expect(isBlackOrWhite('#1d222c')).toBe(false);
  });
});
