import { describe, expect, it } from 'vitest';
import { computeBakeDimensions, isSvgFile } from './bakeSvgBackground';

describe('computeBakeDimensions', () => {
  it('scales standard map viewBoxes by 2x', () => {
    expect(computeBakeDimensions({ width: 1524, height: 1357 })).toEqual({
      width: 3048,
      height: 2714,
    });
    expect(computeBakeDimensions({ width: 400, height: 300 })).toEqual({
      width: 800,
      height: 600,
    });
  });

  it('clamps oversized viewBoxes so the longest edge stays within 4096px', () => {
    expect(computeBakeDimensions({ width: 3000, height: 2000 })).toEqual({
      width: 4096,
      height: 2731,
    });
  });
});

describe('isSvgFile', () => {
  it('detects SVG files by extension or MIME type', () => {
    expect(isSvgFile(new File(['<svg/>'], 'bg.svg', { type: '' }))).toBe(true);
    expect(
      isSvgFile(new File(['<svg/>'], 'bg', { type: 'image/svg+xml' })),
    ).toBe(true);
    expect(
      isSvgFile(new File(['png'], 'bg.webp', { type: 'image/webp' })),
    ).toBe(false);
  });
});
