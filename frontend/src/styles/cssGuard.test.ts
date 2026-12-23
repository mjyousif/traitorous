import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const stylesDir = dirname(fileURLToPath(import.meta.url));
const srcDir = join(stylesDir, '..');

/** The absolute path of every `.css` file under `dir`. */
function findSheets(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return findSheets(full);
    return entry.name.endsWith('.css') ? [full] : [];
  });
}

/** Every stylesheet's text, by path relative to styles/ (a sheet of styles/ starts with "./"). */
const sheets: Record<string, string> = Object.fromEntries(
  findSheets(srcDir).map((file) => {
    const rel = relative(stylesDir, file).split('\\').join('/');
    return [rel.startsWith('.') ? rel : `./${rel}`, readFileSync(file, 'utf8')];
  }),
);
const indexSource = sheets['./index.css'];

const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');

/** The text before each top-level `{` and each top-level `;`, so rules and at-rules can be told apart. */
function topLevelStatements(css: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  const text = stripComments(css);
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '{') {
      if (depth === 0) out.push(text.slice(start, i).trim());
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) start = i + 1;
    } else if (ch === ';' && depth === 0) {
      out.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  // A brace inside a string would unbalance this, and hide the rules after it.
  if (depth !== 0) throw new Error('Unbalanced braces in a stylesheet');
  return out.filter(Boolean);
}

const paths = Object.keys(sheets).sort();
const isModule = (path: string) => path.endsWith('.module.css');
const isStyles = (path: string) => /^\.\/[^/]+\.css$/.test(path);
const LAYERS = ['components', 'compact'];

