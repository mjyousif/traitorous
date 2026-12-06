import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * A surface (an element marked data-surface: a dialog is a "letter", a press message a
 * "telegram") may get a palette of its own from a theme. A token that refers to another is worked
 * out where it is declared, so theme-default.css declares its tokens on every surface, and a theme
 * package must declare its own there too, or Default's would win inside every dialog.
 */
const stylesDir = dirname(fileURLToPath(import.meta.url));
const themes = readdirSync(stylesDir, { withFileTypes: true })
  .map((entry) => entry.name.match(/^theme-(.+)\.css$/)?.[1])
  .filter((id): id is string => !!id && id !== 'default' && id !== 'bridge');

describe('theme packages reach surfaces', () => {
  it('finds the theme packages', () => {
    expect(themes.length).toBeGreaterThan(0);
  });

  it('theme-default.css declares its tokens on every surface', () => {
    const css = readFileSync(join(stylesDir, 'theme-default.css'), 'utf8');
    expect(css).toMatch(
      /:root,\s*\[data-theme="default"\],\s*\[data-surface\]\s*\{/,
    );
  });

  it.each(themes)('theme-%s.css declares its tokens on surfaces too', (id) => {
    const css = readFileSync(join(stylesDir, `theme-${id}.css`), 'utf8');
    const selector = new RegExp(
      `\\[data-theme="${id}"\\],\\s*\\[data-theme="${id}"\\] \\[data-surface\\]\\s*\\{`,
    );
    expect(css).toMatch(selector);
  });
});
