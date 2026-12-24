// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { getLoadedMapPack, setLoadedMapPack } from '../../../map/mapPackStore';
import { FRANCE_PROVINCES } from '../../../test/mapFixtures';
import type { Power } from '../../../types/diplomacy';
import { LandBordersLayer } from './LandBordersLayer';
import { parseLandBorders } from './landBorders';

const BASE = getLoadedMapPack();
const SVG = `<svg xmlns="http://www.w3.org/2000/svg">
  <path data-between="BUR PAR" d="M0 0L1 1"/>
  <path data-between="PAR PIC" d="M1 1L2 2"/>
  <path d="M9 9L8 8"/>
</svg>`;

afterEach(() => setLoadedMapPack(BASE));

function useBorders() {
  const pack = structuredClone(BASE);
  pack.art.borders = { kind: 'svg', svg: SVG };
  pack.style.theme.landBorders = {
    inside: { color: '#111111', width: 1 },
    unowned: { color: '#222222', width: 0.8 },
    front: [
      { color: '#333333', width: 2 },
      { color: '#444444', width: 1.3 },
    ],
  };
  setLoadedMapPack(pack);
}

function draw(ownership: Record<string, Power>) {
  const { container } = render(
    <svg>
      <title>map</title>
      <LandBordersLayer provinces={FRANCE_PROVINCES} ownership={ownership} />
    </svg>,
  );
  return (color: string) =>
    [...container.querySelectorAll(`[stroke="${color}"] path`)].map((path) =>
      path.getAttribute('d'),
    );
}

describe('parseLandBorders', () => {
  it('reads each run with its two provinces and skips what names none', () => {
    expect(parseLandBorders(SVG)).toEqual([
      { between: ['BUR', 'PAR'], d: 'M0 0L1 1' },
      { between: ['PAR', 'PIC'], d: 'M1 1L2 2' },
    ]);
    expect(parseLandBorders(null)).toEqual([]);
  });
});

describe('LandBordersLayer', () => {
  it('inks a border by who holds its two sides', () => {
    useBorders();
    const drawn = draw({ PAR: 'FRANCE', BUR: 'FRANCE', PIC: 'ENGLAND' });
    expect(drawn('#111111')).toEqual(['M0 0L1 1']);
    // Every stroke of a front, widest first
    expect(drawn('#333333')).toEqual(['M1 1L2 2']);
    expect(drawn('#444444')).toEqual(['M1 1L2 2']);
    expect(drawn('#222222')).toEqual([]);
  });

  it('draws nothing for a look whose borders are in its foreground art', () => {
    expect(draw({ PAR: 'FRANCE' })('#111111')).toEqual([]);
  });
});
