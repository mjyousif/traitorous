// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { getPieceFrame, PIECE_STYLE_SPECS } from '../../../../MapPiece';
import { UNIT_MARKERS } from '.';

const draw = (node: React.ReactNode) =>
  render(<svg>{node}</svg>).container.querySelector('svg') as SVGSVGElement;

describe('UNIT_MARKERS', () => {
  it('has a set for every style the map can draw', () => {
    for (const spec of Object.values(PIECE_STYLE_SPECS)) {
      expect(UNIT_MARKERS[spec.markers]).toBeDefined();
    }
  });

  it('keeps the standard banners', () => {
    const { Banner } = UNIT_MARKERS.standard;
    expect(draw(<Banner kind="dislodged" />).textContent).toBe('DISLODGED!');
    expect(draw(<Banner kind="disband" />).textContent).toBe('✕ DISBAND');
  });

  it.each(['inkBrass', 'glass'] as const)(
    'labels the %s banners and marks a dislodged unit for tests',
    (set) => {
      const { Banner, Rings } = UNIT_MARKERS[set];
      expect(draw(<Banner kind="dislodged" />).textContent).toBe('Dislodged');
      expect(draw(<Banner kind="disband" />).textContent).toBe('Disband');
      const style = set === 'inkBrass' ? 'kriegsspiel' : 'bubble';
      const rings = draw(
        <Rings
          frame={getPieceFrame(style)}
          unitType="A"
          unitId="GER_A_BUR"
          dislodged
          disbanding={false}
          holdRing={false}
        />,
      );
      expect(
        rings.querySelector('[data-testid="dislodged-unit-indicator"]'),
      ).toHaveAttribute('data-unit-id', 'GER_A_BUR');
    },
  );

  it('rings a glass hold with beads and a 1901 hold with two frames', () => {
    const props = {
      unitType: 'A' as const,
      unitId: 'x',
      dislodged: false,
      disbanding: false,
      holdRing: true,
    };
    const glass = draw(
      <UNIT_MARKERS.glass.Rings frame={getPieceFrame('bubble')} {...props} />,
    );
    expect(glass.querySelectorAll('circle').length).toBeGreaterThan(20);
    const ink = draw(
      <UNIT_MARKERS.inkBrass.Rings
        frame={getPieceFrame('kriegsspiel')}
        {...props}
      />,
    );
    expect(ink.querySelectorAll('polygon')).toHaveLength(2);
  });
});

describe('order tags', () => {
  it('leaves the standard tags to the order layers and themes its own', () => {
    expect(UNIT_MARKERS.standard.Tag).toBeNull();
    for (const set of ['inkBrass', 'glass'] as const) {
      const Tag = UNIT_MARKERS[set].Tag;
      expect(Tag).not.toBeNull();
      if (Tag) expect(draw(<Tag text="Bounced" />).textContent).toBe('Bounced');
    }
  });
});
