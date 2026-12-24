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
 * The same goes for TypeScript: a colour a component sets in script (an inline style, an SVG
 * fill, a value handed to a child) is written as a token, `'var(--order-move)'`, never a literal.
 *
 * The map and its pieces draw the board in the map pack's own colours, so they are exempt.
 */
const EXEMPT = [
  'components/map/',
  'components/pieces/',
  'GameMap',
  'MiniMap',
  'MapPiece',
  'Matrix',
];

/**
 * Script-only exemptions: the map pack loader and Studio handle map colours as data, power
 * colours come from the map pack, and Display Settings draws sample pieces on a sample of board
 * (the dropdown thumbnails and the piece preview card). `test/` holds test fixtures only.
 */
const SCRIPT_EXEMPT = [
  ...EXEMPT,
  'components/studio/',
  'utils/studio/',
  'test/',
  'utils/powerHelpers',
  'header/BoardAppearanceSettings',
  'header/UnitMarkPreview',
  'header/PiecePreviewCard',
];

const srcDir = join(dirname(fileURLToPath(import.meta.url)), '..');

function findFiles(dir: string, wanted: (name: string) => boolean): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return findFiles(full, wanted);
    return wanted(entry.name) ? [full] : [];
  });
}

const toRel = (file: string) => relative(srcDir, file).split('\\').join('/');
const isExempt = (file: string, exempt: string[]) => {
  const rel = toRel(file);
  if (rel.includes('components/map/hud/')) return false;
  return (
    exempt.some((part) => rel.includes(part)) ||
    // The map pack loader at src/map/ (components/map/ is in EXEMPT already).
    rel.startsWith('map/')
  );
};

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
  const rel = toRel(file);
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

/**
 * A colour literal in a script: one that opens a string (`'#2563eb'`, `"rgba(…)"`) or follows
 * `solid ` in a border shorthand. Anchoring on the quote skips issue numbers in comments (#257).
 */
const SCRIPT_COLOUR =
  /(?<=['"`]|\bsolid )(?:#[0-9a-fA-F]{8}\b|#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|rgba?\([^)]*\))/g;

/** `file:line literal` for every colour literal in a script. */
function scriptLiteralsIn(file: string): string[] {
  const rel = toRel(file);
  return readFileSync(file, 'utf8')
    .split('\n')
    .flatMap((text, i) =>
      [...text.matchAll(SCRIPT_COLOUR)]
        .map((match) => match[0])
        .filter((literal) => !isBlackOrWhite(literal))
        .map((literal) => `${rel}:${i + 1} ${literal}`),
    );
}

describe('component stylesheets take their colours from tokens', () => {
  it('has no colour literal outside the exempt map stylesheets', () => {
    const modules = findFiles(join(srcDir, 'components'), (name) =>
      name.endsWith('.module.css'),
    ).filter((file) => !isExempt(file, EXEMPT));
    expect(modules.length).toBeGreaterThan(0);
    expect(modules.flatMap(literalsIn)).toEqual([]);
  });

  it('catches a literal and allows black, white and custom properties', () => {
    expect(isBlackOrWhite('#fff')).toBe(true);
    expect(isBlackOrWhite('rgba(0, 0, 0, 0.4)')).toBe(true);
    expect(isBlackOrWhite('#1d222c')).toBe(false);
  });
});

describe('scripts take their colours from tokens', () => {
  it('has no colour literal outside the exempt map and Studio code', () => {
    const scripts = findFiles(
      srcDir,
      (name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name),
    ).filter((file) => !isExempt(file, SCRIPT_EXEMPT));
    expect(scripts.length).toBeGreaterThan(0);
    expect(scripts.flatMap(scriptLiteralsIn)).toEqual([]);
  });

  it('catches a quoted colour and skips an issue number', () => {
    const literals = (text: string) =>
      [...text.matchAll(SCRIPT_COLOUR)].map((match) => match[0]);
    expect(literals(`badgeColor: '#2563eb',`)).toEqual(['#2563eb']);
    expect(literals('borderLeft: `4px solid #b91c1c`')).toEqual(['#b91c1c']);
    expect(literals(`fill="rgba(148, 163, 184, 0.18)"`)).toEqual([
      'rgba(148, 163, 184, 0.18)',
    ]);
    expect(literals('// issue #257, see #abc')).toEqual([]);
    expect(literals(`fill="var(--chart-label)"`)).toEqual([]);
  });
});
