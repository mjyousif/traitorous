import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseGameRoute } from './gameRoute';

// public/robots.txt and public/sitemap.xml are what search engines read first.
const publicDir = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'public',
);
const SITE = 'https://traitoro.us';

const robots = readFileSync(join(publicDir, 'robots.txt'), 'utf8');
const sitemap = readFileSync(join(publicDir, 'sitemap.xml'), 'utf8');
const sitemapPaths = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => {
  expect(m[1].startsWith(SITE)).toBe(true);
  return m[1].slice(SITE.length);
});
const disallowed = [...robots.matchAll(/^Disallow:\s*(\S+)/gm)].map(
  (m) => m[1],
);

describe('crawler files', () => {
  it('robots.txt names the sitemap', () => {
    expect(robots).toContain(`Sitemap: ${SITE}/sitemap.xml`);
  });

  it('robots.txt leaves /api/ open, since the pages need it to render', () => {
    expect(disallowed.some((path) => '/api/'.startsWith(path))).toBe(false);
  });

  it('every sitemap page is a real page of the app that robots.txt allows', () => {
    expect(sitemapPaths).toContain('/');
    for (const path of sitemapPaths) {
      const route = parseGameRoute({ pathname: path, search: '', hash: '' });
      if (path !== '/') expect(route.kind).not.toBe('lobby');
      expect(disallowed.some((prefix) => path.startsWith(prefix))).toBe(false);
    }
  });

  it('never names the Map Studio, which is still behind a feature flag', () => {
    expect(robots.toLowerCase()).not.toContain('/studio');
    expect(sitemap.toLowerCase()).not.toContain('/studio');
  });

  it('lists no page that belongs to one player', () => {
    for (const path of sitemapPaths) {
      const { kind } = parseGameRoute({ pathname: path, search: '', hash: '' });
      expect([
        'game',
        'profile',
        'settings',
        'newGame',
        'studio',
        'sandbox',
      ]).not.toContain(kind);
    }
  });
});
