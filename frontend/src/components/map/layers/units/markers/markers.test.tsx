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

describe('winter build markers', () => {
  it('renders build, empty and waived banners for every marker set', () => {
    for (const set of ['standard', 'inkBrass', 'glass'] as const) {
      const { BuildBanner } = UNIT_MARKERS[set];
      expect(
        draw(<BuildBanner kind="build" label="BUILD A" />).textContent,
      ).toBe('BUILD A');
      expect(
        draw(<BuildBanner kind="empty" label="+ BUILD HERE" />).textContent,
      ).toBe('+ BUILD HERE');
      expect(
        draw(<BuildBanner kind="waived" label="WAIVED" />).textContent,
      ).toBe('WAIVED');
    }
  });

  it('uses distinct rims and paper slips for inkBrass build markers', () => {
    expect(UNIT_MARKERS.inkBrass.buildRim).not.toBe(
      UNIT_MARKERS.standard.buildRim,
    );
    const slip = draw(
      <UNIT_MARKERS.inkBrass.BuildBanner kind="empty" label="+ BUILD HERE" />,
    );
    expect(slip.querySelectorAll('path').length).toBeGreaterThanOrEqual(2);
  });

  it('marks an open 1901 slot with a walnut block and never a dashed frame', () => {
    const { BuildRing } = UNIT_MARKERS.inkBrass;
    const ring = (state: { empty: boolean; waived: boolean }) =>
      draw(
        <BuildRing
          frame={getPieceFrame('kriegsspiel')}
          unitType={state.empty ? undefined : 'A'}
          highlighted={false}
          {...state}
        />,
      );
    const slot = '[data-piece-body="walnut-slot"]';
    const plus = 'path[d="M-5 0H5M0 -5V5"]';
    const open = ring({ empty: true, waived: false });
    expect(open.querySelector(slot)).not.toBeNull();
    expect(open.querySelector(plus)).not.toBeNull();
    expect(open.querySelector('[stroke-dasharray]')).toBeNull();
    const waived = ring({ empty: true, waived: true });
    expect(waived.querySelector(slot)).not.toBeNull();
    expect(waived.querySelector(plus)).toBeNull();
    const chosen = ring({ empty: false, waived: false });
    expect(chosen.querySelector(slot)).toBeNull();
    expect(chosen.querySelector('[stroke-dasharray]')).toBeNull();
  });
});
