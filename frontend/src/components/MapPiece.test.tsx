// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  PIECE_STYLES,
  type PieceStyle,
  UNIT_MARKS,
  type UnitMark,
} from '../utils/displayPrefs';
import {
  MapPiece,
  PIECE_BASE_SIZE,
  type PieceUnitType,
  type PieceVariant,
} from './MapPiece';

const UNIT_TYPES: PieceUnitType[] = ['A', 'F'];
const VARIANTS: PieceVariant[] = ['unit', 'ghost', 'build'];

interface DrawOptions {
  style?: PieceStyle;
  mark?: UnitMark;
  unitType?: PieceUnitType;
  variant?: PieceVariant;
  rim?: string;
  showStar?: boolean;
  starOwnerColor?: string;
}

function draw(options: DrawOptions = {}) {
  const { style = 'compact' } = options;
  const { container } = render(
    <svg>
      <MapPiece
        style={style}
        mark={options.mark ?? 'letters'}
        unitType={options.unitType ?? 'A'}
        color="#336699"
        variant={options.variant}
        rim={options.rim}
        showStar={options.showStar}
        starOwnerColor={options.starOwnerColor}
      />
    </svg>,
  );
  return container.querySelector('svg') as SVGSVGElement;
}

describe('MapPiece: every style, mark, unit type and variant', () => {
  for (const style of PIECE_STYLES) {
    for (const mark of UNIT_MARKS) {
      for (const unitType of UNIT_TYPES) {
        for (const variant of VARIANTS) {
          it(`draws ${style} / ${mark} / ${unitType} / ${variant}`, () => {
            const svg = draw({ style, mark, unitType, variant });
            expect(svg.children.length).toBeGreaterThan(0);
            // Every piece is coloured with the power's colour
            expect(svg.querySelector('[fill="#336699"]')).not.toBeNull();
            // and a letter mark is drawn exactly once (the other marks are pinned below)
            if (mark === 'letters') {
              const labels = [...svg.querySelectorAll('text')].map(
                (t) => t.textContent,
              );
              const expected = variant === 'build' ? `+${unitType}` : unitType;
              expect(labels).toEqual([expected]);
            }
          });
        }
      }
    }
  }
});

