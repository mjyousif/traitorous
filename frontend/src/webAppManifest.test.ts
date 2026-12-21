import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const frontendDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = join(frontendDir, 'public');

interface ManifestIcon {
  src: string;
  sizes: string;
  type: string;
  purpose?: string;
}

const manifest = JSON.parse(
  readFileSync(join(publicDir, 'manifest.webmanifest'), 'utf8'),
) as Record<string, unknown> & { icons: ManifestIcon[] };

/** Width and height from a PNG's IHDR chunk. */
function pngSize(file: string): string {
  const bytes = readFileSync(file, 'latin1');
  expect(bytes.slice(1, 4)).toBe('PNG');
  const u32 = (at: number) =>
    [0, 1, 2, 3].reduce((n, i) => n * 256 + bytes.charCodeAt(at + i), 0);
  return `${u32(16)}x${u32(20)}`;
}

describe('web app manifest', () => {
  it('is linked from index.html', () => {
    const html = readFileSync(join(frontendDir, 'index.html'), 'utf8');
    expect(html).toContain(
      '<link rel="manifest" href="/manifest.webmanifest" />',
    );
  });

  it('installs as a standalone app that opens on the lobby', () => {
    expect(manifest.name).toBe('Traitorous');
    expect(manifest.short_name).toBe('Traitorous');
    expect(manifest.start_url).toBe('/');
    expect(manifest.scope).toBe('/');
    expect(manifest.display).toBe('standalone');
  });

  it('matches the page theme colour in index.html', () => {
    const html = readFileSync(join(frontendDir, 'index.html'), 'utf8');
    const themeColor = html.match(/name="theme-color" content="([^"]+)"/)?.[1];
    expect(manifest.theme_color).toBe(themeColor);
    expect(manifest.background_color).toBe(themeColor);
  });

  it('lists icons that exist at the sizes they claim, including a maskable one', () => {
    const sizes = new Set<string>();
    for (const icon of manifest.icons) {
      expect(icon.type).toBe('image/png');
      expect(pngSize(join(publicDir, icon.src))).toBe(icon.sizes);
      sizes.add(`${icon.sizes}:${icon.purpose ?? 'any'}`);
    }
    expect(sizes).toContain('192x192:any');
    expect(sizes).toContain('512x512:any');
    expect(sizes).toContain('512x512:maskable');
  });

  it('never brands the app with the board game trademark', () => {
    expect(JSON.stringify(manifest)).not.toMatch(/diplomacy/i);
  });
});
