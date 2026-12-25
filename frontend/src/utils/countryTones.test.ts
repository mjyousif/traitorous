import { describe, expect, it } from 'vitest';
import { hexDeltaE, hexToLab } from './colorDifference';
import { countryColors, toneColor } from './countryTones';

const KEEP = { lightness: 0, keep: 1, chroma: 1 };
const hue = (hex: string) => {
  const { a, b } = hexToLab(hex);
  return (Math.atan2(b, a) * 180) / Math.PI;
};

describe('toneColor', () => {
  it('leaves a colour alone when it is asked to change nothing', () => {
    for (const hex of ['#34789e', '#852115', '#000000', '#ffffff'])
      expect(hexDeltaE(toneColor(hex, KEEP), hex)).toBeLessThan(0.1);
    expect(toneColor('#abc', KEEP)).toBe('#aabbcc');
  });

  it('changes how light and how colourful a colour is, not which colour it is', () => {
    const dark = toneColor('#34789e', { lightness: 0.35, keep: 0, chroma: 1 });
    expect(hexToLab(dark).L).toBeLessThan(hexToLab('#34789e').L);
    expect(Math.abs(hue(dark) - hue('#34789e'))).toBeLessThan(8);
    const grey = toneColor('#34789e', { ...KEEP, chroma: 0 });
    expect(grey).toMatch(/^#(..)\1\1$/);
  });

  it('is as colourful as a screen can show when it is asked for more', () => {
    const vivid = toneColor('#852115', { lightness: 0.6, keep: 0, chroma: 9 });
    expect(Math.abs(hue(vivid) - hue('#852115'))).toBeLessThan(12);
    expect(vivid).not.toBe(toneColor('#852115', { ...KEEP, lightness: 0.6 }));
  });

  it('returns what it cannot read as a hex colour as it is', () => {
    expect(toneColor('rebeccapurple', KEEP)).toBe('rebeccapurple');
  });
});

describe('countryColors', () => {
  it('draws everything in the colour itself when the look sets no tones', () => {
    expect(countryColors('#cf6480')).toEqual({
      color: '#cf6480',
      fillColor: '#cf6480',
      edgeColor: '#cf6480',
      arrowColor: '#cf6480',
      uiColor: '#cf6480',
    });
    expect(countryColors('#cf6480', null).fillColor).toBe('#cf6480');
  });

  it("uses the land's tone along the border until the look sets one", () => {
    const land = { lightness: 0.35, keep: 0.2, chroma: 0.7 };
    const edge = { lightness: 0.4, keep: 0.2, chroma: 0.9 };
    const plain = countryColors('#cf6480', { land });
    expect(plain.edgeColor).toBe(plain.fillColor);
    expect(plain.arrowColor).toBe('#cf6480');
    const deep = countryColors('#cf6480', { land, edge });
    expect(deep.fillColor).toBe(plain.fillColor);
    expect(deep.edgeColor).not.toBe(plain.fillColor);
  });

  it('lifts a colour too dark for the panels and leaves a light one alone', () => {
    const dark = countryColors('#36312b');
    expect(dark.color).toBe('#36312b');
    expect(hexToLab(dark.uiColor).L).toBeGreaterThan(50);
    expect(countryColors('#fde047').uiColor).toBe('#fde047');
    // The same on every look
    const land = { lightness: 0.2, keep: 0, chroma: 1 };
    expect(countryColors('#36312b', { land }).uiColor).toBe(dark.uiColor);
  });
});