describe('MapPiece: discs (compact, seated)', () => {
  it('draws a disc army as a circle with a shadow at the shared baseSize', () => {
    const svg = draw();
    const g = svg.querySelector(':scope > g') as SVGGElement;
    expect(g).toHaveAttribute('transform', `scale(${PIECE_BASE_SIZE})`);
    const circles = g.querySelectorAll(':scope > circle');
    expect(circles).toHaveLength(2);
    expect(circles[0]).toHaveAttribute('r', '18.2');
    expect(circles[1]).toHaveAttribute('r', '17');
    expect(circles[1]).toHaveAttribute('stroke', '#fef3c7');
    expect(circles[1]).toHaveAttribute('stroke-width', '2.8');
  });

  it('draws a disc fleet as a five-point shield', () => {
    const svg = draw({ unitType: 'F' });
    const polygons = svg.querySelectorAll('polygon');
    expect(polygons).toHaveLength(2);
    expect(polygons[0]).toHaveAttribute(
      'points',
      '0,-15.8 19,-3.8 15,18.2 -15,18.2 -19,-3.8',
    );
    expect(polygons[1]).toHaveAttribute(
      'points',
      '0,-19 18,-7 14,15 -14,15 -18,-7',
    );
  });

  it('has no shadow for ghost and build variants and sizes them differently', () => {
    const ghost = draw({ variant: 'ghost' });
    expect(ghost.querySelectorAll('circle')).toHaveLength(1);
    expect(ghost.querySelector('circle')).toHaveAttribute('r', '15');
    expect(ghost.querySelector('circle')).toHaveAttribute(
      'stroke-width',
      '2.5',
    );
    const build = draw({ variant: 'build' });
    expect(build.querySelectorAll('circle')).toHaveLength(1);
    expect(build.querySelector('circle')).toHaveAttribute('r', '16');
  });

  it.each(PIECE_STYLES)('%s scales its disc by baseSize', (style) => {
    const g = draw({ style }).querySelector(':scope > g') as SVGGElement;
    expect(g).toHaveAttribute('transform', `scale(${PIECE_BASE_SIZE})`);
  });

  it('prefixes a build letter with a plus', () => {
    const svg = draw({ variant: 'build', unitType: 'F' });
    expect(svg.querySelector('text')?.textContent).toBe('+F');
  });

  it('carries no star unless asked, even in the seated style', () => {
    const svg = draw({ style: 'seated' });
    expect(svg.querySelector('g[transform="translate(9.4, 9.4)"]')).toBeNull();
  });

  it('shapes ghost and build fleets smaller than a live one', () => {
    const points = (variant: PieceVariant) =>
      draw({ unitType: 'F', variant })
        .querySelector('polygon')
        ?.getAttribute('points');
    expect(points('ghost')).toBe('0,-17 16,-6 12,13 -12,13 -16,-6');
    expect(points('build')).toBe('0,-18 17,-6 13,14 -13,14 -17,-6');
    expect(
      draw({ unitType: 'F', variant: 'build' }).querySelector('polygon'),
    ).toHaveAttribute('stroke-width', '2.8');
  });

  it('uses the given rim colour', () => {
    const svg = draw({ rim: '#ff0000' });
    expect(svg.querySelectorAll('circle')[1]).toHaveAttribute(
      'stroke',
      '#ff0000',
    );
  });

  it('carries the supply star only in the seated style, and only when asked', () => {
    const star = (style: PieceStyle, showStar: boolean) =>
      draw({ style, showStar, starOwnerColor: '#abcdef' }).querySelector(
        'g[transform="translate(9.4, 9.4)"]',
      );
    expect(star('seated', true)).not.toBeNull();
    expect(
      star('seated', true)?.querySelector('g')?.getAttribute('transform'),
    ).toBe('scale(0.53)');
    expect(star('seated', true)?.querySelector('circle')).toHaveAttribute(
      'fill',
      '#abcdef',
    );
    expect(star('seated', false)).toBeNull();
    expect(star('compact', true)).toBeNull();
  });
});

describe('MapPiece: marks', () => {
  const glyph = (mark: UnitMark, unitType: PieceUnitType) =>
    draw({ mark, unitType, variant: 'ghost' }).innerHTML;

  it('draws a different glyph for each mark and unit type', () => {
    const seen = new Set<string>();
    for (const mark of UNIT_MARKS) {
      for (const unitType of UNIT_TYPES) seen.add(glyph(mark, unitType));
    }
    expect(seen.size).toBe(UNIT_MARKS.length * UNIT_TYPES.length);
  });

  it('draws crossed swords for an army and a sailing ship for a fleet', () => {
    expect(draw({ mark: 'icons' }).querySelectorAll('line')).toHaveLength(4);
    expect(
      draw({ mark: 'icons', unitType: 'F' }).querySelectorAll('rect'),
    ).toHaveLength(1);
  });

  it('cuts the tank track details out in the piece colour', () => {
    const svg = draw({ mark: 'vehicles' });
    expect(
      svg.querySelectorAll('g[fill="#336699"] circle[r="1.5"]'),
    ).toHaveLength(4);
  });

  it('uses Cinzel letters sized for the variant', () => {
    const text = draw({ variant: 'unit' }).querySelector('text');
    expect(text).toHaveAttribute('font-size', '14.5');
    expect(text).toHaveAttribute('y', '5.5');
    expect(text).toHaveAttribute('font-family', 'Cinzel, serif');
    const ghost = draw({ variant: 'ghost' }).querySelector('text');
    expect(ghost).toHaveAttribute('font-size', '12.5');
    expect(ghost).toHaveAttribute('y', '5');
  });
});
