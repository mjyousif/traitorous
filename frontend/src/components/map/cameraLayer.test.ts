import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(
  join(here, '..', 'GameMap.module.css'),
  'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

/** The declarations of the first rule whose selector is exactly `selector`. */
function declarations(selector: string): Record<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const body = css.match(
    new RegExp(`(?:^|[}\\s])${escaped}\\s*\\{([^}]*)\\}`),
  )?.[1];
  if (body === undefined) throw new Error(`No ${selector} rule`);
  return Object.fromEntries(
    body
      .split(';')
      .map((d) => d.split(':').map((s) => s.trim()))
      .filter(([prop]) => prop)
      .map(([prop, ...value]) => [prop, value.join(':')]),
  );
}

/** Every stylesheet and component under `dir`, by path relative to `src/`. */
const srcDir = join(here, '..', '..');
function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return sources(full);
    return /\.(css|tsx)$/.test(entry.name) && !/\.test\./.test(entry.name)
      ? [relative(srcDir, full).split('\\').join('/')]
      : [];
  });
}

describe('the camera group (#714)', () => {
  const rule = declarations('.camera-scene-group');

  it('is its own GPU layer, so a pan or zoom never repaints the board', () => {
    expect(rule['will-change']).toBe('transform');
  });

  // Chrome lays SVG text out at its on-screen size, so without this every frame of a pinch
  // re-lays out every name inside the layer, and Chrome splits the board into new layers as
  // the zoom crosses a size. A phone draws a frame before the new layers are painted, and the
  // pieces, stars and arrows painted after the names blink out.
  it('scales its text with the board instead of laying it out again', () => {
    expect(rule['text-rendering']).toBe('geometricPrecision');
  });

  it('is the only place that sets how text renders, so every name inherits it', () => {
    const setters = sources(srcDir).filter((file) =>
      /text-rendering|textRendering/.test(
        readFileSync(join(srcDir, file), 'utf8'),
      ),
    );
    expect(setters).toEqual(['components/GameMap.module.css']);
  });
});
