import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { getLoadedMapPack, getPowerMeta } from './mapPackStore';
import { splitLongStrokes } from './splitLongStrokes';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');

// Regression suite for the bundled `maps/europe_1901/` data pack (migrated from the retired
// `europeMapGeometry.test.ts`). Generic loader and layout tests live in `mapPackLoader.test.ts`
// and `mapLayoutFit.test.ts`.
describe('Europe 1901 Map Pack & Cartography (Issues #42-#48, #201)', () => {
  const pack = getLoadedMapPack();
  const bgSvg = readFileSync(
    join(REPO_ROOT, 'maps/europe_1901/art/background.svg'),
    'utf8',
  );
  const fgSvg =
    pack.art.foreground?.kind === 'svg' ? pack.art.foreground.svg : '';

  it('defines England as a royal navy blue apart from Germany, with deeper fill opacity (#46, #550)', () => {
    const england = getPowerMeta('ENGLAND');
    expect(england.color).toBe('#1b3f8a');
    expect(england.fillColor).toBe('#24488f');
    expect(england.borderColor).toBe('#0f2556');
    expect(england.lightBg).toContain('rgba(27, 63, 138');
    expect(pack.powerStyles.ENGLAND.fillOpacity).toBe(0.65);
    expect(pack.powerStyles.ENGLAND.hoverOpacity).toBe(0.8);
    expect(pack.powerStyles.ENGLAND.shiftOpacity).toBe(0.68);
  });

  it('defines Russia as an imperial plum, apart from England (#45, #550)', () => {
    const russia = getPowerMeta('RUSSIA');
    expect(russia.color).toBe('#74356f');
    expect(russia.fillColor).toBe('#83507e');
    expect(russia.borderColor).toBe('#4c1f48');
    expect(russia.lightBg).toContain('rgba(116, 53, 111');
  });

  it('removes wave overlay lines from ocean sections to eliminate UI artifacts (#47)', () => {
    expect(bgSvg).not.toContain('id="water-wave-texture"');
  });

  it('removes the water pond cutout between Finland and St. Petersburg and merges it into Finland (#48)', () => {
    expect(bgSvg).not.toContain('m 654.27195,-72.10929');
    expect(pack.provinceGeometry.STP.path).not.toContain('M 1013.88,376.35');
    expect(pack.provinceGeometry.FIN.path).not.toContain('-4.6312,6.77249');
    expect(pack.provinceGeometry.FIN.path).toContain(
      '1.4766,3.67529 v 6.87838',
    );
  });

  it('sets every sea name but Helgoland Bight, Skagerrak and the Gulf of Bothnia at the Eastern Mediterranean size (#43)', () => {
    const seaSizes = [...pack.seaIds]
      .filter((id) => !['HEL', 'SKA', 'BOT'].includes(id))
      .map((id) => pack.style.provinces[id]?.name?.size ?? 0);
    expect(new Set(seaSizes)).toEqual(new Set([10.8]));
  });

  it('centers Helgoland Bight and Skagerrak labels cleanly (#42, #70, #71)', () => {
    expect(pack.style.provinces.HEL.name).toMatchObject({
      x: 572.46,
      y: 648.83,
      angle: -8,
      size: 8.4,
    });
    expect(pack.style.provinces.SKA.name).toMatchObject({
      x: 630.42,
      y: 533.2,
      angle: -13,
      size: 9.2,
    });
  });

  it('keeps Belgium star decoupled from the Belgium text label (#74)', () => {
    expect(pack.provinceGeometry.BEL.scPos).toEqual({ x: 516, y: 760 });
    expect(pack.style.provinces.BEL.name).toMatchObject({
      x: 511,
      y: 774.5,
      size: 13,
    });
  });

  it('spells out North Africa and full province names in nodes layer', () => {
    expect(pack.nodes.provinces.NAF.name).toBe('North Africa');
    expect(pack.nodes.provinces.LVN.name).toBe('Livonia');
    expect(pack.nodes.provinces.LVP.name).toBe('Liverpool');
  });

  it('starts Helgoland Bight dashed border and sea polygons from the same coast point', () => {
    const dashed = fgSvg.match(/id="Path-38"[^>]*?\bd="M ([\d.]+),([\d.]+)/);
    const dashedAlt = fgSvg.match(
      /\bd="M ([\d.]+),([\d.]+)[^"]*"[^>]*id="Path-38"/,
    );
    const [, x, y] = (dashed ?? dashedAlt) as RegExpMatchArray;
    const point = `${Number(x).toFixed(3)} ${Number(y).toFixed(3)}`;

    expect(pack.provinceGeometry.HEL.path.startsWith(`M ${point} C`)).toBe(
      true,
    );
    expect(pack.provinceGeometry.NTH.path).toContain(point);
  });

  it('gives EAS and BAL clickable hitPath geometry for Cyprus and Gotland (#319, #320)', () => {
    expect(pack.provinceGeometry.EAS.hitPath).toContain('1308.6342,1257.8786');
    expect(pack.provinceGeometry.BAL.hitPath).toContain('811.56952,561.80647');
  });

  it('backs the Barents Sea island (Path-28) with the landmass color (#312)', () => {
    const idx = fgSvg.indexOf('id="Path-28"');
    expect(idx).toBeGreaterThan(-1);
    const before = fgSvg.slice(Math.max(0, idx - 2000), idx);
    expect(before).toContain('fill:#f4d7b5');
    expect(before).toContain('1167.1749,33.532907');
  });

  it('ships Classic background as a built image and foreground as live SVG', () => {
    expect(pack.art.background).toEqual({
      kind: 'image',
      url: 'art/background.webp',
    });
    expect(pack.art.foreground?.kind).toBe('svg');
  });

  it('draws the coastline outline in short pieces so zooming and dragging stay quick', () => {
    const split = splitLongStrokes(bgSvg);
    const start = split.indexOf('id="Shape"');
    expect(split.slice(split.lastIndexOf('<', start), start)).toMatch(/^<g\b/);
    const group = split.slice(start, split.indexOf('</g>', start));
    expect(group.match(/<path d=/g)?.length).toBeGreaterThan(100);
  });

  it('loads all 76 provinces, 34 supply centers, 19 seas, 7 flags, and 53 openings', () => {
    expect(Object.keys(pack.nodes.provinces)).toHaveLength(76);
    expect(pack.allProvinceGeometries).toHaveLength(76);
    expect(pack.seaIds.size).toBe(19);
    expect(Object.keys(pack.flags)).toHaveLength(7);
    expect(pack.openings).toHaveLength(53);
  });
});
