import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/*
 * A ratchet holds each file to the count of something it had when a migration began: a file may
 * lose occurrences, never gain them, and a file that has none may not start. When a file drops
 * below its baseline, lower its entry (or delete it at zero) in the same change, so the ratchet
 * keeps the ground gained. Each guard keeps its baseline in a JSON file beside its test.
 */

export const srcDir = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Every source file under src/ (tests excluded) whose name ends with `suffix`, keyed by its
 * path relative to src/ with forward slashes. */
export function readSources(suffix: string): Record<string, string> {
  const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) return walk(full);
      return entry.name.endsWith(suffix) && !entry.name.includes('.test.')
        ? [full]
        : [];
    });
  return Object.fromEntries(
    walk(srcDir).map((file) => [
      relative(srcDir, file).split('\\').join('/'),
      readFileSync(file, 'utf8'),
    ]),
  );
}

export const stripCssComments = (css: string) =>
  css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Counts per file, dropping files at zero. */
export function countPerFile(
  sources: Record<string, string>,
  count: (source: string, path: string) => number,
): Record<string, number> {
  return Object.fromEntries(
    Object.entries(sources)
      .map(([path, source]) => [path, count(source, path)] as const)
      .filter(([, n]) => n > 0),
  );
}

/** The two checks every ratchet makes: nothing above its baseline, and no baseline left above
 * the code. */
export function describeRatchet(
  title: string,
  counts: Record<string, number>,
  baseline: Record<string, number>,
) {
  describe(title, () => {
    it('never goes above the baseline', () => {
      const over = Object.entries(counts)
        .filter(([file, n]) => n > (baseline[file] ?? 0))
        .map(([file, n]) => `${file}: ${n} (baseline ${baseline[file] ?? 0})`);
      expect(over).toEqual([]);
    });

    it('keeps the baseline as low as the code', () => {
      // A stale entry would let the count creep back up, to the old number.
      const stale = Object.entries(baseline)
        .filter(([file, n]) => (counts[file] ?? 0) < n)
        .map(([file, n]) => `${file}: ${counts[file] ?? 0} (baseline ${n})`);
      expect(stale).toEqual([]);
    });
  });
}