describe('stylesheets', () => {
  it('finds the stylesheets', () => {
    expect(paths.length).toBeGreaterThan(20);
  });

  it('keeps every stylesheet in styles/ or beside its component as a *.module.css', () => {
    // Paths here are relative to styles/, so a sheet in styles/ starts with "./".
    const stray = paths.filter((path) => !isModule(path) && !isStyles(path));
    expect(stray).toEqual([]);
  });

  it('puts every rule of a CSS module inside the components or compact layer', () => {
    // Unlayered rules beat every layer, and an unknown layer name creates a new layer that ranks
    // after compact, so either would outrank the phone layout.
    const unlayered = paths.filter(isModule).flatMap((path) =>
      topLevelStatements(sheets[path])
        .filter(
          (statement) =>
            !LAYERS.some((layer) => statement === `@layer ${layer}`),
        )
        .map((statement) => `${path}: ${statement}`),
    );
    expect(unlayered).toEqual([]);
  });

  it('imports every sheet of styles/ into the base layer from index.css', () => {
    const imports = [
      ...stripComments(indexSource).matchAll(
        /@import\s+["']([^"']+)["']\s+layer\(([^)]+)\)/g,
      ),
    ];
    const expected = paths.filter(
      (path) => isStyles(path) && path !== './index.css',
    );
    expect(imports.map((m) => m[1]).sort()).toEqual(expected.sort());
    expect(imports.filter((m) => m[2].trim() !== 'base')).toEqual([]);
  });

  it('declares the layers in index.css, and nothing else but imports', () => {
    const statements = topLevelStatements(indexSource);
    expect(statements[0]).toBe('@layer base, components, compact');
    expect(statements.slice(1).every((s) => s.startsWith('@import'))).toBe(
      true,
    );
  });

  it('never targets a hashed CSS module class with :global(.class)', () => {
    // CSS Modules hash class names, so :global(.some-module-class) silently fails to match.
    // Only classes genuinely defined in styles/*.css may appear inside :global(.class).
    const globalClasses = new Set(
      paths
        .filter((path) => isStyles(path) && path !== './index.css')
        .flatMap((path) =>
          Array.from(
            stripComments(sheets[path]).matchAll(
              /\.([a-zA-Z_-][a-zA-Z0-9_-]*)/g,
            ),
            (m) => m[1],
          ),
        ),
    );
    const invalid = paths.filter(isModule).flatMap((path) =>
      Array.from(
        stripComments(sheets[path]).matchAll(/:global\(([^)]+)\)/g),
        (m) => m[1],
      ).flatMap((inner) =>
        Array.from(inner.matchAll(/\.([a-zA-Z_-][a-zA-Z0-9_-]*)/g), (m) => m[1])
          .filter((cls) => !globalClasses.has(cls))
          .map((cls) => `${path}: :global(.${cls})`),
      ),
    );
    expect(invalid).toEqual([]);
  });

  // Without a GPU (Firefox with hardware acceleration off) every blurred box is redrawn on the CPU:
  // the blurred scrim and map overlays made Display Settings take 140-370ms to open, and panning
  // re-blurred them each frame. The boxes are 80-96% opaque, so the blur barely showed.
  it('forbids backdrop-filter, which is slow to draw without a GPU', () => {
    const offenders = Object.entries(sheets)
      .filter(([, css]) => /backdrop-filter/.test(stripComments(css)))
      .map(([path]) => path);
    expect(offenders).toEqual([]);
  });

  it('forbids width @media queries in *.module.css', () => {
    // Breakpoints belong solely in COMPACT_LAYOUT_QUERY (useCompactLayout.ts) via [data-layout='compact'].
    const widthQuery =
      /@media\s*[^{]*\b(?:(?:min|max)-)?(?:device-)?width\b[^{]*/gi;
    const violations = paths
      .filter(isModule)
      .flatMap((path) =>
        Array.from(
          stripComments(sheets[path]).matchAll(widthQuery),
          (m) => `${path}: ${m[0].trim()}`,
        ),
      );
    expect(violations).toEqual([]);
  });

  it('forbids raw numeric z-index >= 10 without var(--z-...) in *.module.css', () => {
    const zIndexDecl = /\bz-index\s*:\s*([^;}\n]+)/gi;
    const violations = paths.filter(isModule).flatMap((path) =>
      Array.from(stripComments(sheets[path]).matchAll(zIndexDecl), (m) => {
        const raw = m[1].replace(/\s*!important\s*$/i, '').trim();
        return /^\d+$/.test(raw) && Number(raw) >= 10
          ? [`${path}: z-index: ${raw}`]
          : [];
      }).flat(),
    );
    expect(violations).toEqual([]);
  });

  it('keeps every eased corner on the theme corner scale in *.module.css', () => {
    // A theme sets its shape with --corner-scale alone, so a pixel corner it can't reach is a
    // bug. Square (0), pill (999px) and circle (50%) corners don't scale; anything else is a
    // --*-radius token, or a pixel value written as calc(Npx * var(--corner-scale)).
    const radiusDecl = /\bborder(?:-[a-z]+)*-radius\s*:\s*([^;}]+)/gi;
    const fixed = /^(?:0|0px|50%|999px|9999px|inherit|initial|unset)$/;
    const violations = paths.filter(isModule).flatMap((path) =>
      Array.from(stripComments(sheets[path]).matchAll(radiusDecl), (m) => {
        const raw = m[1].replace(/\s*!important\s*$/i, '').trim();
        if (fixed.test(raw) || /var\(--/.test(raw)) return [];
        return /\d(?:px|rem|em)\b/.test(raw) ? [`${path}: ${m[0].trim()}`] : [];
      }).flat(),
    );
    expect(violations).toEqual([]);
  });

  it('names only variables that are defined in CSS or set from TS, or gives a fallback', () => {
    // An undefined var() with no fallback drops its declaration, so the component silently loses its colour.
    const sourceFiles = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) return sourceFiles(full);
        return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)
          ? [full]
          : [];
      });
    const code = sourceFiles(srcDir).map((file) =>
      stripComments(readFileSync(file, 'utf8')),
    );
    const css = Object.values(sheets).map(stripComments);
    const defined = new Set(
      css.flatMap((text) =>
        Array.from(text.matchAll(/(--[\w-]+)\s*:/g), (m) => m[1]),
      ),
    );
    // Variables a component sets at run time, through setProperty or an inline style object.
    for (const text of code) {
      for (const m of text.matchAll(
        /setProperty\(\s*['"`](--[\w-]+)|['"`](--[\w-]+)['"`]\s*:/g,
      )) {
        defined.add(m[1] ?? m[2]);
      }
    }
    const undefinedVars = [...css, ...code].flatMap((text) =>
      Array.from(text.matchAll(/var\(\s*(--[\w-]+)\s*(,?)/g))
        .filter((m) => !defined.has(m[1]) && m[2] === '')
        .map((m) => m[1]),
    );
    expect([...new Set(undefinedVars)]).toEqual([]);
  });
});
