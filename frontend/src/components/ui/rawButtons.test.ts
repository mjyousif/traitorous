import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import baseline from './rawButtons.baseline.json';

/*
 * A theme restyles only what goes through a shared component, so every hand-made <button> is a
 * spot a theme cannot reach. This ratchet holds each file to the count it had when the migration
 * to shared components began (rawButtons.baseline.json): a file may lose raw buttons, never gain
 * them, and a file that has none may not start. When a file drops below its baseline, lower its
 * entry (or delete it at zero) in the same change, so the ratchet keeps the ground gained.
 * Use `Button` from components/ui, or add the missing primitive there.
 */

const srcDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

function findTsx(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return findTsx(full);
    return entry.name.endsWith('.tsx') && !entry.name.includes('.test.')
      ? [full]
      : [];
  });
}

// The primitives themselves (components/ui) are where raw <button> elements belong.
const primitivesDir = 'components/ui/';

const counts: Record<string, number> = Object.fromEntries(
  findTsx(srcDir)
    .filter(
      (file) =>
        !relative(srcDir, file).split('\\').join('/').startsWith(primitivesDir),
    )
    .map((file) => [
      relative(srcDir, file).split('\\').join('/'),
      (readFileSync(file, 'utf8').match(/<button\b/g) ?? []).length,
    ])
    .filter(([, n]) => (n as number) > 0),
);
const allowed = baseline as Record<string, number>;

describe('hand-made buttons', () => {
  it('never adds a raw <button> beyond the baseline', () => {
    const over = Object.entries(counts)
      .filter(([file, n]) => n > (allowed[file] ?? 0))
      .map(([file, n]) => `${file}: ${n} (baseline ${allowed[file] ?? 0})`);
    expect(over).toEqual([]);
  });

  it('keeps the baseline as low as the code', () => {
    // A stale entry would let raw buttons creep back in, up to the old count.
    const stale = Object.entries(allowed)
      .filter(([file, n]) => (counts[file] ?? 0) < n)
      .map(([file, n]) => `${file}: ${counts[file] ?? 0} (baseline ${n})`);
    expect(stale).toEqual([]);
  });
});
